import { NextRequest, NextResponse } from "next/server";
import { adminQuery } from "@/lib/db";
import { isPushConfigured, sendPushToUser } from "@/lib/push";
import { createLogger } from "@/lib/logger";
import { isAuthorizedCron } from "@/lib/cron-auth";
import { sendEmail } from "@/lib/email";
import { settlementReminderEmail } from "@/lib/emails/settlement-reminder";
import { isSettlementReminderDue } from "@/lib/settlements";
import { formatCurrency } from "@/lib/currency";
import { ENTRY_AMOUNT_SQL, UNBILLED_SQL } from "@/lib/entry-pricing";
import { dueReminderDate, localNow, reminderMinutes } from "@/lib/push-schedule";

const logger = createLogger("cron:notifications");

// pg + web-push need the Node runtime; always run dynamically.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Localized push copy (server context has no next-intl request scope, so mirror
 * the Dashboard.notifications strings inline — keep in sync with messages/*.json).
 */
type Loc = "he" | "en";
const norm = (l: string | null): Loc => (l === "en" ? "en" : "he");

function longTimerCopy(locale: Loc, elapsedMinutes: number) {
  const hours = Math.floor(elapsedMinutes / 60);
  const mins = elapsedMinutes % 60;
  if (locale === "en") {
    return {
      title: "Timer has been running for a long time",
      body:
        hours > 0
          ? `The timer has been running for ${hours} hours and ${mins} minutes. Maybe take a break?`
          : `The timer has been running for ${elapsedMinutes} minutes. Maybe take a break?`,
    };
  }
  return {
    title: "הטיימר רץ זמן רב",
    body:
      hours > 0
        ? `הטיימר רץ כבר ${hours} שעות ו-${mins} דקות. אולי כדאי לקחת הפסקה?`
        : `הטיימר רץ כבר ${elapsedMinutes} דקות. אולי כדאי לקחת הפסקה?`,
  };
}

function dailyReminderCopy(locale: Loc) {
  return locale === "en"
    ? { title: "Daily reminder", body: "Hi! You haven't logged any time entries today. Start logging your time." }
    : { title: "תזכורת יומית", body: "שלום! עדיין לא הזנת רשומות זמן היום. למשל, התחל לרשום זמן." };
}

function settlementCopy(locale: Loc, count: number) {
  return locale === "en"
    ? { title: "Settlements ready", body: `You have ${count} client${count === 1 ? "" : "s"} ready for settlement.` }
    : { title: "התחשבנויות לביצוע", body: `יש לך ${count} לקוחות מוכנים להתחשבנות.` };
}

interface ReminderRow extends Record<string, unknown> {
  user_id: string;
  locale: string | null;
  timezone: string | null;
  daily_reminder_time: string | null;
  last_reminder_date: string | null;
}
interface LongTimerRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  locale: string | null;
  elapsed_minutes: number;
}
interface SettlementRow extends Record<string, unknown> {
  client_id: string;
  user_id: string;
  client_name: string;
  currency: string;
  settlement_billing_day: number;
  unbilled_total: number;
  locale: string | null;
  timezone: string | null;
  daily_reminder_time: string | null;
  user_email: string | null;
  reminded_at: string | null;
}

interface StageResult {
  sent: number;
  failed: number;
}

/** Run `send` per item; one item's failure is logged and never stops the rest. */
async function forEachIsolated<T>(
  stage: string,
  items: Iterable<T>,
  send: (item: T) => Promise<boolean>
): Promise<StageResult> {
  const result: StageResult = { sent: 0, failed: 0 };
  for (const item of items) {
    try {
      if (await send(item)) result.sent += 1;
    } catch (error) {
      result.failed += 1;
      logger.error(`${stage}: item failed`, error);
    }
  }
  return result;
}

