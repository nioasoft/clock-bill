import { appToday } from "@/lib/dates";
import { pickDefaultHourlyRate, type ClientRate } from "@/lib/schemas/rates";

/** Sentinel rateId for "+ פריט חד-פעמי…" (an ad-hoc, typed item not in the catalog). */
export const ADHOC = "__adhoc__";

/**
 * Sentinel rateId for a line whose own saved rate has no matching catalog rate:
 * an edited entry (default-cascade or deleted rate) or an applied template. Lets
 * the picker show that rate as the selected option, never silently blank it.
 */
export const SNAPSHOT_RATE = "__entry_snapshot__";

/** The saved price of an edited entry or an applied template. */
export interface RateSnapshot {
  billingKind: "hourly" | "item";
  rate: number | null;
  rateLabel: string | null;
  unit: string | null;
}

export interface RateSelection {
  billingKind: "hourly" | "item";
  rateId: string;
  adhocName: string;
  adhocUnit: string;
  adhocPrice: string;
}

/**
 * Choose the rate/item once the client's rates are known. A still-valid choice
 * always stays. "edit" re-attaches to the catalog rate of the same name and
 * otherwise keeps the entry's own rate; "template" uses the template's own rate;
 * "new" takes the default.
 */
export function resolveRateSelection<T extends RateSelection>(
  form: T,
  rates: ClientRate[],
  snapshot: RateSnapshot | null,
  mode: "new" | "edit" | "template"
): T {
  const pool = rates.filter((r) => r.kind === form.billingKind);
  if (pool.some((r) => r.id === form.rateId)) return form;

  const own = snapshot && snapshot.billingKind === form.billingKind ? snapshot : null;
  const namesake =
    mode === "edit" && snapshot?.rateLabel ? pool.find((r) => r.name === snapshot.rateLabel) : undefined;

  if (form.billingKind === "hourly") {
    if (namesake) return { ...form, rateId: namesake.id };
    if (own?.rate != null) return { ...form, rateId: SNAPSHOT_RATE };
    if (mode === "edit" && own) return { ...form, rateId: "" };
    return { ...form, rateId: pickDefaultHourlyRate(pool)?.id ?? "" };
  }

  if (form.rateId === ADHOC) return form;
  if (own?.rateLabel) {
    if (namesake) return { ...form, rateId: namesake.id };
    return {
      ...form,
      rateId: ADHOC,
      adhocName: own.rateLabel,
      adhocUnit: own.unit ?? "",
      adhocPrice: own.rate != null ? String(own.rate) : "",
    };
  }
  return { ...form, rateId: pool[0]?.id ?? ADHOC };
}

/** A blank new-entry form. */
export function emptyEntryForm() {
  return {
    projectId: "",
    taskId: "",
    date: appToday(),
    duration: "",
    description: "",
    notes: "",
    isBillable: true,
    billingKind: "hourly" as "hourly" | "item",
    rateId: "",
    quantity: "",
    adhocName: "",
    adhocUnit: "",
    adhocPrice: "",
    saveItemToClient: false,
    discountPercent: "",
  };
}

/** The selected rate's real id, or null for the ad-hoc/snapshot sentinels. */
export function catalogRateId(rates: ClientRate[], rateId: string): string | null {
  return rates.some((r) => r.id === rateId) ? rateId : null;
}

/** Append a page, skipping rows already shown (offsets shift as entries are added). */
export function mergeEntryPages<T extends { id: string }>(current: T[], incoming: T[]): T[] {
  const seen = new Set(current.map((entry) => entry.id));
  return [...current, ...incoming.filter((entry) => !seen.has(entry.id))];
}
