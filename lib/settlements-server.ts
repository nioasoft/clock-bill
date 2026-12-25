/**
 * Clients with a settlement day and something to bill: unbilled work, a fixed
 * project fee or a retainer. Shared by the dashboard and the reminder cron.
 */
import type { QueryResultRow } from "pg";
import { ENTRY_AMOUNT_SQL, UNBILLED_SQL } from "./entry-pricing";
import { addMoney } from "./money";
import { loadBilledFeeMonths, loadRecurringFees, openFeeLines, type SqlRunner } from "./recurring-fees";
import { settledMonth } from "./settlements";

export interface SettlementClient {
  clientId: string;
  userId: string;
  clientName: string;
  currency: string;
  billingDay: number;
  remindedAt: string | null;
  unbilledTotal: number;
}

/**
 * `today` is resolved per user, since the cron spans timezones. Omit `userId`
 * only in cross-tenant jobs.
 */
export async function loadSettlementClients(
  db: SqlRunner,
  today: (userId: string) => string,
  userId?: string
): Promise<SettlementClient[]> {
  const { rows } = await db.query<SettlementClient & { entryCount: number } & QueryResultRow>(
    `SELECT c.id AS "clientId", c.user_id AS "userId", c.name AS "clientName",
            COALESCE(c.currency, 'ILS') AS currency, c.settlement_billing_day AS "billingDay",
            to_char(c.settlement_reminded_at, 'YYYY-MM-DD') AS "remindedAt",
            COUNT(te.id)::int AS "entryCount",
            COALESCE(SUM(${ENTRY_AMOUNT_SQL}) FILTER (WHERE te.id IS NOT NULL), 0)::float8 AS "unbilledTotal"
       FROM clients c
       LEFT JOIN user_profiles up ON up.user_id = c.user_id
       LEFT JOIN projects p ON p.client_id = c.id
       LEFT JOIN time_entries te ON te.project_id = p.id AND ${UNBILLED_SQL}
      WHERE ($1::text IS NULL OR c.user_id = $1)
        AND c.settlement_billing_day IS NOT NULL AND c.is_active = TRUE
      GROUP BY c.id`,
    [userId ?? null]
  );
  if (rows.length === 0) return [];
  const fees = await loadRecurringFees(db, { userId });
  const { billed } = await loadBilledFeeMonths(db, { userId });

  return rows.flatMap(({ entryCount, ...client }) => {
    const open = openFeeLines(
      fees.filter((fee) => fee.clientId === client.clientId),
      billed,
      settledMonth(client.billingDay, today(client.userId))
    );
    if (entryCount === 0 && open.length === 0) return [];
    return [{ ...client, unbilledTotal: open.reduce((sum, line) => addMoney(sum, line.amount), client.unbilledTotal) }];
  });
}
