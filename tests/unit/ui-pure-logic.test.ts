/** Pure helpers behind the timer, entries, settings and shortcut fixes. */
import assert from "node:assert/strict";
import { matchesShortcut, isShortcutBlockedTarget } from "../../hooks/shortcut-match";
import { QueryClient } from "@tanstack/react-query";
import { cacheSavedProfile, profileQueryKey, type Profile } from "../../hooks/use-profile";
import { isPublicPath } from "../../hooks/public-routes";
import { dateInputValue, formatCalendarDate } from "../../lib/date-input";
import { CURRENCY_CODES, currencySelectOptions } from "../../lib/currencies-list";
import { keepOrDefaultRateId } from "../../lib/recent-work-context";
import {
  ADHOC,
  SNAPSHOT_RATE,
  catalogRateId,
  mergeEntryPages,
  resolveRateSelection,
} from "../../app/[locale]/entries/entry-form-helpers";
import { notificationPayload } from "../../components/settings/notification-payload";
import { applyProfileDefaults, seedRates } from "../../app/[locale]/clients/new-client-seed";
import type { ClientRate } from "../../lib/schemas/rates";

const tests: Array<[string, () => void]> = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);

const key = (over: Partial<Parameters<typeof matchesShortcut>[0]>) => ({
  key: "t", code: "KeyT", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, repeat: false, ...over,
});
const rate = (id: string, over: Partial<ClientRate> = {}): ClientRate => ({
  id, kind: "hourly", name: id, rate: 100, isDefault: false, unit: null, projectId: null, ...over,
});

test("letter shortcuts fire on a Hebrew layout", () => {
  assert.equal(matchesShortcut(key({ key: "א" }), { key: "t" }), true);
  assert.equal(matchesShortcut(key({ key: "מ", code: "KeyN" }), { key: "n" }), true);
  assert.equal(matchesShortcut(key({ key: "מ", code: "KeyN" }), { key: "t" }), false);
});
test("a remapped Latin layout follows the typed letter, not the position", () => {
  assert.equal(matchesShortcut(key({ key: "y", code: "KeyT" }), { key: "t" }), false);
  assert.equal(matchesShortcut(key({ key: "t", code: "KeyK" }), { key: "t" }), true);
});
test("modifiers and key repeat never trigger a plain shortcut", () => {
  for (const over of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }, { shiftKey: true }, { repeat: true }]) {
    assert.equal(matchesShortcut(key(over), { key: "t" }), false);
  }
  assert.equal(matchesShortcut(key({ key: "k", code: "KeyK", metaKey: true }), { key: "k", ctrlKey: true }), true);
});
test("typing targets and open overlays block plain shortcuts", () => {
  const el = (tagName: string, inside = false) => ({
    tagName, isContentEditable: false, closest: () => (inside ? {} : null),
  });
  assert.equal(isShortcutBlockedTarget(el("INPUT")), true);
  assert.equal(isShortcutBlockedTarget(el("BUTTON", true)), true);
  assert.equal(isShortcutBlockedTarget(el("BODY")), false);
  assert.equal(isShortcutBlockedTarget(null), false);
});

test("public routes are recognised under a locale prefix", () => {
  assert.equal(isPublicPath("/en/login"), true);
  assert.equal(isPublicPath("/en"), true);
  assert.equal(isPublicPath("/"), true);
  assert.equal(isPublicPath("/en/dashboard"), false);
  assert.equal(isPublicPath("/entries"), false);
});

test("API dates become date-input values in the app timezone", () => {
  assert.equal(dateInputValue("2026-12-01"), "2026-12-01");
  assert.equal(dateInputValue("2026-12-01T00:00:00.000Z"), "2026-12-01");
  // A server running in Israel serialises local midnight as the previous UTC day.
  assert.equal(dateInputValue("2026-11-30T22:00:00.000Z"), "2026-12-01");
  assert.equal(dateInputValue(null), "");
  assert.equal(dateInputValue("nope"), "");
  assert.equal(formatCalendarDate("2026-12-01T00:00:00.000Z", "YYYY-MM-DD", "he"), "2026-12-01");
  assert.equal(formatCalendarDate(null, "YYYY-MM-DD", "he"), "");
});

test("one currency list, including the euro", () => {
  assert.deepEqual([...CURRENCY_CODES], ["ILS", "USD", "EUR", "USDT", "BTC", "ETH"]);
  assert.deepEqual(currencySelectOptions()[2], { value: "EUR", label: "€ EUR" });
});

