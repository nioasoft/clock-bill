/**
 * One add / edit / remove on a client's rates list, as a pure step. The caller
 * loads the current list and stores the result, so every way of editing a rate
 * ends in the same rules: one default hourly rate, no two rows alike.
 */
import { cleanClientRates, type ClientRateInput } from "./schemas/rates";

export const MAX_CLIENT_RATES = 100;

export type RateFields = Pick<ClientRateInput, "name" | "rate" | "isDefault" | "unit" | "projectId">;

export type RateChange =
  | { type: "add"; rate: ClientRateInput }
  | { type: "update"; id: string; fields: RateFields }
  | { type: "remove"; id: string };

export type RateChangeResult =
  | { ok: true; rates: ClientRateInput[] }
  | { ok: false; reason: "notFound" | "duplicate" | "full" };

const sameSlot = (a: ClientRateInput, b: ClientRateInput): boolean =>
  a.kind === b.kind &&
  a.name.trim().toLowerCase() === b.name.trim().toLowerCase() &&
  (a.projectId || null) === (b.projectId || null);

export function applyRateChange(current: ClientRateInput[], change: RateChange): RateChangeResult {
  if (change.type === "remove") {
    if (!current.some((r) => r.id === change.id)) return { ok: false, reason: "notFound" };
    return { ok: true, rates: cleanClientRates(current.filter((r) => r.id !== change.id)) };
  }

  const existing = change.type === "update" ? current.find((r) => r.id === change.id) : undefined;
  if (change.type === "update" && !existing) return { ok: false, reason: "notFound" };
  if (change.type === "add" && current.length >= MAX_CLIENT_RATES) return { ok: false, reason: "full" };

  const next: ClientRateInput = change.type === "add" ? change.rate : { ...existing!, ...change.fields };
  const others = current.filter((r) => r !== existing);
  // Only a row moving onto another's name and scope clashes: older lists may hold
  // twins already, and their prices must stay editable.
  const moved = !existing || !sameSlot(existing, next);
  if (moved && others.some((r) => sameSlot(r, next))) return { ok: false, reason: "duplicate" };

  // A newly chosen default takes the flag from the rate that had it.
  const takesDefault = next.kind === "hourly" && next.isDefault && !next.projectId;
  const rest = (r: ClientRateInput): ClientRateInput => (takesDefault ? { ...r, isDefault: false } : r);
  const rates = existing
    ? current.map((r) => (r === existing ? next : rest(r)))
    : [...current.map(rest), next];
  return { ok: true, rates: cleanClientRates(rates) };
}
