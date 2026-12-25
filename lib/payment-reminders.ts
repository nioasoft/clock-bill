/**
 * When a client is reminded about an unpaid document: 3 days before the due
 * date, then 1, 7 and 14 days after it. Pure; the cron supplies "today".
 */
import { daysBetween } from "./payment-terms";

export const REMINDER_STAGES = [-3, 1, 7, 14] as const;
/** A stage missed by more than this is dropped, never sent late. */
const CATCH_UP_DAYS = 2;

/**
 * The stage to send today, or null. Turning reminders on (or a late due-date
 * edit) can therefore never release a burst of old reminders at once.
 */
export function dueReminderStage(input: {
  dueDate: string;
  today: string;
  lastStage: number | null;
}): number | null {
  const offset = daysBetween(input.dueDate, input.today);
  const stage = [...REMINDER_STAGES].reverse().find((s) => s <= offset);
  if (stage === undefined || offset - stage > CATCH_UP_DAYS) return null;
  return input.lastStage !== null && input.lastStage >= stage ? null : stage;
}

/** Client emails go out on local mornings, never on Shabbat (the next run catches up). */
export function isReminderHour(local: { date: string; minutes: number }): boolean {
  const saturday = new Date(`${local.date}T00:00:00Z`).getUTCDay() === 6;
  return !saturday && local.minutes >= 9 * 60 && local.minutes < 18 * 60;
}