test("a remembered rate survives the rates loading", () => {
  const rates = [rate("a", { isDefault: true }), rate("b")];
  assert.equal(keepOrDefaultRateId(rates, "b"), "b");
  assert.equal(keepOrDefaultRateId(rates, "gone"), "a");
  assert.equal(keepOrDefaultRateId([], "b"), "");
});

const form = { billingKind: "hourly" as "hourly" | "item", rateId: "", adhocName: "", adhocUnit: "", adhocPrice: "" };
test("a template without a live rate keeps its own saved rate", () => {
  const snapshot = { billingKind: "hourly" as const, rate: 250, rateLabel: "Old", unit: null };
  const rates = [rate("a", { isDefault: true })];
  assert.equal(resolveRateSelection({ ...form, rateId: "deleted" }, rates, snapshot, "template").rateId, SNAPSHOT_RATE);
  assert.equal(resolveRateSelection({ ...form, rateId: "a" }, rates, snapshot, "template").rateId, "a");
  assert.equal(resolveRateSelection(form, rates, null, "new").rateId, "a");
  assert.equal(resolveRateSelection(form, rates, { ...snapshot, rate: null }, "template").rateId, "a");
});
test("an item template falls back to an ad-hoc line with its own values", () => {
  const snapshot = { billingKind: "item" as const, rate: 40, rateLabel: "Session", unit: "meeting" };
  const items = [rate("i", { kind: "item", name: "Session" })];
  const next = resolveRateSelection({ ...form, billingKind: "item" }, items, snapshot, "template");
  assert.deepEqual(next, { ...form, billingKind: "item", rateId: ADHOC, adhocName: "Session", adhocUnit: "meeting", adhocPrice: "40" });
  // Editing still re-attaches to the catalog item of the same name.
  assert.equal(resolveRateSelection({ ...form, billingKind: "item" }, items, snapshot, "edit").rateId, "i");
});
test("editing without a catalog match keeps the entry's rate", () => {
  const snapshot = { billingKind: "hourly" as const, rate: 90, rateLabel: null, unit: null };
  assert.equal(resolveRateSelection(form, [rate("a")], snapshot, "edit").rateId, SNAPSHOT_RATE);
  assert.equal(resolveRateSelection(form, [rate("a")], { ...snapshot, rate: null }, "edit").rateId, "");
});
test("only catalog ids leave the form", () => {
  assert.equal(catalogRateId([rate("a")], ADHOC), null);
  assert.equal(catalogRateId([rate("a")], SNAPSHOT_RATE), null);
  assert.equal(catalogRateId([rate("a")], "a"), "a");
});
test("saving the profile keeps cached fields the response omits", () => {
  const client = new QueryClient();
  cacheSavedProfile(client, { businessName: "A" });
  assert.equal(client.getQueryData(profileQueryKey), undefined);
  client.setQueryData(profileQueryKey, { businessName: "A", vatRegistered: true, vatRate: 18 });
  cacheSavedProfile(client, { businessName: "B" }, { vatRate: 17 });
  assert.deepEqual(client.getQueryData<Partial<Profile>>(profileQueryKey), {
    businessName: "B", vatRegistered: true, vatRate: 17,
  });
  client.clear();
});
test("load-more never duplicates a row", () => {
  assert.deepEqual(mergeEntryPages([{ id: "1" }, { id: "2" }], [{ id: "2" }, { id: "3" }]).map((e) => e.id), ["1", "2", "3"]);
});

test("a new client starts from the profile's rate and currency", () => {
  const profile = { defaultRate: 320, defaultCurrency: "EUR" };
  const next = applyProfileDefaults({ currency: "ILS", rates: seedRates("Work") }, profile);
  assert.equal(next.currency, "EUR");
  assert.equal(next.rates[0].rate, 320);
  const typed = applyProfileDefaults({ currency: "USD", rates: [{ ...seedRates("Work")[0], rate: 50 }] }, profile);
  assert.equal(typed.currency, "USD");
  assert.equal(typed.rates[0].rate, 50);
});

test("notification settings never send an empty time or a NaN threshold", () => {
  const base = { longTimerEnabled: true, dailyReminderEnabled: true };
  assert.deepEqual(notificationPayload({ ...base, longTimerThreshold: "", dailyReminderTime: "" }), base);
  assert.deepEqual(notificationPayload({ ...base, longTimerThreshold: "90", dailyReminderTime: "08:30" }), {
    ...base, longTimerThreshold: 90, dailyReminderTime: "08:30",
  });
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log(`  ✅ ${name}`); }
  catch (error) { failed += 1; console.error(`  ❌ ${name}`, error); }
}
process.exit(failed > 0 ? 1 : 0);
