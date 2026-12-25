/**
 * Server-side checks for the fixed-monthly / retainer lines a client asks to
 * put on a charge document. The browser sends the amount, so nothing in the
 * request is trusted: the fee must be the project's real fee, active in that
 * month, and not already on another live document.
 */
import type { PoolClient } from "pg";
import type { z } from "zod";
import { calculateFixedMonthlyCharges, monthBounds } from "./fixed-charges";
import type { computedLineSchema } from "./schemas/charge-documents";

type ComputedLine = z.infer<typeof computedLineSchema>;

const sameAmount = (a: number, b: number): boolean => Math.abs(a - b) < 0.005;

/**
 * Throws COMPUTED_LINE_INVALID or PERIOD_ALREADY_BILLED. Locks the projects, so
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

  if (lines.some((l) => l.sourceType === "retainer")) {
    const retainer = await tx.query<{ fee: number | null }>(
      `SELECT retainer_monthly_fee AS fee FROM clients WHERE id = $1 AND user_id = $2`,
      [clientId, userId]
    );
    const fee = retainer.rows[0]?.fee ?? null;
    if (lines.some((l) => l.sourceType === "retainer" && (fee === null || !sameAmount(l.amount, fee)))) {
      throw new Error("COMPUTED_LINE_INVALID");
    }
  }

  const fixed = lines.filter((l) => l.sourceType === "fixed_monthly");
  if (fixed.length === 0) return names;
  const projectIds = [...new Set(fixed.map((l) => l.projectId ?? ""))];
  const projects = await tx.query<{
    id: string; name: string; fee: number | null; start_date: string | null; end_date: string | null;
  }>(
    `SELECT id, name, fixed_monthly_fee AS fee,
            fixed_monthly_start_date::text AS start_date, fixed_monthly_end_date::text AS end_date
       FROM projects
      WHERE id = ANY($1::text[]) AND client_id = $2 AND user_id = $3 AND fixed_monthly_enabled = TRUE
      ORDER BY id
      FOR UPDATE`,
    [projectIds, clientId, userId]
  );
  const byId = new Map(projects.rows.map((p) => [p.id, p]));

  const requested = new Set<string>();
  for (const line of fixed) {
    const project = byId.get(line.projectId ?? "");
    if (!project) throw new Error("COMPUTED_LINE_INVALID");
    const { start, end } = monthBounds(line.periodMonth);
    const [charge] = calculateFixedMonthlyCharges(
      [{
        projectId: project.id, projectName: project.name, clientId, clientName: "", currency: "",
        fixedMonthlyFee: project.fee ?? 0,
        fixedMonthlyStartDate: project.start_date, fixedMonthlyEndDate: project.end_date,
      }],
      start,
      end
    );
    if (!charge || !sameAmount(line.amount, charge.amount)) throw new Error("COMPUTED_LINE_INVALID");
    const key = `${project.id}|${line.periodMonth}`;
    if (requested.has(key)) throw new Error("PERIOD_ALREADY_BILLED");
    requested.add(key);
    names.set(project.id, project.name);
  }

  const billed = await tx.query<{ key: string }>(
    `SELECT l.project_id || '|' || l.period_month AS key
       FROM charge_document_lines l
       JOIN charge_documents d ON d.id = l.document_id
      WHERE l.user_id = $1 AND d.status <> 'canceled'
        AND l.project_id = ANY($2::text[]) AND l.period_month IS NOT NULL`,
    [userId, projectIds]
  );
  if (billed.rows.some((r) => requested.has(r.key))) throw new Error("PERIOD_ALREADY_BILLED");
  return names;
}
