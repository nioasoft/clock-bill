/**
 * Pure logic for internal settlement / charge documents. No DB or IO here so
 * it stays unit-testable. API routes call these to build line snapshots,
 * compute totals, and gate status transitions.
 */
import {
  sumMoney,
  addMoney,
  roundMoney,
} from "./money";
import { priceEntry } from "./entry-pricing";
import type { RoundingMode } from "./rounding";
import { computeVatBreakdown } from "./vat";

export type ChargeStatus = "pending" | "partial" | "paid" | "canceled";
export type SourceType = "time_entry" | "fixed_monthly" | "retainer";
// 'fixed' is used by computed fixed_monthly/retainer lines built in the create route, not by buildLineFromEntry.
export type BillingKind = "hourly" | "item" | "fixed";

/** A client's unbilled entry as returned by the billable query. */
export interface BillableEntry {
  id: string;
  /** Entry date (YYYY-MM-DD), snapshotted onto the line. Optional for legacy tests. */
  date?: string | null;
  description: string;
  notes: string | null;
  billingKind: "hourly" | "item" | null; // null => legacy hourly
  duration: number; // minutes (hourly)
  quantity: number | null; // units (item)
  rate: number | null;
  rateLabel: string | null;
  itemRef: number | null;
  /** Item unit-noun snapshot ("פגישה"). Optional so legacy callers/tests compile. */
  unit?: string | null;
  // Effective hourly rounding mode (project override ?? client default).
  // Optional so legacy callers/tests default to 'none'. Item lines ignore it.
  billingRounding?: RoundingMode | null;
  /** Project name snapshot (for the by-project summary). Optional for tests. */
  projectName?: string | null;
  /** Per-entry discount (%), netted into the line amount. Optional for tests. */
  discountPercent?: number | null;
  /** Minutes charged beyond the client's retainer; null = not on one. */
  retainerMinutes?: number | null;
  /** Billing duration; what the retainer used is this minus retainerMinutes. */
  roundedMinutes?: number | null;
}

/** A snapshot line ready to INSERT into charge_document_lines (sans id/document_id). */
export interface ChargeLineDraft {
  sourceType: SourceType;
  timeEntryId: string | null;
  periodMonth: string | null;
  /** Source entry date snapshot (YYYY-MM-DD); null for fixed/retainer lines. */
  date: string | null;
  label: string;
  description: string | null;
  notes: string | null;
  itemRef: number | null;
  billingKind: BillingKind;
  quantity: number | null;
  unit: string | null;
  rate: number | null;
  amount: number;
  /** Per-entry discount (%) snapshot; `amount` is already net of it. */
  discountPercent: number | null;
  /** Project name snapshot (null for fixed/retainer lines). */
  projectName: string | null;
  /** Project a fixed-monthly line billed; unset on time-entry lines. */
  projectId?: string | null;
}

/** What a charge document allows from its current state. */
export interface ChargeDocActions {
  edit: boolean;
  cancel: boolean;
  approve: boolean;
  unapprove: boolean;
  addPayment: boolean;
  editPayment: boolean;
  send: boolean;
  delete: boolean;
}

/**
 * The charge-document state machine in one place. Status moves pending ↔
 * partial ↔ paid only via the payment journal (recomputeChargeStatus);
 * `canceled` is the one manual, terminal status. Approval is an orthogonal
 * lock that freezes the content (not the payments). Routes lock the row
 * (FOR UPDATE) and consult this instead of re-deriving the rules.
 */
export function chargeDocActions(d: {
  status: ChargeStatus;
  approved: boolean;
  paidSum: number;
}): ChargeDocActions {
  const open = d.status === "pending" || d.status === "partial";
  return {
    edit: open && !d.approved,
    cancel: d.status === "pending" && !d.approved && d.paidSum === 0,
    approve: open && !d.approved,
    unapprove: open && d.approved,
    addPayment: open,
    editPayment: d.status !== "canceled",
    send: d.status !== "canceled",
    delete: d.status === "canceled",
  };
}

/** Sum of line amounts, money-safe (null amounts count as 0). */
export function computeDocumentTotal(lines: Array<{ amount: number | null }>): number {
  return sumMoney(lines.map((l) => l.amount ?? 0));
}

