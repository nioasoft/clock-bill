/**
 * Pure scheduling rules for the notifications cron. Local time is computed here
 * rather than in SQL on purpose: one malformed stored timezone / reminder time
 * makes a Postgres cast throw and would abort the run for every user.
 */
export const DEFAULT_TIMEZONE = "Asia/Jerusalem";
const DEFAULT_REMINDER_MINUTES = 9 * 60;
const DAY_MINUTES = 24 * 60;

/** How long after its set time a daily reminder may still go out (missed ticks). */
export const REMINDER_CATCH_UP_MINUTES = 60;

/** 24h HH:MM, the only accepted shape for a stored reminder time. */
export const REMINDER_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface LocalNow {
  /** YYYY-MM-DD in the user's timezone. */
  date: string;
  /** Minutes since the user's local midnight. */
  minutes: number;
}

export function isValidTimeZone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

/** Current local date + time of day; an unknown timezone falls back to Israel. */
export function localNow(timezone: string | null, now: Date): LocalNow {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone && isValidTimeZone(timezone) ? timezone : DEFAULT_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

/** Minutes since midnight for a stored HH:MM; anything malformed means 09:00. */
export function reminderMinutes(time: string | null): number {
  if (!time || !REMINDER_TIME_PATTERN.test(time)) return DEFAULT_REMINDER_MINUTES;
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function previousDate(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - DAY_MINUTES * 60_000).toISOString().slice(0, 10);
}

/**
 * The local date a daily reminder is due for right now, or null. A late-evening
 * reminder picked up just after midnight still belongs to the previous day, so
 * storing the returned date as `lastReminderDate` gives at most one per day.
 */
export function dueReminderDate(i: {
  local: LocalNow;
  reminderTime: string | null;
  lastReminderDate: string | null;
}): string | null {
  const at = reminderMinutes(i.reminderTime);
  const candidates = [
    { date: i.local.date, late: i.local.minutes - at },
    { date: previousDate(i.local.date), late: i.local.minutes + DAY_MINUTES - at },
  ];
  const due = candidates.find((c) => c.late >= 0 && c.late < REMINDER_CATCH_UP_MINUTES);
  if (!due) return null;
  return i.lastReminderDate === null || i.lastReminderDate < due.date ? due.date : null;
}
