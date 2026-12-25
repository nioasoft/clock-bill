/**
 * Monthly fees that don't come from time entries: a project's fixed fee and a
 * client's retainer. Every screen that shows or bills them loads them here, so
 * "when does it start and stop" has one answer:
 *  - a project's fee ends at its end date or when the project was closed,
 *    whichever is first (the closing month is still charged)
 *  - a retainer starts at its start month and ends when it is switched off
 *  - a deactivated client's fees end the same way as a closed project's
 *  - reopening resumes from that month; the months in between stay uncharged
 */
import type { QueryResult, QueryResultRow } from "pg";
import { calculateFixedMonthlyCharges, monthBounds, type FixedChargeLine, type FixedChargeProject } from "./fixed-charges";
import { addMoney } from "./money";

export interface SqlRunner {
  query<T extends QueryResultRow>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export interface RecurringFee extends FixedChargeProject {
  /** A "deleted" client is only deactivated; its fees stop, its history stays. */
  clientActive: boolean;
  /** When the fee can start if no start date was set. */
  createdAt: string;
  /** Months not charged (YYYY-MM, inclusive): closed, then reopened. */
  pauses?: { from: string; to: string }[];
}

/**
 * New `fee_pauses` of a project/client row that is being reopened: adds the
 * whole months between closing and reopening. For an UPDATE's SET list, where
 * the columns still hold their old values. `today` is a query placeholder.
 */
export const feePausesAfterReopenSql = (today: string): string => `(CASE
  WHEN date_trunc('month', closed_at) + INTERVAL '1 month' < date_trunc('month', ${today}::date)
  THEN fee_pauses || jsonb_build_array(jsonb_build_object(
    'from', to_char(closed_at + INTERVAL '1 month', 'YYYY-MM'),
    'to', to_char(${today}::date - INTERVAL '1 month', 'YYYY-MM')))
  ELSE fee_pauses END)`;

interface FeeFilter {
  /** Omit only in cross-tenant jobs. */
  userId?: string;
  clientId?: string | null;
  /** A project filter leaves retainers out: they belong to the client. */
  projectId?: string | null;
}

export async function loadRecurringFees(db: SqlRunner, filter: FeeFilter): Promise<RecurringFee[]> {
  const { rows } = await db.query<RecurringFee & QueryResultRow>(
    `SELECT 'fixed_monthly' AS type, p.id AS "projectId", p.name AS "projectName",
            c.id AS "clientId", c.name AS "clientName", COALESCE(c.currency, 'ILS') AS currency,
            p.fixed_monthly_fee AS "fixedMonthlyFee",
            p.fixed_monthly_start_date::text AS "fixedMonthlyStartDate",
            LEAST(p.fixed_monthly_end_date, p.closed_at, c.closed_at)::text AS "fixedMonthlyEndDate",
            COALESCE(c.is_active, TRUE) AS "clientActive",
            COALESCE(p.created_at, now())::date::text AS "createdAt",
            p.fee_pauses || c.fee_pauses AS pauses
       FROM projects p
       JOIN clients c ON c.id = p.client_id
      WHERE ($1::text IS NULL OR p.user_id = $1)
        AND ($2::text IS NULL OR c.id = $2)
        AND ($3::text IS NULL OR p.id = $3)
        AND p.fixed_monthly_enabled = TRUE AND COALESCE(p.fixed_monthly_fee, 0) > 0
     UNION ALL
     SELECT 'retainer', '', '', c.id, c.name, COALESCE(c.currency, 'ILS'), c.retainer_monthly_fee,
            c.retainer_start_month || '-01', c.closed_at::text,
            COALESCE(c.is_active, TRUE), COALESCE(c.created_at, now())::date::text, c.fee_pauses
       FROM clients c
      WHERE ($1::text IS NULL OR c.user_id = $1)
        AND ($2::text IS NULL OR c.id = $2)
        AND $3::text IS NULL
        AND c.is_retainer = TRUE AND COALESCE(c.retainer_monthly_fee, 0) > 0
        AND c.retainer_start_month IS NOT NULL
      ORDER BY 5, 3`,
    [filter.userId ?? null, filter.clientId ?? null, filter.projectId ?? null]
  );
  return rows;
}

/** Identifies one fee in one month: what a document can bill only once. */
export function feeKey(fee: { type: FixedChargeLine["type"]; projectId: string | null; clientId: string }, month: string): string {
  return `${fee.type === "retainer" ? `retainer:${fee.clientId}` : fee.projectId}|${month}`;
}

/** Fee-months already on a live document, plus months with a line whose project is unknown. */
export async function loadBilledFeeMonths(
  db: SqlRunner,
  filter: { userId?: string; clientId?: string | null }
): Promise<{ billed: Set<string>; unknownProject: Set<string> }> {
  const { rows } = await db.query<{ type: FixedChargeLine["type"]; projectId: string | null; clientId: string; month: string }>(
    `SELECT DISTINCT l.source_type AS type, l.project_id AS "projectId", d.client_id AS "clientId", l.period_month AS month
       FROM charge_document_lines l
       JOIN charge_documents d ON d.id = l.document_id
      WHERE ($1::text IS NULL OR l.user_id = $1)
        AND ($2::text IS NULL OR d.client_id = $2)
        AND d.status <> 'canceled'
        AND l.source_type IN ('fixed_monthly', 'retainer') AND l.period_month IS NOT NULL`,
    [filter.userId ?? null, filter.clientId ?? null]
  );
  const known = rows.filter((r) => r.type === "retainer" || r.projectId);
  return {
    billed: new Set(known.map((r) => feeKey(r, r.month))),
    unknownProject: new Set(rows.filter((r) => r.type !== "retainer" && !r.projectId).map((r) => `${r.clientId}|${r.month}`)),
  };
}

/** How many months before the current one a forgotten fee still shows as open. */
const OPEN_FEE_MONTHS = 11;

/** YYYY-MM shifted by whole months. */
export function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 1 + delta, 1)).toISOString().slice(0, 7);
}

