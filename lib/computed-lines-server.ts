/**
 * Server-side checks for the monthly-fee lines (project fixed fee / client
 * retainer) a browser asks to put on a charge document. It sends the amount, so
 * nothing in the request is trusted: the fee must be the real one, active in
 * that month, and not already on another live document.
 */
import type { PoolClient } from "pg";
import type { z } from "zod";
import { monthBounds } from "./fixed-charges";
import { feeKey, loadBilledFeeMonths, loadRecurringFees, recurringCharges } from "./recurring-fees";
import type { computedLineSchema } from "./schemas/charge-documents";

type ComputedLine = z.infer<typeof computedLineSchema>;

const sameAmount = (a: number, b: number): boolean => Math.abs(a - b) < 0.005;

/**
 * Throws COMPUTED_LINE_INVALID or PERIOD_ALREADY_BILLED. Locks the client, so
 * two simultaneous requests can't both bill the same month. Returns the
 * project names by id, for the line snapshot.
 */
export async function validateComputedLines(
  tx: PoolClient,
  userId: string,
  clientId: string,
  lines: ComputedLine[]
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (lines.length === 0) return names;

  await tx.query(`SELECT id FROM clients WHERE id = $1 AND user_id = $2 FOR UPDATE`, [clientId, userId]);
  const fees = await loadRecurringFees(tx, { userId, clientId });
  const { billed } = await loadBilledFeeMonths(tx, { userId, clientId });

  const requested = new Set<string>();
  for (const line of lines) {
    const fee = fees.find((f) =>
      line.sourceType === "retainer" ? f.type === "retainer" : f.type !== "retainer" && f.projectId === line.projectId
    );
    const { start, end } = monthBounds(line.periodMonth);
    const [charge] = fee ? recurringCharges([fee], start, end) : [];
    if (!charge || !sameAmount(line.amount, charge.amount)) throw new Error("COMPUTED_LINE_INVALID");
    const key = feeKey(charge, line.periodMonth);
    if (requested.has(key) || billed.has(key)) throw new Error("PERIOD_ALREADY_BILLED");
    requested.add(key);
    if (charge.projectId) names.set(charge.projectId, charge.projectName);
  }
  return names;
}
