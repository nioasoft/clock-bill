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
}

export interface EntryPrice {
  billedMinutes: number;
  amount: number;
}

/** Price one entry, regardless of whether it is billable. */
export function priceEntry(entry: PriceableEntry): EntryPrice {
  const isItem = entry.billingKind === "item";
  const billedMinutes = isItem
    ? entry.duration
    : roundBillableMinutes(entry.duration, entry.billingRounding ?? "none");
  const base = isItem
    ? calcItemAmount(entry.quantity, entry.rate)
    : calcHourlyAmount(billedMinutes, entry.rate);
  return { billedMinutes, amount: applyPercentDiscount(base, entry.discountPercent) };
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

/** Entry rate with fallbacks; item lines never fall back. */
export const EFFECTIVE_RATE_SQL = `(CASE
  WHEN te.rate IS NOT NULL OR te.billing_kind = 'item' THEN te.rate
  ELSE COALESCE(
    (SELECT cr.rate FROM client_rates cr
      WHERE cr.client_id = c.id AND cr.user_id = te.user_id
        AND cr.kind = 'hourly' AND cr.is_default
      LIMIT 1),
    c.default_rate,
    up.default_rate)
END)`;

const ROUND_TO_MINUTES_SQL = `(CASE COALESCE(NULLIF(p.billing_rounding, ''), NULLIF(c.billing_rounding, ''), up.default_billing_rounding)
  WHEN 'hour_up' THEN 60 WHEN 'half_hour_up' THEN 30
  WHEN 'quarter_hour_up' THEN 15 WHEN 'tenth_hour_up' THEN 6 ELSE 1 END)`;

/** Net amount of one entry as numeric, rounded to cents. NULL-safe (0). */
export const ENTRY_AMOUNT_SQL = `ROUND(
  ROUND(
    CASE WHEN te.billing_kind = 'item'
      THEN COALESCE(te.quantity, 0)::numeric * COALESCE(te.rate, 0)::numeric
      ELSE CEIL(COALESCE(te.duration, 0)::numeric / ${ROUND_TO_MINUTES_SQL}) * ${ROUND_TO_MINUTES_SQL}
           * COALESCE(${EFFECTIVE_RATE_SQL}, 0)::numeric / 60
    END, 2)
  * (100 - COALESCE(te.discount_percent, 0)::numeric) / 100, 2)`;

/** Money-bearing entries only (excludes non-billable and written-off work). */
export const CHARGEABLE_SQL = `(te.is_billable = TRUE AND te.written_off_at IS NULL)`;

/** The pool a charge document can claim: finished, chargeable, not yet billed. */
export const UNBILLED_SQL = `(te.end_time IS NOT NULL AND te.charge_document_id IS NULL AND ${CHARGEABLE_SQL})`;
