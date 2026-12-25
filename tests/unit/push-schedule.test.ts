import { dueReminderDate, isValidTimeZone, localNow, reminderMinutes, REMINDER_TIME_PATTERN } from "../../lib/push-schedule";
import { eq, ok, run } from "./_state-harness";

const at = (date: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return { date, minutes: h * 60 + m };
};
const due = (now: string, reminderTime: string | null, last: string | null = null, date = "2026-12-25") =>
  dueReminderDate({ local: at(date, now), reminderTime, lastReminderDate: last });

run("push schedule", [
  ["due at the set time, not before", () => {
    eq(due("09:00", "09:00"), "2026-12-25", "on time");
    eq(due("08:59", "09:00"), null, "early");
  }],
  ["a missed tick is caught up, but not hours later", () => {
    eq(due("09:45", "09:00"), "2026-12-25", "catch-up");
    eq(due("10:00", "09:00"), null, "too late");
  }],
  ["never twice for the same day", () => {
    eq(due("09:15", "09:00", "2026-12-25"), null, "already sent");
    eq(due("09:15", "09:00", "2026-12-24"), "2026-12-25", "sent yesterday");
  }],
  ["23:50 fires after midnight and counts for the previous day", () => {
    eq(due("00:00", "23:50", "2026-12-30", "2027-01-01"), "2026-12-31", "wrap");
    eq(due("00:15", "23:50", "2026-12-31", "2027-01-01"), null, "once");
  }],
  ["malformed stored values fall back instead of throwing", () => {
    for (const bad of [null, "", "9", "25:00", "aa:bb"]) eq(reminderMinutes(bad), 540, String(bad));
    const now = new Date("2026-12-25T22:30:00Z");
    for (const bad of [null, "", "Foo/Bar"]) eq(localNow(bad, now).date, "2026-12-26", String(bad));
  }],
  ["local date and midnight are per timezone", () => {
    const now = new Date("2026-12-25T22:00:00Z");
    eq(localNow("Asia/Jerusalem", now).minutes, 0, "midnight is 0, not 24h");
    eq(localNow("America/New_York", now).date, "2026-12-25", "NY date");
  }],
  ["validators", () => {
    ok(isValidTimeZone("America/New_York") && !isValidTimeZone("Foo/Bar"), "timezone");
    ok(REMINDER_TIME_PATTERN.test("23:59") && !REMINDER_TIME_PATTERN.test("") && !REMINDER_TIME_PATTERN.test("24:00"), "time");
  }],
]);
