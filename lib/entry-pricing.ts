/**
 * The ONE definition of what a time entry is worth, as JS and as SQL.
 *
 * Every surface that shows entry money (report, Excel, dashboard, clients list,
 * settlements, charge documents) must go through this module, otherwise the
 * same work shows a different amount on each screen. The two implementations
 * are kept in lockstep by tests/integration/entry-pricing.test.ts.
 *
 * Rules, in order:
 *  - item line:   quantity × rate (never rounded, no rate fallback)
 *  - hourly line: rounded minutes ÷ 60 × effective rate
 *      rounding:  project ?? client ?? profile ?? 'none'
 *      rate:      entry snapshot ?? client default hourly ?? client.default_rate
 *                 ?? profile.default_rate ?? 0
 *  - retainer client: hourly work is covered up to the retainer's monthly hours;
 *      only the minutes beyond them are charged, at the overage rate when set.
 *      Hours are used up oldest entry first, after what is already billed.
 *  - minus the per-entry discount percent, rounded to whole cents
 */
import { applyPercentDiscount, calcHourlyAmount, calcItemAmount } from "./money";
import { roundBillableMinutes, type RoundingMode } from "./rounding";

export interface PriceableEntry {
  billingKind: string | null;
  duration: number;
  quantity: number | null;
  /** Effective rate (fallbacks already applied, see EFFECTIVE_RATE_SQL). */
  rate: number | null;
  /** Effective rounding mode (cascade already applied). */
  billingRounding?: RoundingMode | null;
  discountPercent?: number | null;
  /** Minutes charged beyond the retainer (RETAINER_MINUTES_SQL); null = not a retainer. */
  retainerMinutes?: number | null;
}

export interface EntryPrice {
  /** Worked minutes after rounding, including any the retainer covers. */
  billedMinutes: number;
  /** The part of billedMinutes that is actually charged. */
  chargedMinutes: number;
  amount: number;
}

/** Price one entry, regardless of whether it is billable. */
export function priceEntry(entry: PriceableEntry): EntryPrice {
  const isItem = entry.billingKind === "item";
  const billedMinutes = isItem
    ? entry.duration
    : roundBillableMinutes(entry.duration, entry.billingRounding ?? "none");
  const chargedMinutes = isItem ? billedMinutes : entry.retainerMinutes ?? billedMinutes;
  const base = isItem
    ? calcItemAmount(entry.quantity, entry.rate)
    : calcHourlyAmount(chargedMinutes, entry.rate);
  return { billedMinutes, chargedMinutes, amount: applyPercentDiscount(base, entry.discountPercent) };
}

/** Whether an entry's amount counts as money owed (vs. hours logged for free). */
export function isChargeable(e: {
  is_billable: boolean | null;
  written_off_at: string | Date | null;
}): boolean {
  return e.is_billable !== false && !e.written_off_at;
}

// ─── SQL side ───────────────────────────────────────────────────────────────
// Static fragments (no user input). Required aliases: `te` time_entries,
// `p` projects, `c` clients, `up` user_profiles (use PROFILE_JOIN_SQL).

/** Joins the profile that supplies the last tier of both cascades. */
export const PROFILE_JOIN_SQL = `LEFT JOIN user_profiles up ON up.user_id = te.user_id`;

/** Money-bearing entries only (excludes non-billable and written-off work). */
export const CHARGEABLE_SQL = `(te.is_billable = TRUE AND te.written_off_at IS NULL)`;

/** Hourly entry that a client's retainer covers, before it is billed. */
const ON_RETAINER_SQL = `(te.charge_document_id IS NULL AND c.is_retainer = TRUE
  AND COALESCE(c.retainer_monthly_fee, 0) > 0
  AND te.billing_kind IS DISTINCT FROM 'item' AND ${CHARGEABLE_SQL}
  AND to_char(te.date, 'YYYY-MM') >= c.retainer_start_month)`;