/**
 * Fee-months not on any live document, through a given month. A fee without a
 * start date counts from when it was created; a deactivated client owes none.
 */
export function openFeeLines(fees: RecurringFee[], billed: Set<string>, throughMonth: string): FixedChargeLine[] {
  const live = fees
    .filter((fee) => fee.clientActive)
    .map((fee) => ({ ...fee, fixedMonthlyStartDate: fee.fixedMonthlyStartDate ?? fee.createdAt }));
  return recurringCharges(live, `${shiftMonth(throughMonth, -OPEN_FEE_MONTHS)}-01`, monthBounds(throughMonth).end)
    .filter((line) => !billed.has(feeKey(line, line.month)));
}

/** Open fees per client, for the "unbilled" figures. */
export async function loadOpenFeeTotals(
  db: SqlRunner,
  filter: { userId: string; clientId?: string },
  throughMonth: string
): Promise<Map<string, number>> {
  const fees = await loadRecurringFees(db, filter);
  if (fees.length === 0) return new Map();
  const { billed } = await loadBilledFeeMonths(db, filter);
  const totals = new Map<string, number>();
  for (const line of openFeeLines(fees, billed, throughMonth)) {
    totals.set(line.clientId, addMoney(totals.get(line.clientId) ?? 0, line.amount));
  }
  return totals;
}

/** The fees due in a range, one line per fee per month. */
export function recurringCharges(fees: RecurringFee[], start: string, end: string): FixedChargeLine[] {
  return fees.flatMap((fee) =>
    calculateFixedMonthlyCharges([fee], start, end).filter(
      (line) => !fee.pauses?.some((pause) => pause.from <= line.month && line.month <= pause.to)
    )
  );
}