/** Minimal line shape the qty/rate display needs (shared by both renderers). */
export interface QtyRateLine {
  billing_kind: string;
  quantity: number | null;
  unit: string | null;
  rate: number | null;
  amount: number;
}

/** Resolved qty×rate display for a line. `qty` is hours for hourly, units for item. */
export interface QtyRateDisplay {
  isHourly: boolean;
  qty: number;
  unit: string | null;
  rate: number;
}

/**
 * Compute the "quantity × rate" display for a charge-document line, or null when
 * it doesn't apply (fixed/retainer lines, or missing rate). Hourly lines show
 * billed hours — taken from the stored `quantity`, or derived from `amount/rate`
 * for legacy docs issued before hours were snapshotted.
 */
export function lineQtyRate(line: QtyRateLine): QtyRateDisplay | null {
  if (!line.rate) return null;
  if (line.billing_kind === "item") {
    if (line.quantity == null) return null;
    // A unit is a noun ("פגישה"/"מסמך"); a purely-numeric unit is bad data
    // (e.g. "1" typed into the unit field) → drop it so we don't print "1 1 ×".
    const unit = line.unit && /[^\d.\s]/.test(line.unit) ? line.unit : null;
    return { isHourly: false, qty: line.quantity, unit, rate: line.rate };
  }
  if (line.billing_kind === "hourly") {
    const hours = line.quantity ?? line.amount / line.rate;
    if (hours == null || !Number.isFinite(hours)) return null;
    return { isHourly: true, qty: hours, unit: null, rate: line.rate };
  }
  return null;
}

// ─── Document summary (optional grouped block at the top) ───────────────────

/** How the summary block groups lines. */
export type SummaryMode = "project" | "type";

/** Minimal line shape the summary needs (superset of QtyRateLine). */
export interface SummaryLine {
  billing_kind: string;
  label: string;
  project_name: string | null;
  quantity: number | null;
  unit: string | null;
  rate: number | null;
  amount: number;
}

/** One summary group: total hours (hourly lines) + total amount. `key` null = "no project". */
export interface SummaryGroup {
  key: string | null;
  hours: number;
  amount: number;
}

/**
 * Group lines for the optional summary block. `mode === "type"` groups by the
 * line label (work type); `mode === "project"` by the snapshotted project name
 * (null → its own "no project" bucket). Hours come from hourly lines only; item
 * and fixed lines contribute amount only. Groups keep first-appearance order.
 */
export function summarizeLines(lines: SummaryLine[], mode: SummaryMode): SummaryGroup[] {
  const groups = new Map<string, SummaryGroup>();
  for (const line of lines) {
    const rawKey = mode === "type" ? line.label : line.project_name;
    const key = rawKey ?? null;
    const mapKey = key ?? "\u0000__none__";
    const qr = lineQtyRate(line);
    const hours = qr?.isHourly ? qr.qty : 0;
    const existing = groups.get(mapKey);
    if (existing) {
      existing.hours = addMoney(existing.hours, hours);
      existing.amount = addMoney(existing.amount, line.amount);
    } else {
      groups.set(mapKey, { key, hours, amount: line.amount });
    }
  }
  return [...groups.values()];
}

const hoursLabel = (minutes: number): string =>
  `${Math.floor(minutes / 60)}:${String(Math.round(minutes % 60)).padStart(2, "0")}`;

/** Tells the client which of a line's hours the retainer covers. */
function retainerNote(billedMinutes: number, chargedMinutes: number, locale: "he" | "en"): string {
  const covered = hoursLabel(billedMinutes - chargedMinutes);
  const total = hoursLabel(billedMinutes);
  if (chargedMinutes === 0) {
    return locale === "en" ? `${total} hours, included in the retainer` : `${total} שעות, כלולות בריטיינר`;
  }
  return locale === "en"
    ? `${covered} of ${total} hours included in the retainer`
    : `${covered} מתוך ${total} שעות כלולות בריטיינר`;
}

