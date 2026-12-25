/**
 * Plan-lock enforcement for the client-count cap. When a user's effective tier
 * caps active clients (free=1, starter=5), clients beyond the cap are
 * "plan-locked": billable writes are rejected (402) until the user upgrades or
 * switches which client is active. Reads/deletes/archiving stay allowed.
 */
import { NextResponse } from "next/server";
import type { PoolClient } from "pg";
import { getUserPlan, resolvePlan, type PlanRow } from "@/lib/entitlements";

/**
 * Given active client ids already ordered by rank DESC (most-active first) and
 * the tier's client limit, return the ids that are locked (the over-limit tail).
 * A non-finite limit (unlimited) locks nothing.
 */
export function computeLockedClientIds(rankedActiveIds: string[], clientLimit: number): string[] {
  if (!Number.isFinite(clientLimit)) return [];
  return rankedActiveIds.slice(clientLimit);
}

/**
 * The set of plan-locked client ids for a user (empty when unlimited/under cap).
 *
 * Inside withTransaction(), pass that transaction's client. Otherwise this
 * checks out a SECOND pooled connection while the first is held, and a handful
 * of concurrent writers (pool max 5) all wait on each other until they time out.
 */
export async function getLockedClientIds(userId: string, tx?: PoolClient): Promise<Set<string>> {
  const plan = tx ? await getUserPlanInTransaction(userId, tx) : await getUserPlan(userId);
  if (!Number.isFinite(plan.clientLimit)) return new Set();
  const run = tx ? tx.query.bind(tx) : (await import("@/lib/db")).query;
  const result = await run<{ id: string }>(
    `SELECT c.id
       FROM clients c
       LEFT JOIN projects p ON p.client_id = c.id AND p.user_id = c.user_id
       LEFT JOIN time_entries te ON te.project_id = p.id AND te.user_id = c.user_id
      WHERE c.user_id = $1 AND c.is_active = TRUE
      GROUP BY c.id
      ORDER BY GREATEST(
        COALESCE(c.plan_priority_at, c.created_at),
        COALESCE(MAX(te.created_at), c.created_at)
      ) DESC, c.created_at DESC, c.id DESC`,
    [userId]
  );
  const ranked = result.rows.map((r) => r.id);
  return new Set(computeLockedClientIds(ranked, plan.clientLimit));
}

async function getUserPlanInTransaction(userId: string, tx: PoolClient) {
  const result = await tx.query<PlanRow>(
    `SELECT subscription_tier, subscription_status, subscription_period_end, founding, trial_ends_at
       FROM user_profiles WHERE user_id = $1`,
    [userId]
  );
  return resolvePlan(result.rows[0], new Date());
}

/** Type guard for the in-transaction plan-locked sentinel returned by routes. */
export function isPlanLockedSentinel(value: unknown): value is { planLocked: true } {
  return typeof value === "object" && value !== null && (value as { planLocked?: unknown }).planLocked === true;
}

/** Standard 402 response for a blocked write to a plan-locked client. */
export function lockedClientResponse(): NextResponse {
  return NextResponse.json(
    { success: false, error_code: "CLIENT_PLAN_LOCKED", message: "הלקוח נעול. שדרג את המסלול או הפוך אותו ללקוח הפעיל." },
    { status: 402 }
  );
}
