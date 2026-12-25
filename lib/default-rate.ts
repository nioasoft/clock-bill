/**
 * The hourly rate to snapshot on an entry that arrived without one, resolved in
 * the same order the pickers use (pickDefaultHourlyRate): a rate scoped to the
 * project, the client's default, any other client-wide hourly rate, then the
 * client's and the profile's plain default rate.
 */
import type { PoolClient } from "pg";

export interface DefaultRate {
  rate: number | null;
  label: string | null;
}

export async function resolveDefaultHourlyRate(
  tx: PoolClient,
  userId: string,
  projectId: string
): Promise<DefaultRate> {
  const result = await tx.query<DefaultRate>(
    `SELECT COALESCE(cr.rate, c.default_rate, up.default_rate) AS rate, cr.name AS label
       FROM projects p
       JOIN clients c ON c.id = p.client_id AND c.user_id = p.user_id
       LEFT JOIN user_profiles up ON up.user_id = p.user_id
       LEFT JOIN LATERAL (
         SELECT r.rate, r.name
           FROM client_rates r
          WHERE r.client_id = c.id AND r.user_id = p.user_id AND r.kind = 'hourly'
            AND (r.project_id = p.id OR r.project_id IS NULL)
          ORDER BY (r.project_id IS NOT NULL) DESC, r.is_default DESC, r.created_at, r.id
          LIMIT 1
       ) cr ON TRUE
      WHERE p.id = $1 AND p.user_id = $2`,
    [projectId, userId]
  );
  return result.rows[0] ?? { rate: null, label: null };
}
