/** Adding, editing and removing one rate keeps the client's list consistent. */
import { applyRateChange, MAX_CLIENT_RATES, type RateChangeResult } from "../../lib/rate-changes";
import type { ClientRateInput } from "../../lib/schemas/rates";
import { eq, run } from "./_state-harness";

const rate = (id: string, over: Partial<ClientRateInput> = {}): ClientRateInput => ({
  id, kind: "hourly", name: id, rate: 100, isDefault: false, unit: null, projectId: null, ...over,
});
const list = [rate("dev", { isDefault: true }), rate("advice"), rate("letter", { kind: "item", unit: "מסמך" })];
const fields = (r: ClientRateInput) => ({ name: r.name, rate: r.rate, isDefault: r.isDefault, unit: r.unit, projectId: r.projectId });

const rates = (result: RateChangeResult): ClientRateInput[] => {
  if (!result.ok) throw new Error(`unexpected failure: ${result.reason}`);
  return result.rates;
};
const reason = (result: RateChangeResult): string => (result.ok ? "ok" : result.reason);
const defaults = (result: RateChangeResult): string => rates(result).filter((r) => r.isDefault).map((r) => r.name).join(",");

void run("rate changes", [
  ["an item is added without touching the rest", () => {
    const next = rates(applyRateChange(list, { type: "add", rate: { kind: "item", name: " פגישה ", rate: 450, isDefault: false, unit: "פגישה" } }));
    eq(next.length, 4, "count");
    eq(next[3].name, "פגישה", "trimmed name");
    eq(next[0].id, "dev", "existing ids kept");
  }],
  ["editing keeps the row's id and kind", () => {
    const next = rates(applyRateChange(list, { type: "update", id: "letter", fields: { ...fields(list[2]), rate: 250 } }));
    eq(next[2].id, "letter", "id");
    eq(next[2].kind, "item", "kind");
    eq(next[2].rate, 250, "rate");
  }],
  ["choosing a new default clears the old one", () => {
    eq(defaults(applyRateChange(list, { type: "update", id: "advice", fields: { ...fields(list[1]), isDefault: true } })), "advice", "default");
  }],
  ["removing the default promotes the next hourly rate", () => {
    eq(defaults(applyRateChange(list, { type: "remove", id: "dev" })), "advice", "default");
  }],
  ["a rate limited to one project cannot be the default", () => {
    eq(defaults(applyRateChange(list, { type: "update", id: "dev", fields: { ...fields(list[0]), projectId: "p1" } })), "advice", "default");
  }],
  ["a second row with the same name and scope is refused, another scope is fine", () => {
    const add = (projectId: string | null) =>
      reason(applyRateChange(list, { type: "add", rate: { kind: "item", name: "LETTER", rate: 1, isDefault: false, projectId } }));
    eq(add(null), "duplicate", "same scope");
    eq(add("p1"), "ok", "project scope");
  }],
  ["saving a row unchanged is not a duplicate of itself", () => {
    eq(reason(applyRateChange(list, { type: "update", id: "dev", fields: fields(list[0]) })), "ok", "result");
  }],
  ["twins from an older list can still be repriced", () => {
    const twins = [rate("a", { name: "x" }), rate("b", { name: "x" })];
    eq(reason(applyRateChange(twins, { type: "update", id: "b", fields: { ...fields(twins[1]), rate: 5 } })), "ok", "result");
  }],
  ["unknown rows and full lists are refused", () => {
    eq(reason(applyRateChange(list, { type: "remove", id: "x" })), "notFound", "remove");
    eq(reason(applyRateChange(list, { type: "update", id: "x", fields: fields(list[0]) })), "notFound", "update");
    const full = Array.from({ length: MAX_CLIENT_RATES }, (_, i) => rate(`r${i}`));
    eq(reason(applyRateChange(full, { type: "add", rate: rate("one more") })), "full", "add");
  }],
]);
