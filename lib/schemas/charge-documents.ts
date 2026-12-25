import { z } from "zod";
import { PAYMENT_METHODS } from "@/lib/charge-documents";
import { isoDate } from "@/lib/schemas/dates";

export const PERIOD_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_PAYMENT_AMOUNT = 10_000_000;
export const KNOWN_TEMPLATES = ["modern", "classic", "bold", "elegant", "nature", "ocean"] as const;

/** Hard caps on a single charge document's inputs (DoS / absurd-value guard).
 *  amount is also re-validated server-side against real fees. */
const MAX_LINE_AMOUNT = 10_000_000;
const MAX_TIME_ENTRIES = 5000;
const MAX_COMPUTED_LINES = 500;

/** POST /api/charge-documents/[id]/payments body. */
export const createPaymentSchema = z.object({
  amount: z.number().positive("סכום חייב להיות גדול מ-0").max(MAX_PAYMENT_AMOUNT, "סכום לא תקין"),
  paidAt: isoDate,
  method: z.enum(PAYMENT_METHODS).nullish(),
  note: z.string().max(500).nullish(),
});
export type CreatePaymentBody = z.infer<typeof createPaymentSchema>;

/** PATCH /api/charge-documents/[id]/payments/[paymentId] body. */
export const updatePaymentSchema = z
  .object({
    amount: z.number().positive("סכום חייב להיות גדול מ-0").max(MAX_PAYMENT_AMOUNT, "סכום לא תקין").optional(),
    paidAt: isoDate.optional(),
    method: z.enum(PAYMENT_METHODS).nullish(),
    note: z.string().max(500).nullish(),
  })
  .refine(
    (d) => d.amount !== undefined || d.paidAt !== undefined || d.method !== undefined || d.note !== undefined,
    { message: "נא לספק לפחות שדה אחד לעדכון" }
  );
export type UpdatePaymentBody = z.infer<typeof updatePaymentSchema>;

/** Discount sub-object for the document PATCH (null = clear discount). */
export const discountSchema = z
  .object({
    type: z.enum(["percent", "amount"]),
    value: z.number().min(0, "ערך לא תקין"),
  })
  .refine((d) => d.type !== "percent" || d.value <= 100, { message: "אחוז הנחה לא יכול לעלות על 100" })
  .nullable();

/** A computed (non-time-entry) line the client chose to include. */
export const computedLineSchema = z.object({
  sourceType: z.enum(["fixed_monthly", "retainer"]),
  /** Required for fixed_monthly: project + month is what prevents double billing. */
  projectId: z.string().min(1).max(100).optional(),
  periodMonth: z.string().regex(PERIOD_MONTH, "חודש לא תקין"),
  label: z.string().min(1).max(200),
  amount: z.number().min(0, "סכום לא תקין").max(MAX_LINE_AMOUNT, "סכום לא תקין"),
}).refine((line) => line.sourceType !== "fixed_monthly" || Boolean(line.projectId), {
  message: "חיוב חודשי חייב להיות משויך לפרויקט",
  path: ["projectId"],
});

/** POST /api/charge-documents body. */
export const createChargeDocumentSchema = z
  .object({
    clientId: z.string({ message: "נא לבחור לקוח" }).min(1, "נא לבחור לקוח"),
    /** Omitted = the user's preferred template. */
    pdfTemplate: z.enum(KNOWN_TEMPLATES).optional(),
    notes: z.string().max(2000).nullish(),
    /** Omitted = from the payment terms; null = no due date. */
    dueDate: isoDate.nullable().optional(),
    timeEntryIds: z.array(z.string().min(1)).max(MAX_TIME_ENTRIES).default([]),
    computedLines: z.array(computedLineSchema).max(MAX_COMPUTED_LINES).default([]),
  })
  .refine((d) => d.timeEntryIds.length + d.computedLines.length > 0, {
    message: "נא לבחור לפחות פריט אחד לחיוב",
    path: ["timeEntryIds"],
  });

/** PATCH a single line on a pending document (edit text). */
export const patchChargeLineSchema = z.object({
  lineId: z.string().min(1),
  description: z.string().max(5000).optional(),
  notes: z.string().max(5000).optional(),
});

/** PATCH document-level fields / line operations. */
export const patchChargeDocumentSchema = z
  .object({
    notes: z.string().max(2000).optional(),
    editLine: patchChargeLineSchema.optional(),
    removeLineId: z.string().min(1).optional(),
    // With removeLineId: 'return' (default) frees the entry back to the
    // billable pool; 'write_off' marks it agreed-not-to-bill (written_off_at).
    removeMode: z.enum(["return", "write_off"]).optional(),
    addTimeEntryId: z.string().min(1).optional(),
    // Summary grouping: 'project' | 'type' | null (null = no summary block).
    summaryMode: z.enum(["project", "type"]).nullable().optional(),
    // Whether the document header shows the items' date range.
    showDateRange: z.boolean().optional(),
    discount: discountSchema.optional(),
    /** Collection settings: also editable on an approved document. */
    dueDate: isoDate.nullable().optional(),
    remindersEnabled: z.boolean().optional(),
  })
  .refine(
    (d) =>
      d.notes !== undefined ||
      d.editLine !== undefined ||
      d.removeLineId !== undefined ||
      d.addTimeEntryId !== undefined ||
      d.summaryMode !== undefined ||
      d.showDateRange !== undefined ||
      d.discount !== undefined ||
      d.dueDate !== undefined ||
      d.remindersEnabled !== undefined,
    { message: "נא לספק לפחות שדה אחד לעדכון" }
  );

export type CreateChargeDocumentBody = z.infer<typeof createChargeDocumentSchema>;
export type PatchChargeDocumentBody = z.infer<typeof patchChargeDocumentSchema>;