const PLAIN_RATE_SQL = `COALESCE(te.rate,
    (SELECT cr.rate FROM client_rates cr
      WHERE cr.client_id = c.id AND cr.user_id = te.user_id
        AND cr.kind = 'hourly' AND cr.is_default
      LIMIT 1),
    c.default_rate,
    up.default_rate)`;

/** Entry rate with fallbacks (and the retainer's overage rate); items never fall back. */
export const EFFECTIVE_RATE_SQL = `(CASE
  WHEN te.billing_kind = 'item' THEN te.rate
  WHEN te.charge_document_id IS NOT NULL AND te.retainer_overage_rate IS NOT NULL THEN te.retainer_overage_rate
  WHEN ${ON_RETAINER_SQL} AND c.overage_rate IS NOT NULL THEN c.overage_rate
  ELSE ${PLAIN_RATE_SQL}
END)`;

/** Duration rounded by the project → client → profile cascade. */
const roundedMinutesSql = (entry: string, project: string): string => {
  const step = `(CASE COALESCE(NULLIF(${project}.billing_rounding, ''), NULLIF(c.billing_rounding, ''), up.default_billing_rounding)
  WHEN 'hour_up' THEN 60 WHEN 'half_hour_up' THEN 30
  WHEN 'quarter_hour_up' THEN 15 WHEN 'tenth_hour_up' THEN 6 ELSE 1 END)`;
  return `(CEIL(COALESCE(${entry}.duration, 0)::numeric / ${step}) * ${step})`;
};
export const ROUNDED_MINUTES_SQL = roundedMinutesSql("te", "p");

/**
 * Minutes charged beyond the retainer; NULL when the entry isn't on one.
 * A billed entry keeps what it was billed. An unbilled one is charged for what
 * exceeds the month's hours after (a) the hours billed entries already used and
 * (b) older unbilled entries. No hour limit on the client = everything covered.
 */
export const RETAINER_MINUTES_SQL = `(CASE
  WHEN te.charge_document_id IS NOT NULL THEN te.retainer_overage_minutes
  WHEN ${ON_RETAINER_SQL} THEN (
    SELECT GREATEST(0, LEAST(${ROUNDED_MINUTES_SQL}, COALESCE(
      ${ROUNDED_MINUTES_SQL} - ROUND(c.retainer_hours::numeric * 60) + COALESCE(SUM(
        CASE WHEN te2.charge_document_id IS NULL THEN ${roundedMinutesSql("te2", "p2")}
             ELSE COALESCE(te2.retainer_covered_minutes, 0) END), 0), 0)))::int
      FROM time_entries te2
      JOIN projects p2 ON p2.id = te2.project_id
     WHERE te2.user_id = te.user_id AND p2.client_id = c.id AND te2.id <> te.id
       AND te2.date >= date_trunc('month', te.date)::date
       AND te2.date < (date_trunc('month', te.date) + INTERVAL '1 month')::date
       AND te2.billing_kind IS DISTINCT FROM 'item' AND te2.end_time IS NOT NULL
       AND te2.is_billable = TRUE AND te2.written_off_at IS NULL
       AND (te2.charge_document_id IS NOT NULL
            OR (te2.date, COALESCE(te2.created_at, 'epoch'), te2.id) < (te.date, COALESCE(te.created_at, 'epoch'), te.id)))
END)`;

/** Net amount of one entry as numeric, rounded to cents. NULL-safe (0). */
export const ENTRY_AMOUNT_SQL = `ROUND(
  ROUND(
    CASE WHEN te.billing_kind = 'item'
      THEN COALESCE(te.quantity, 0)::numeric * COALESCE(te.rate, 0)::numeric
      ELSE COALESCE(${RETAINER_MINUTES_SQL}, ${ROUNDED_MINUTES_SQL})
           * COALESCE(${EFFECTIVE_RATE_SQL}, 0)::numeric / 60
    END, 2)
  * (100 - COALESCE(te.discount_percent, 0)::numeric) / 100, 2)`;

/** The pool a charge document can claim: finished, chargeable, not yet billed. */
export const UNBILLED_SQL = `(te.end_time IS NOT NULL AND te.charge_document_id IS NULL AND ${CHARGEABLE_SQL})`;
