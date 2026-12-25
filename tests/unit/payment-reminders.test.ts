import { buildLineFromEntry, lineQtyRate, type BillableEntry } from "../../lib/charge-documents";
import { paymentReminderEmail } from "../../lib/emails/payment-reminder";
import { dueReminderStage, isReminderHour } from "../../lib/payment-reminders";
import { daysOverdue, resolveDueDate } from "../../lib/payment-terms";
import { openFeeLines, type RecurringFee } from "../../lib/recurring-fees";
import { settledMonth } from "../../lib/settlements";
import { addDays } from "../../lib/dates";
import { eq, ok, run } from "./_state-harness";

const DUE = "2026-12-10";
const stage = (today: string, lastStage: number | null = null) => dueReminderStage({ dueDate: DUE, today, lastStage });
const entry = (retainerMinutes: number | null): BillableEntry => ({
  id: "e", description: "work", notes: "note", billingKind: "hourly", duration: 180, quantity: null, rate: 200,
  rateLabel: null, itemRef: null, unit: null, retainerMinutes,
} as BillableEntry);
const fee = (patch: Partial<RecurringFee>): RecurringFee => ({
  type: "fixed_monthly", projectId: "p", projectName: "P", clientId: "c", clientName: "C", currency: "ILS",
  fixedMonthlyFee: 100, fixedMonthlyStartDate: null, fixedMonthlyEndDate: null, clientActive: true, createdAt: "2026-10-20", ...patch,
});
const months = (f: RecurringFee, billed: string[] = []) =>
  openFeeLines([f], new Set(billed), "2026-12").map((l) => l.month).join();

run("due dates, reminders and retainer lines", [
  ["due date per payment terms", () => {
    eq(resolveDueDate("2026-12-25", null, "eom_30"), "2027-01-30", "EOM+30 across the year");
    eq(resolveDueDate("2028-02-10", null, "eom"), "2028-02-29", "leap February");
    eq(resolveDueDate("2026-12-31", null, "net_14"), "2027-01-14", "net 14");
    eq(resolveDueDate("2026-12-25", "immediate", "eom_30"), "2026-12-25", "client overrides business");
    eq(resolveDueDate("2026-12-25", null, null), null, "no terms");
    eq(resolveDueDate("2026-12-25", "שוטף+30", null), null, "legacy free text is ignored");
  }],
  ["overdue only while money is owed", () => {
    eq(daysOverdue({ status: "pending", dueDate: DUE }, "2026-12-10"), 0, "on the day");
    eq(daysOverdue({ status: "partial", dueDate: DUE }, "2026-12-12"), 2, "partial");
    eq(daysOverdue({ status: "paid", dueDate: DUE }, "2026-12-12"), 0, "paid");
    eq(daysOverdue({ status: "pending", dueDate: null }, "2026-12-12"), 0, "no date");
  }],
  ["each reminder stage goes out once, on its day", () => {
    const sent: string[] = [];
    let last: number | null = null;
    for (let day = "2026-12-01"; day <= "2027-01-31"; day = addDays(day, 1)) {
      const s = stage(day, last);
      if (s !== null) { sent.push(`${day}:${s}`); last = s; }
    }
    eq(sent.join(), "2026-12-07:-3,2026-12-11:1,2026-12-17:7,2026-12-24:14", "schedule");
  }],
  ["a missed run catches up briefly; old documents get no burst", () => {
    eq(stage("2026-12-13"), 1, "two days late");
    eq(stage("2026-12-14"), null, "too late");
    eq(stage("2027-03-01"), null, "ancient document");
    eq(stage("2026-12-11", 1), null, "already sent");
  }],
  ["mornings only, never on Saturday", () => {
    eq(isReminderHour({ date: "2026-12-25", minutes: 540 }), true, "Friday 09:00");
    eq(isReminderHour({ date: "2026-12-25", minutes: 539 }), false, "early");
    eq(isReminderHour({ date: "2026-12-26", minutes: 600 }), false, "Saturday");
    eq(isReminderHour({ date: "2026-12-27", minutes: 1080 }), false, "evening");
  }],
  ["the reminder email escapes names and matches the state", () => {
    const base = { businessName: "<b>Biz</b>", clientName: "דנה", docNumber: 7, amountLabel: "₪100.00", dueDate: DUE, url: "https://x/doc/t" };
    const before = paymentReminderEmail("he", { ...base, overdue: false });
    const late = paymentReminderEmail("he", { ...base, overdue: true });
    ok(!before.html.includes("<b>Biz") && before.html.includes("&lt;b&gt;Biz"), "escaped");
    ok(before.html.includes("הסכום לתשלום") && late.html.includes("נותרו לתשלום"), "wording");
    ok(before.html.includes("10 בדצמבר 2026"), "date");
    ok(paymentReminderEmail("en", { ...base, dueDate: null, overdue: false }).html.includes("left to pay"), "no due date");
  }],
  ["document lines say what the retainer covers", () => {
    const full = buildLineFromEntry(entry(0));
    eq(full.amount, 0, "covered"); eq(full.quantity, 3, "hours kept"); eq(lineQtyRate({ billing_kind: "hourly", quantity: full.quantity, unit: null, rate: full.rate, amount: 0 }), null, "no misleading rate");
    eq(full.notes, "note · 3:00 שעות, כלולות בריטיינר", "note");
    const part = buildLineFromEntry(entry(60), "en");
    eq(part.amount, 200, "one hour charged"); eq(part.quantity, 1, "charged hours");
    eq(part.notes, "note · 2:00 of 3:00 hours included in the retainer", "note en");
    eq(buildLineFromEntry(entry(180)).notes, "note", "all beyond the retainer");
    eq(buildLineFromEntry(entry(null)).amount, 600, "no retainer");
  }],
  ["open monthly fees", () => {
    eq(months(fee({})), "2026-10,2026-11,2026-12", "from creation");
    eq(months(fee({ fixedMonthlyEndDate: "2026-11-05" })), "2026-10,2026-11", "stops after the closing month");
    eq(months(fee({}), ["p|2026-11"]), "2026-10,2026-12", "billed month is gone");
    eq(months(fee({ fixedMonthlyStartDate: "2020-01-01" })).split(",").length, 12, "a year back at most");
    eq(months(fee({ clientActive: false })), "", "inactive client");
  }],
  ["which month a settlement day closes", () => {
    eq(settledMonth(1, "2026-01-03"), "2025-12", "1st → last month");
    eq(settledMonth(31, "2026-01-31"), "2026-01", "month end → this month");
  }],
]);