/** Daily reminder at the user's local time, only on days with no entries. */
async function sendDailyReminders(now: Date): Promise<StageResult> {
  // Time math lives in lib/push-schedule.ts: a malformed stored timezone / time
  // would make a SQL cast throw for every user.
  const { rows } = await adminQuery<ReminderRow>(
    `SELECT up.user_id, up.locale, up.timezone, up.daily_reminder_time,
            to_char(up.last_reminder_date, 'YYYY-MM-DD') AS last_reminder_date
       FROM user_profiles up
      WHERE up.daily_reminder_enabled = true
        AND EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = up.user_id)`
  );

  return forEachIsolated("daily reminder", rows, async (row) => {
    const dueDate = dueReminderDate({
      local: localNow(row.timezone, now),
      reminderTime: row.daily_reminder_time,
      lastReminderDate: row.last_reminder_date,
    });
    if (!dueDate) return false;

    // Reserve first, and only if nothing was logged for that local day.
    const reserved = await adminQuery(
      `UPDATE user_profiles SET last_reminder_date = $2::date, updated_at = NOW()
        WHERE user_id = $1
          AND (last_reminder_date IS NULL OR last_reminder_date < $2::date)
          AND NOT EXISTS (SELECT 1 FROM time_entries te WHERE te.user_id = $1 AND te.date = $2::date)`,
      [row.user_id, dueDate]
    );
    if ((reserved.rowCount ?? 0) === 0) return false;

    const locale = norm(row.locale);
    const sent = await sendPushToUser(row.user_id, {
      ...dailyReminderCopy(locale),
      url: "/dashboard",
      tag: "daily-reminder",
      lang: locale,
    });
    if (sent > 0) return true;
    // Nothing delivered: release so the next tick can retry.
    await adminQuery(`UPDATE user_profiles SET last_reminder_date = $2::date WHERE user_id = $1`, [
      row.user_id,
      row.last_reminder_date,
    ]);
    return false;
  });
}

/** A running, non-paused timer past the user's threshold, once per run. */
async function sendLongTimerAlerts(): Promise<StageResult> {
  const { rows } = await adminQuery<LongTimerRow>(
    `SELECT te.id, te.user_id, p.locale,
            FLOOR((EXTRACT(EPOCH FROM ((now() AT TIME ZONE 'UTC') - te.start_time)) * 1000
                   - COALESCE(te.total_paused_time, 0)) / 60000)::int AS elapsed_minutes
       FROM time_entries te
       JOIN user_profiles p ON p.user_id = te.user_id
      WHERE te.start_time IS NOT NULL
        AND te.end_time IS NULL
        AND te.paused_at IS NULL
        AND te.long_timer_notified_at IS NULL
        AND COALESCE(p.long_timer_enabled, true) = true
        AND (EXTRACT(EPOCH FROM ((now() AT TIME ZONE 'UTC') - te.start_time)) * 1000
             - COALESCE(te.total_paused_time, 0)) / 60000 >= COALESCE(p.long_timer_threshold, 120)`
  );

  return forEachIsolated("long timer", rows, async (row) => {
    // Reserve first: only the run that flips NULL -> now() sends the push.
    const reserved = await adminQuery(
      `UPDATE time_entries SET long_timer_notified_at = now()
        WHERE id = $1 AND long_timer_notified_at IS NULL`,
      [row.id]
    );
    if ((reserved.rowCount ?? 0) === 0) return false;
    const locale = norm(row.locale);
    const sent = await sendPushToUser(row.user_id, {
      ...longTimerCopy(locale, row.elapsed_minutes),
      url: "/dashboard",
      tag: `long-timer-${row.id}`,
      lang: locale,
    });
    if (sent > 0) return true;
    // Nothing delivered (no subscription yet) - release so a later tick can retry.
    await adminQuery(`UPDATE time_entries SET long_timer_notified_at = NULL WHERE id = $1`, [row.id]);
    return false;
  });
}

