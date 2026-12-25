import { NextRequest, NextResponse } from "next/server";
import { adminQuery } from "@/lib/db";
import { sendEmail, type EmailLocale } from "@/lib/email";
import { pickDueEmail } from "@/lib/trial-emails-schedule";
import { trialEmailFor } from "@/lib/emails/trial";
import { createLogger } from "@/lib/logger";
import { isAuthorizedCron } from "@/lib/cron-auth";
import { CLIENT_LIMITS } from "@/lib/plans";

const logger = createLogger("cron:trial-lifecycle");
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const DAY_MS = 24 * 60 * 60 * 1000;
const norm = (l: string | null): EmailLocale => (l === "en" ? "en" : "he");

interface TrialUserRow extends Record<string, unknown> {
  user_id: string;
  email: string | null;
  locale: string | null;
  trial_started_at: string;
  trial_ends_at: string | null;
  sent_keys: string[]; // aggregated already-sent keys
  active_client_count: number;
}

/** Send the one email this user is due, if any. Returns whether one was sent. */
async function sendDueEmail(row: TrialUserRow, now: number, appUrl: string): Promise<boolean> {
  const startedMs = new Date(row.trial_started_at).getTime();
  const daysSinceStart = Math.floor((now - startedMs) / DAY_MS);
  const due = pickDueEmail(daysSinceStart, new Set(row.sent_keys));
  if (!due || !row.email || !row.trial_ends_at) return false;

  // Reserve the send atomically: only proceed if WE inserted the row (no prior send).
  const reserve = await adminQuery(
    `INSERT INTO trial_emails_sent (user_id, email_key) VALUES ($1, $2)
     ON CONFLICT (user_id, email_key) DO NOTHING`,
    [row.user_id, due]
  );
  if ((reserve.rowCount ?? 0) === 0) return false; // already sent by a concurrent/earlier run

  const endsMs = new Date(row.trial_ends_at).getTime();
  const daysLeft = Math.max(0, Math.ceil((endsMs - now) / DAY_MS));
  const { subject, html } = trialEmailFor(due, norm(row.locale), {
    appUrl,
    daysLeft,
    lockedCount: Math.max(0, row.active_client_count - CLIENT_LIMITS.free),
  });
  if (await sendEmail({ to: row.email, subject, html })) return true;

  // Release the reservation so a later run retries instead of suppressing
  // this email forever (the reserve still prevents concurrent double-sends).
  await adminQuery(`DELETE FROM trial_emails_sent WHERE user_id = $1 AND email_key = $2`, [row.user_id, due]);
  throw new Error(`trial email ${due} not sent; released reservation for retry`);
}

export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.clock-bill.com";
  const now = Date.now();
  let sent = 0;
  let failed = 0;

  // Candidates: non-founding, free/null tier, trial started, with a verified email.
  // Skip anyone who ever subscribed (a churned customer is not a trial user). Aggregate already-sent keys + active client count.
  const rows = await adminQuery<TrialUserRow>(
    `SELECT up.user_id, u.email, up.locale, up.trial_started_at, up.trial_ends_at,
            COALESCE(array_agg(tes.email_key) FILTER (WHERE tes.email_key IS NOT NULL), '{}') AS sent_keys,
            (SELECT COUNT(*)::int FROM clients c WHERE c.user_id = up.user_id AND c.is_active = TRUE) AS active_client_count
       FROM user_profiles up
       JOIN "user" u ON u.id = up.user_id
       LEFT JOIN trial_emails_sent tes ON tes.user_id = up.user_id
      WHERE up.trial_started_at IS NOT NULL
        AND COALESCE(up.founding, FALSE) = FALSE
        AND COALESCE(up.subscription_tier, 'free') = 'free'
        AND up.polar_subscription_id IS NULL
        AND u.email IS NOT NULL
        AND u.email_verified = TRUE
      GROUP BY up.user_id, u.email, up.locale, up.trial_started_at, up.trial_ends_at`,
    []
  );

  for (const row of rows.rows) {
    try {
      if (await sendDueEmail(row, now, appUrl)) sent++;
    } catch (error) {
      // One user's failure must not cost everyone after them their email.
      failed++;
      logger.error("trial email failed for user", error, { userId: row.user_id });
    }
  }

  logger.info("trial-lifecycle run complete", { candidates: rows.rows.length, sent, failed });
  return NextResponse.json({ ok: failed === 0, candidates: rows.rows.length, sent, failed });
}
