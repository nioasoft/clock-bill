import { NextRequest, NextResponse } from "next/server";
import type { PoolClient } from "pg";
import { getUser } from "@/lib/auth";
import { parseBody } from "@/lib/api-validation";
import { KNOWN_TEMPLATES, createChargeDocumentSchema } from "@/lib/schemas/charge-documents";
import { buildLineFromEntry, computeDocumentTotal, documentMoney, outstanding, type BillableEntry, type ChargeLineDraft } from "@/lib/charge-documents";
import { EFFECTIVE_RATE_SQL, PROFILE_JOIN_SQL, RETAINER_MINUTES_SQL, ROUNDED_MINUTES_SQL } from "@/lib/entry-pricing";
import { resolveRounding } from "@/lib/rounding";
import { enforceRateLimit } from "@/lib/rate-limit";
import { createLogger } from "@/lib/logger";
import { resolveDocumentLocale } from "@/lib/document-language";
import { resolveVatRate, type ClientVatMode } from "@/lib/vat";
import { validateComputedLines } from "@/lib/computed-lines-server";
import { claimEntries } from "@/lib/charge-documents-server";
import { appToday } from "@/lib/dates";
import { resolveDueDate } from "@/lib/payment-terms";

const logger = createLogger("charge-documents:list");

/** GET /api/charge-documents?clientId=&status= — list documents for the user. */
export async function GET(request: NextRequest) {
  try {
    const user = await getUser();
    if (!user) return NextResponse.json({ success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" }, { status: 401 });
    const { query } = await import("@/lib/db");
    const { searchParams } = new URL(request.url);
    const clientId = searchParams.get("clientId");
    const status = searchParams.get("status");

    const params: (string | number)[] = [user.id];
    let where = "d.user_id = $1";
    if (clientId) { params.push(clientId); where += ` AND d.client_id = $${params.length}`; }
    if (status)   { params.push(status);   where += ` AND d.status = $${params.length}`; }

    const rows = await query(
      `SELECT d.id, d.doc_number, d.status, d.currency, d.total, d.issued_at, d.paid_at,
              d.canceled_at, d.approved_at, d.approved_by, d.due_date::text AS due_date,
              d.last_reminder_at, d.reminder_count, c.name AS client_name,
              d.vat_rate_snapshot, d.discount_type, d.discount_value,
              COALESCE((SELECT SUM(amount) FROM charge_document_payments p
                         WHERE p.document_id = d.id AND p.user_id = d.user_id), 0) AS paid_sum
         FROM charge_documents d
         JOIN clients c ON d.client_id = c.id
        WHERE ${where}
        ORDER BY d.doc_number DESC
        LIMIT 5000`,
      params
    );
    const data = rows.rows.map((r) => {
      const row = r as {
        total: number | null; discount_type: "percent" | "amount" | null;
        discount_value: number | null; vat_rate_snapshot: number | null; paid_sum: number;
      };
      const { gross } = documentMoney({
        total: row.total ?? 0,
        discountType: row.discount_type,
        discountValue: row.discount_value,
        vatRate: row.vat_rate_snapshot,
      });
      return { ...r, gross, outstanding: outstanding(gross, Number(row.paid_sum)) };
    });
    return NextResponse.json({ success: true, data });
  } catch (error) {
    logger.error("GET /api/charge-documents failed", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאה בטעינת תעודות" }, { status: 500 });
  }
}

/** POST /api/charge-documents — issue a new settlement document. */
export async function POST(request: NextRequest) {
  try {
    const user = await getUser();
    if (!user) return NextResponse.json({ success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" }, { status: 401 });

    const limited = await enforceRateLimit({ name: "charge-doc-create", identifier: user.id, limit: 30, windowSec: 60 });
    if (limited) return limited;

    const parsed = await parseBody(request, createChargeDocumentSchema);
    if (!parsed.ok) return parsed.response;
    const { clientId, pdfTemplate, notes, timeEntryIds, computedLines, dueDate } = parsed.data;

    const { withTransaction } = await import("@/lib/db");

    const result = await withTransaction(async (client: PoolClient) => {
      const clientRow = await client.query(
        // Locked: two documents issued at once would both use up the same retainer hours.
        `SELECT currency, document_language, vat_mode, payment_terms FROM clients WHERE id = $1 AND user_id = $2 FOR UPDATE`,
        [clientId, user.id]
      );
      if (clientRow.rowCount === 0) throw new Error("CLIENT_NOT_FOUND");
      const currency: string = clientRow.rows[0].currency ?? "ILS";
      const documentLanguage = resolveDocumentLocale(
        (clientRow.rows[0].document_language ?? null) as "he" | "en" | null,
        currency
      );

      const { getLockedClientIds } = await import("@/lib/plan-guard");
      if ((await getLockedClientIds(user.id, client)).has(clientId)) throw new Error("CLIENT_PLAN_LOCKED");

      // Profile-level billing base (cascade's lowest tier). Read once; used as
      // the rounding fallback when neither project nor client sets a mode.
      const profileBaseRow = await client.query(
        `SELECT default_billing_rounding, vat_registered, vat_rate, preferred_pdf_template, payment_terms FROM user_profiles WHERE user_id = $1`,
        [user.id]
      );
      const baseRounding: string | null = profileBaseRow.rows[0]?.default_billing_rounding ?? null;

      const preferredTemplate: string | null = profileBaseRow.rows[0]?.preferred_pdf_template ?? null;
      const template =
        pdfTemplate ?? KNOWN_TEMPLATES.find((known) => known === preferredTemplate) ?? "modern";

      // Snapshot the VAT rate at issue time: per-client override over the global
      // business setting. NULL = no VAT applied (exempt / not registered).
      const vatRateSnapshot = resolveVatRate(
        (clientRow.rows[0].vat_mode ?? null) as ClientVatMode,
        profileBaseRow.rows[0]?.vat_registered ?? false,
        profileBaseRow.rows[0]?.vat_rate ?? null
      );

      let entries: BillableEntry[] = [];
      if (timeEntryIds.length > 0) {
        const er = await client.query(
          `SELECT te.id, te.date::text AS "date", te.description, te.notes, te.billing_kind AS "billingKind",
                  te.duration, te.quantity, ${EFFECTIVE_RATE_SQL} AS "rate", ${RETAINER_MINUTES_SQL} AS "retainerMinutes", ${ROUNDED_MINUTES_SQL}::int AS "roundedMinutes", te.rate_label AS "rateLabel",
                  te.unit AS "unit",
                  te.item_ref AS "itemRef",
                  te.discount_percent AS "discountPercent",
                  p.name AS "projectName",
                  p.billing_rounding AS "projectRounding",
                  c.billing_rounding AS "clientRounding"
             FROM time_entries te
             JOIN projects p ON te.project_id = p.id
             JOIN clients  c ON p.client_id = c.id
             ${PROFILE_JOIN_SQL}
            WHERE te.id = ANY($1::text[]) AND te.user_id = $2 AND p.client_id = $3
              AND te.end_time IS NOT NULL
              AND te.charge_document_id IS NULL AND te.is_billable = true AND te.written_off_at IS NULL
            FOR UPDATE OF te`,
          [timeEntryIds, user.id, clientId]
        );
        entries = er.rows.map((row) => ({
          ...(row as BillableEntry),
          billingRounding: resolveRounding(
            (row as { projectRounding: string | null }).projectRounding,
            (row as { clientRounding: string | null }).clientRounding,
            baseRounding
          ),
        }));
        if (entries.length !== timeEntryIds.length) throw new Error("ENTRY_STATE_CHANGED");
      }

      const projectNames = await validateComputedLines(client, user.id, clientId, computedLines);

      const entryLines: ChargeLineDraft[] = entries.map((e) => buildLineFromEntry(e, documentLanguage));
      const computedDrafts: ChargeLineDraft[] = computedLines.map((c) => ({
        sourceType: c.sourceType,
        timeEntryId: null,
        periodMonth: c.periodMonth,
        date: null,
        label: c.label,
        description: null,
        notes: null,
        itemRef: null,
        billingKind: "fixed",
        quantity: null,
        unit: null,
        rate: null,
        amount: c.amount,
        discountPercent: null,
        projectId: c.projectId ?? null,
        projectName: c.projectId ? projectNames.get(c.projectId) ?? null : null,
      }));
      const allLines = [...entryLines, ...computedDrafts];
      const total = computeDocumentTotal(allLines);

      // Omitted = by the payment terms; explicit null = no due date.
      const resolvedDueDate =
        dueDate !== undefined
          ? dueDate
          : resolveDueDate(appToday(), clientRow.rows[0].payment_terms, profileBaseRow.rows[0]?.payment_terms);

      const counter = await client.query(
        `INSERT INTO user_profiles (id, user_id, next_charge_doc_number)
         VALUES (gen_random_uuid()::text, $1, 2)
         ON CONFLICT (user_id) DO UPDATE
           SET next_charge_doc_number = user_profiles.next_charge_doc_number + 1
         RETURNING next_charge_doc_number - 1 AS doc_number`,
        [user.id]
      );
      const docNumber: number = counter.rows[0].doc_number;

      const doc = await client.query(
        `INSERT INTO charge_documents
           (id, user_id, client_id, doc_number, status, currency, total, notes, pdf_template, document_language, vat_rate_snapshot, due_date, issued_at)
         VALUES (gen_random_uuid()::text, $1, $2, $3, 'pending', $4, $5, $6, $7, $8, $9, $10, NOW())
         RETURNING id, doc_number`,
        [user.id, clientId, docNumber, currency, total, notes ?? null, template, documentLanguage, vatRateSnapshot, resolvedDueDate]
      );
      const documentId: string = doc.rows[0].id;

      if (allLines.length > 0) {
        // Single multi-row INSERT via unnest() — one round-trip for N lines.
        // id is generated per row in SQL; user_id/document_id are scalars repeated for every row.
        await client.query(
          `INSERT INTO charge_document_lines
             (id, user_id, document_id, source_type, time_entry_id, period_month, date, label,
              description, notes, item_ref, billing_kind, quantity, rate, amount, discount_percent, unit, project_name, project_id)
           SELECT gen_random_uuid()::text, $1, $2, t.source_type, t.time_entry_id, t.period_month, t.date,
                  t.label, t.description, t.notes, t.item_ref, t.billing_kind, t.quantity, t.rate, t.amount, t.discount_percent, t.unit, t.project_name, t.project_id
             FROM unnest(
               $3::text[], $4::text[], $5::text[], $6::date[], $7::text[], $8::text[],
               $9::text[], $10::int[], $11::text[], $12::float8[], $13::float8[], $14::float8[], $15::text[], $16::text[], $17::float8[], $18::text[]
             ) AS t(source_type, time_entry_id, period_month, date, label, description,
                    notes, item_ref, billing_kind, quantity, rate, amount, unit, project_name, discount_percent, project_id)`,
          [
            user.id,
            documentId,
            allLines.map((l) => l.sourceType),
            allLines.map((l) => l.timeEntryId),
            allLines.map((l) => l.periodMonth),
            allLines.map((l) => l.date),
            allLines.map((l) => l.label),
            allLines.map((l) => l.description),
            allLines.map((l) => l.notes),
            allLines.map((l) => l.itemRef),
            allLines.map((l) => l.billingKind),
            allLines.map((l) => l.quantity),
            allLines.map((l) => l.rate),
            allLines.map((l) => l.amount),
            allLines.map((l) => l.unit),
            allLines.map((l) => l.projectName),
            allLines.map((l) => l.discountPercent),
            allLines.map((l) => l.projectId ?? null),
          ]
        );
      }

      // Every selected entry must be claimed, or a line would point at an unlinked entry.
      if (!(await claimEntries(client, user.id, documentId, entries))) throw new Error("ENTRY_STATE_CHANGED");

      return { id: documentId, docNumber: doc.rows[0].doc_number };
    });

    return NextResponse.json({ success: true, data: result }, { status: 201 });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (msg === "CLIENT_NOT_FOUND") return NextResponse.json({ success: false, error_code: "CLIENT_NOT_FOUND", message: "לקוח לא נמצא" }, { status: 404 });
    if (msg === "CLIENT_PLAN_LOCKED") { const { lockedClientResponse } = await import("@/lib/plan-guard"); return lockedClientResponse(); }
    if (msg === "ENTRY_STATE_CHANGED") return NextResponse.json({ success: false, error_code: "ENTRY_STATE_CHANGED", message: "חלק מהפריטים כבר חויבו או השתנו — רענן ונסה שוב" }, { status: 409 });
    if (msg === "PERIOD_ALREADY_BILLED") return NextResponse.json({ success: false, error_code: "PERIOD_ALREADY_BILLED", message: "החודש הזה כבר חויב עבור הפרויקט" }, { status: 409 });
    if (msg === "COMPUTED_LINE_INVALID") return NextResponse.json({ success: false, error_code: "VALIDATION_ERROR", message: "סכום חיוב קבוע אינו תואם את נתוני הפרויקט — רענן ונסה שוב" }, { status: 400 });
    logger.error("POST /api/charge-documents failed", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאה ביצירת תעודה" }, { status: 500 });
  }
}
