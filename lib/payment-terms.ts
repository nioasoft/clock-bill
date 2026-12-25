import { addDays } from "./dates";

/**
 * Payment terms and the due date they produce. "EOM + N" is the Israeli
 * "שוטף+N": N days counted from the end of the issue month.
 */
export const PAYMENT_TERMS = [
  "immediate", "net_7", "net_14", "net_30", "eom", "eom_15", "eom_30", "eom_45", "eom_60", "eom_90",
] as const;
export type PaymentTerms = (typeof PAYMENT_TERMS)[number];

export function isPaymentTerms(value: unknown): value is PaymentTerms {
  return (PAYMENT_TERMS as readonly unknown[]).includes(value);
}

/** Whole days from `from` to `to` (YYYY-MM-DD); negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Due date (YYYY-MM-DD) for a document issued on `issueDate`; null = no terms set. */
export function resolveDueDate(
  issueDate: string,
  clientTerms: string | null | undefined,
  businessTerms: string | null | undefined
): string | null {
  const terms = isPaymentTerms(clientTerms) ? clientTerms : isPaymentTerms(businessTerms) ? businessTerms : null;
  if (!terms) return null;
  const [kind, days] = terms.split("_");
  const offset = Number(days ?? 0);
  if (kind !== "eom") return addDays(issueDate, offset);
  const [y, m] = issueDate.split("-").map(Number);
  return addDays(new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10), offset);
}

/** Days past due for a document that still has money owed on it; 0 = not overdue. */
export function daysOverdue(doc: { status: string; dueDate: string | null }, today: string): number {
  if (!doc.dueDate || (doc.status !== "pending" && doc.status !== "partial")) return 0;
  return Math.max(0, daysBetween(doc.dueDate, today));
}