/** Build a snapshot line from an unbilled time entry. */
export function buildLineFromEntry(entry: BillableEntry, locale: "he" | "en" = "he"): ChargeLineDraft {
  const isItem = entry.billingKind === "item";
  // Hourly lines bill on rounded minutes; items bill by quantity (never rounded).
  // The line's amount is NET of the per-entry discount; downstream totals/VAT
  // key off `amount`, so the discount % is snapshotted for display only.
  const discountPercent = entry.discountPercent || null;
  const { billedMinutes, chargedMinutes, amount } = priceEntry(entry);
  const covered = !isItem && chargedMinutes < billedMinutes;
  const fullyCovered = covered && chargedMinutes === 0;
  return {
    sourceType: "time_entry",
    timeEntryId: entry.id,
    periodMonth: null,
    date: entry.date ?? null,
    label: entry.rateLabel ?? entry.description,
    description: entry.description,
    notes: covered
      ? [entry.notes, retainerNote(billedMinutes, chargedMinutes, locale)].filter(Boolean).join(" · ")
      : entry.notes,
    itemRef: isItem ? entry.itemRef : null,
    billingKind: isItem ? "item" : "hourly",
    // Hourly lines store the BILLED hours (rounded minutes ÷ 60) so the document
    // can show "X hours × rate"; item lines store their unit quantity.
    quantity: isItem ? entry.quantity : (fullyCovered ? billedMinutes : chargedMinutes) / 60,
    unit: isItem ? entry.unit ?? null : null,
    rate: fullyCovered ? 0 : entry.rate,
    amount,
    discountPercent,
    projectName: entry.projectName ?? null,
  };
}

// ─── Discounts, gross, and payment reconciliation ───────────────────────────

/** Document-level discount kind. */
export type DiscountType = "percent" | "amount";

/** Payment methods recorded against a charge document (i18n'd in the UI). */
export const PAYMENT_METHODS = [
  "bank_transfer",
  "bit",
  "cash",
  "check",
  "credit",
  "other",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/**
 * Apply a document-level discount to the net subtotal (pre-VAT). `percent`
 * takes `value` as a percentage; `amount` as an absolute figure, clamped so the
 * discounted net never goes below 0. A null type/value is a no-op.
 */
export function applyDiscount(
  netSubtotal: number,
  type: DiscountType | null,
  value: number | null
): { discountAmount: number; discountedNet: number } {
  if (!type || value == null || value <= 0) {
    return { discountAmount: 0, discountedNet: roundMoney(netSubtotal) };
  }
  const raw = type === "percent" ? netSubtotal * (value / 100) : value;
  const discountAmount = roundMoney(Math.min(raw, netSubtotal));
  return { discountAmount, discountedNet: roundMoney(netSubtotal - discountAmount) };
}

/**
 * Full money breakdown for a charge document: net subtotal (sum of lines,
 * pre-discount) → discount → discounted net → VAT (on the discounted net) →
 * gross owed. `gross` is the figure payments reconcile against.
 */
export function documentMoney(input: {
  total: number;
  discountType: DiscountType | null;
  discountValue: number | null;
  vatRate: number | null;
}): {
  netSubtotal: number;
  discountAmount: number;
  discountedNet: number;
  vatAmount: number;
  gross: number;
} {
  const netSubtotal = roundMoney(input.total);
  const { discountAmount, discountedNet } = applyDiscount(
    netSubtotal,
    input.discountType,
    input.discountValue
  );
  const vat = computeVatBreakdown(discountedNet, input.vatRate);
  return {
    netSubtotal,
    discountAmount,
    discountedNet,
    vatAmount: vat.vatAmount,
    gross: vat.total,
  };
}

/** Derive document status from gross owed vs total paid (money-safe). */
export function paymentStatus(
  gross: number,
  paidSum: number
): "pending" | "partial" | "paid" {
  const g = roundMoney(gross);
  const p = roundMoney(paidSum);
  if (p <= 0) return "pending";
  if (p >= g) return "paid";
  return "partial";
}

/** Remaining amount to collect; never negative (overpayment clamps to 0). */
export function outstanding(gross: number, paidSum: number): number {
  return Math.max(0, roundMoney(roundMoney(gross) - roundMoney(paidSum)));
}
