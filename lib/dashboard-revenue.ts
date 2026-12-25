/**
 * Shapes the dashboard's revenue figures. Amounts in different currencies are
 * never added together: the headline figures are in the user's default
 * currency, everything else is reported per currency.
 */
import { addMoney } from "./money";
import { CHARGEABLE_SQL, ENTRY_AMOUNT_SQL, PROFILE_JOIN_SQL } from "./entry-pricing";

export interface RevenueRow {
  currency: string;
  isItem: boolean;
  today: number;
  week: number;
  month: number;
}

export interface RevenueFigure {
  total: number;
  hours: number;
  items: number;
}

export interface RevenueByPeriod {
  today: RevenueFigure;
  week: RevenueFigure;
  month: RevenueFigure;
}

/**
 * Per (currency, kind) revenue as a JSON array, for embedding as a scalar
 * subquery. $1 user, $2 month start, $3 today, $4 week start. The scan window is
 * the earlier of month/week, since a week can start before the 1st.
 */
export const REVENUE_ROWS_SQL = `COALESCE((SELECT json_agg(r) FROM (
    SELECT COALESCE(c.currency, 'ILS') AS currency,
           (te.billing_kind IS NOT DISTINCT FROM 'item') AS "isItem",
           COALESCE(SUM(${ENTRY_AMOUNT_SQL}) FILTER (WHERE te.date = $3), 0)  AS today,
           COALESCE(SUM(${ENTRY_AMOUNT_SQL}) FILTER (WHERE te.date >= $4), 0) AS week,
           COALESCE(SUM(${ENTRY_AMOUNT_SQL}) FILTER (WHERE te.date >= $2), 0) AS month
      FROM time_entries te
      JOIN projects p ON te.project_id = p.id
      JOIN clients c ON p.client_id = c.id
      ${PROFILE_JOIN_SQL}
     WHERE te.user_id = $1
       AND te.date >= LEAST($2::date, $4::date)
       AND ${CHARGEABLE_SQL}
     GROUP BY 1, 2) r), '[]'::json)`;

function emptyPeriods(): RevenueByPeriod {
  const zero = (): RevenueFigure => ({ total: 0, hours: 0, items: 0 });
  return { today: zero(), week: zero(), month: zero() };
}

/**
 * Group revenue per currency. Fixed monthly fees join the month's hours bucket
 * only: a retainer isn't "earned today". The default currency always exists in
 * the result, even when it has no revenue.
 */
export function revenueByCurrency(
  rows: RevenueRow[],
  fixedMonthly: Record<string, number>,
  defaultCurrency: string
): Map<string, RevenueByPeriod> {
  const result = new Map<string, RevenueByPeriod>([[defaultCurrency, emptyPeriods()]]);
  const periodsFor = (currency: string): RevenueByPeriod => {
    const existing = result.get(currency);
    if (existing) return existing;
    const created = emptyPeriods();
    result.set(currency, created);
    return created;
  };
  const add = (figure: RevenueFigure, kind: "hours" | "items", amount: number) => {
    figure[kind] = addMoney(figure[kind], amount);
    figure.total = addMoney(figure.total, amount);
  };

  for (const row of rows) {
    const periods = periodsFor(row.currency);
    const kind = row.isItem ? "items" : "hours";
    add(periods.today, kind, Number(row.today));
    add(periods.week, kind, Number(row.week));
    add(periods.month, kind, Number(row.month));
  }
  for (const [currency, amount] of Object.entries(fixedMonthly)) {
    add(periodsFor(currency).month, "hours", amount);
  }
  return result;
}
