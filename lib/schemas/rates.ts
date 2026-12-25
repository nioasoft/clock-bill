import { z } from "zod";
import { MAX_MONEY } from "./entries";

export type RateKind = "hourly" | "item";
export type BillingKind = "hourly" | "item";

export interface ClientRateInput {
  /** Existing row id. Sent back on save so the row is updated in place, keeping
   *  the tasks / work templates that reference it attached. */
  id?: string;
  kind: RateKind;
  name: string;
  rate: number;
  isDefault: boolean;
  /** Per-unit noun for an item rate ("פגישה"/"מילה"). Hourly rows leave it unset. */
  unit?: string | null;
  /** Optional project scoping: null/undefined => applies to all the client's projects. */
  projectId?: string | null;
}
export interface ClientRate extends ClientRateInput {
  id: string;
}

/** One rate/item row as accepted from the client on a client save. */
export const clientRateSchema: z.ZodType<ClientRateInput> = z.object({
  id: z.string().trim().min(1).max(100).optional(),
  kind: z.enum(["hourly", "item"]),
  name: z.string().trim().min(1, "יש להזין שם לתעריף").max(100, "שם התעריף ארוך מדי"),
  rate: z.number().min(0, "התעריף לא יכול להיות שלילי").max(MAX_MONEY, "התעריף גבוה מדי"),
  isDefault: z.boolean(),
  unit: z.string().trim().max(30, "שם היחידה ארוך מדי").nullish(),
  projectId: z.string().trim().max(100).nullish(),
});

/** The full list sent on a client save (may be empty for a brand-new client). */
export const clientRatesSchema = z.array(clientRateSchema).max(100, "יותר מדי תעריפים");

/**
 * One item appended to a client from a time entry's "save to client" action
 * (POST /api/clients/[id]/rates). kind is forced to 'item' server-side.
 */
export const addClientItemSchema = z.object({
  name: z.string({ message: "נא להזין שם פריט" }).trim().min(1, "נא להזין שם פריט").max(100, "שם הפריט ארוך מדי"),
  rate: z.number({ message: "נא להזין מחיר ליחידה" }).min(0, "המחיר לא יכול להיות שלילי").max(MAX_MONEY, "המחיר גבוה מדי"),
  unit: z.string().trim().max(30, "שם היחידה ארוך מדי").nullish(),
});

/** One rate edited on its own (PATCH /api/rates/[id]). The kind never changes. */
export const rateFieldsSchema = z.object({
  name: z.string({ message: "נא להזין שם" }).trim().min(1, "נא להזין שם").max(100, "השם ארוך מדי"),
  rate: z.number({ message: "נא להזין מחיר" }).min(0, "המחיר לא יכול להיות שלילי").max(MAX_MONEY, "המחיר גבוה מדי"),
  isDefault: z.boolean(),
  unit: z.string().trim().max(30, "שם היחידה ארוך מדי").nullish(),
  projectId: z.string().trim().max(100).nullish(),
});

/** One rate added to a client (POST /api/rates). */
export const newRateSchema = rateFieldsSchema.extend({
  clientId: z.string({ message: "נא לבחור לקוח" }).trim().min(1, "נא לבחור לקוח").max(100),
  kind: z.enum(["hourly", "item"]),
});

/** A rate with whose it is, as listed by GET /api/rates. */
export interface CatalogRate extends ClientRate {
  clientId: string;
  clientName: string;
  clientActive: boolean;
  currency: string;
  projectName: string | null;
}

/**
 * Pick the hourly rate to preselect from an (already project-filtered) list:
 * a project-scoped hourly wins (the user defined it specifically for this
 * project), else the client's default, else the first hourly, else null
 * (client has no hourly rates -> fall back to default_rate).
 */
export function pickDefaultHourlyRate(rates: ClientRate[]): ClientRate | null {
  const hourly = rates.filter((r) => r.kind === "hourly");
  return (
    hourly.find((r) => r.projectId) ??
    hourly.find((r) => r.isDefault) ??
    hourly[0] ??
    null
  );
}

/**
 * Normalize a rates array before saving: drop rows with an empty name, trim
 * names, allow only general (non-project-scoped) hourly rows to be default,
 * and guarantee exactly one default hourly (promote the first general hourly
 * if none is flagged). Returns a new array — the input is never mutated.
 */
export function cleanClientRates(rates: ClientRateInput[]): ClientRateInput[] {
  const base = rates
    .filter((r) => r.name.trim() !== "")
    .map((r) => ({
      ...(r.id ? { id: r.id } : {}),
      kind: r.kind,
      name: r.name.trim(),
      rate: r.rate,
      // The client-level default is only meaningful on a rate every project sees.
      isDefault: r.kind === "hourly" && r.isDefault && !r.projectId,
      unit: r.kind === "item" ? r.unit?.trim() || null : null,
      projectId: r.projectId || null,
    }));
  const hasDefault = base.some((r) => r.kind === "hourly" && r.isDefault);
  let promoted = false;
  return base.map((r) => {
    if (!hasDefault && !promoted && r.kind === "hourly" && !r.projectId) {
      promoted = true;
      return { ...r, isDefault: true };
    }
    return r;
  });
}
