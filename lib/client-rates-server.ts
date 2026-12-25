/**
 * Saves a client's full rates list by updating rows in place. Deleting and
 * re-inserting would give every rate a new id on each client save, which
 * detaches the tasks and work templates that reference it.
 */
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { applyRateChange, type RateChange } from "./rate-changes";
import type { ClientRateInput } from "./schemas/rates";

export interface ExistingRate {
  id: string;
  kind: string;
  name: string;
  project_id: string | null;
}

const naturalKey = (kind: string, name: string, projectId: string | null | undefined): string =>
  JSON.stringify([kind, name.trim().toLowerCase(), projectId ?? null]);

/**
 * The row id each incoming rate should be stored under: its own id when that is
 * really one of this client's rows, else an unclaimed row with the same
 * kind + name + project (callers that don't send ids), else null for a new row.
 * No existing id is ever returned twice.
 */
export function matchRateIds(incoming: ClientRateInput[], existing: ExistingRate[]): (string | null)[] {
  const free = new Map(existing.map((r) => [r.id, r]));
  const ids = incoming.map((r) => (r.id && free.delete(r.id) ? r.id : null));
  return incoming.map((r, i) => {
    if (ids[i]) return ids[i];
    const key = naturalKey(r.kind, r.name, r.projectId);
    const match = [...free.values()].find((e) => naturalKey(e.kind, e.name, e.project_id) === key);
    if (match) free.delete(match.id);
    return match?.id ?? null;
  });
}

/** Make the client's stored rates equal `rates`. Runs in the caller's transaction. */
export async function saveClientRates(
  tx: PoolClient,
  userId: string,
  clientId: string,
  rates: ClientRateInput[]
): Promise<void> {
  const existing = await tx.query<ExistingRate>(
    `SELECT id, kind, name, project_id FROM client_rates
      WHERE client_id = $1 AND user_id = $2 ORDER BY created_at, id FOR UPDATE`,
    [clientId, userId]
  );
  const ids = matchRateIds(rates, existing.rows).map((id) => id ?? randomUUID());

  await tx.query(
    `DELETE FROM client_rates WHERE client_id = $1 AND user_id = $2 AND NOT (id = ANY($3::text[]))`,
    [clientId, userId, ids]
  );
  if (rates.length === 0) return;
  await tx.query(
    `INSERT INTO client_rates (id, user_id, client_id, kind, name, rate, is_default, unit, project_id)
     SELECT i, $1, $2, k, n, rt, d, u, p
       FROM unnest($3::text[], $4::text[], $5::text[], $6::float8[], $7::boolean[], $8::text[], $9::text[])
         AS t(i, k, n, rt, d, u, p)
     ON CONFLICT (id) DO UPDATE
       SET kind = EXCLUDED.kind, name = EXCLUDED.name, rate = EXCLUDED.rate,
           is_default = EXCLUDED.is_default, unit = EXCLUDED.unit, project_id = EXCLUDED.project_id
     WHERE client_rates.user_id = $1 AND client_rates.client_id = $2`,
    [
      userId,
      clientId,
      ids,
      rates.map((r) => r.kind),
      rates.map((r) => r.name.trim()),
      rates.map((r) => r.rate),
      rates.map((r) => (r.kind === "hourly" ? r.isDefault : false)),
      rates.map((r) => (r.kind === "item" ? r.unit ?? null : null)),
      rates.map((r) => r.projectId ?? null),
    ]
  );
}

export type ChangeRateFailure = "clientNotFound" | "planLocked" | "invalidProject" | "notFound" | "duplicate" | "full";

/**
 * Apply one change to a client's rates in the caller's transaction. Locks the
 * client row first, so two edits at once can't overwrite each other's list.
 * Returns null on success.
 */
export async function changeClientRate(
  tx: PoolClient,
  userId: string,
  clientId: string,
  change: RateChange
): Promise<ChangeRateFailure | null> {
  const owned = await tx.query(`SELECT id FROM clients WHERE id = $1 AND user_id = $2 FOR UPDATE`, [clientId, userId]);
  if (owned.rows.length === 0) return "clientNotFound";
  const { getLockedClientIds } = await import("./plan-guard");
  if ((await getLockedClientIds(userId, tx)).has(clientId)) return "planLocked";

  // An id from another client would be stored and then never offered anywhere.
  const projectId = change.type === "add" ? change.rate.projectId : change.type === "update" ? change.fields.projectId : null;
  if (projectId) {
    const project = await tx.query(
      `SELECT id FROM projects WHERE id = $1 AND client_id = $2 AND user_id = $3`,
      [projectId, clientId, userId]
    );
    if (project.rows.length === 0) return "invalidProject";
  }

  const current = await tx.query<ClientRateInput>(
    `SELECT id, kind, name, rate, is_default AS "isDefault", unit, project_id AS "projectId"
       FROM client_rates WHERE client_id = $1 AND user_id = $2 ORDER BY created_at, id`,
    [clientId, userId]
  );
  const result = applyRateChange(current.rows, change);
  if (!result.ok) return result.reason;
  await saveClientRates(tx, userId, clientId, result.rates);

  // The client's plain default follows its default hourly rate; with none left it stays.
  const fallback = result.rates.find((r) => r.kind === "hourly" && r.isDefault);
  if (fallback) {
    await tx.query(`UPDATE clients SET default_rate = $1 WHERE id = $2 AND user_id = $3`, [fallback.rate, clientId, userId]);
  }
  return null;
}