/** Settlement digest: once per cycle, from each client's billing day. */
async function sendSettlementReminders(now: Date, pushOn: boolean): Promise<StageResult> {
  // The INNER JOINs guarantee at least one unbilled entry per row (no HAVING).
  const { rows } = await adminQuery<SettlementRow>(
    `SELECT c.id AS client_id, c.user_id, c.name AS client_name,
            COALESCE(c.currency, 'ILS') AS currency, c.settlement_billing_day,
            COALESCE(SUM(${ENTRY_AMOUNT_SQL}), 0)::float8 AS unbilled_total,
            up.locale, up.timezone, up.daily_reminder_time, u.email AS user_email,
            to_char(c.settlement_reminded_at, 'YYYY-MM-DD') AS reminded_at
       FROM clients c
       JOIN projects p ON p.client_id = c.id
       JOIN time_entries te ON te.project_id = p.id
       JOIN user_profiles up ON up.user_id = c.user_id
       JOIN "user" u ON u.id = c.user_id
      WHERE c.settlement_billing_day IS NOT NULL
        AND c.is_active = true
        AND ${UNBILLED_SQL}
      GROUP BY c.id, c.user_id, c.name, c.currency, c.settlement_billing_day,
               c.settlement_reminded_at, up.locale, up.timezone, up.daily_reminder_time, u.email`
  );

  // Group strictly by user (tenant isolation): one push + one email per user.
  const byUser = new Map<string, SettlementRow[]>();
  for (const r of rows) {
    const local = localNow(r.timezone, now);
    // Due = billing day reached, not reminded since, and past the morning anchor.
    const due =
      local.minutes >= reminderMinutes(r.daily_reminder_time) &&
      isSettlementReminderDue({
        billingDay: r.settlement_billing_day,
        remindedAt: r.reminded_at,
        today: local.date,
      });
    if (due) byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r]);
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.clock-bill.com";
  return forEachIsolated("settlement reminder", byUser, async ([userId, clients]) => {
    const { locale, user_email: to, timezone } = clients[0];
    const loc = norm(locale);

    let delivered = false;
    if (to) {
      const { subject, html } = settlementReminderEmail(loc, {
        clients: clients.map((r) => ({
          name: r.client_name,
          amountLabel: formatCurrency(r.unbilled_total, r.currency, loc),
        })),
        dashboardUrl: `${appUrl}${loc === "en" ? "/en" : ""}/dashboard`,
      });
      delivered = await sendEmail({ to, subject, html });
    }
    if (pushOn) {
      const pushed = await sendPushToUser(userId, {
        ...settlementCopy(loc, clients.length),
        url: "/dashboard",
        tag: "settlement-reminder",
        lang: loc,
      });
      delivered = delivered || pushed > 0;
    }
    // Leave the clients unmarked so the next tick retries.
    if (!delivered) throw new Error("settlement reminder not delivered");

    await adminQuery(
      `UPDATE clients SET settlement_reminded_at = $3::date, updated_at = NOW()
        WHERE id = ANY($1::text[]) AND user_id = $2`,
      [clients.map((r) => r.client_id), userId, localNow(timezone, now).date]
    );
    return true;
  });
}

/** Run a stage; a failure to even load its rows must not stop the other stages. */
async function runStage(name: string, stage: () => Promise<StageResult>): Promise<StageResult> {
  try {
    return await stage();
  } catch (error) {
    logger.error(`${name}: stage failed`, error);
    return { sent: 0, failed: 1 };
  }
}

/**
 * GET /api/cron/notifications
 *
 * Fired by a Vercel cron (every 15 min) to deliver notifications that must work
 * when the app is closed. Not every 5: Neon suspends after 5 idle minutes, so a
 * 5-min cron kept the compute awake 24/7 (~$18/month for 0.25 CU). A reminder
 * may therefore land up to 14 min after its set time.
 *
 * Cross-tenant, so it reads/writes via the privileged adminQuery() connection
 * (bypasses RLS). Protected by CRON_SECRET when set. Returns 500 when anything
 * failed, so the run shows up as failed in Vercel.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const now = new Date();
  const pushOn = isPushConfigured();
  const skipped: StageResult = { sent: 0, failed: 0 };

  const reminders = pushOn ? await runStage("daily reminders", () => sendDailyReminders(now)) : skipped;
  const longTimers = pushOn ? await runStage("long timers", sendLongTimerAlerts) : skipped;
  const settlements = await runStage("settlements", () => sendSettlementReminders(now, pushOn));

  const failed = reminders.failed + longTimers.failed + settlements.failed;
  return NextResponse.json(
    { ok: failed === 0, reminders: reminders.sent, longTimers: longTimers.sent, settlements: settlements.sent, failed },
    { status: failed === 0 ? 200 : 500 }
  );
}
