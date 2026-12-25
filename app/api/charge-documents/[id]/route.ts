import { createLogger } from "@/lib/logger";
const logger = createLogger("api:charge-documents:id");
import { NextRequest, NextResponse } from "next/server";
import type { PoolClient } from "pg";
import { getUser } from "@/lib/auth";
import { parseBody } from "@/lib/api-validation";
import { patchChargeDocumentSchema } from "@/lib/schemas/charge-documents";
import { buildLineFromEntry, chargeDocActions, computeDocumentTotal, type BillableEntry } from "@/lib/charge-documents";
import { EFFECTIVE_RATE_SQL, PROFILE_JOIN_SQL, RETAINER_MINUTES_SQL, ROUNDED_MINUTES_SQL } from "@/lib/entry-pricing";
import { resolveRounding } from "@/lib/rounding";
import { claimEntries, documentBalance, recomputeChargeStatus } from "@/lib/charge-documents-server";

type Ctx = { params: Promise<{ id: string }> };

/** GET — document + its lines (ownership enforced). */
export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const user = await getUser();
    if (!user) return NextResponse.json({ success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" }, { status: 401 });
    const { id } = await ctx.params;
    const { query } = await import("@/lib/db");

    const doc = await query(
      `SELECT d.*, d.due_date::text AS due_date,
              (SELECT up.payment_reminders_enabled FROM user_profiles up WHERE up.user_id = d.user_id) AS payment_reminders_enabled, c.name AS client_name, c.document_language AS client_document_language,
              c.email AS client_email
         FROM charge_documents d
         JOIN clients c ON d.client_id = c.id
        WHERE d.id = $1 AND d.user_id = $2`,
      [id, user.id]
    );
    if (doc.rowCount === 0) return NextResponse.json({ success: false, error_code: "DOCUMENT_NOT_FOUND", message: "תעודה לא נמצאה" }, { status: 404 });

    const lines = await query(
      `SELECT * FROM charge_document_lines WHERE document_id = $1 AND user_id = $2
        ORDER BY COALESCE(date, to_date(period_month, 'YYYY-MM')) ASC NULLS LAST, created_at`,
      [id, user.id]
    );
    return NextResponse.json({ success: true, data: { document: doc.rows[0], lines: lines.rows } });
  } catch (error) {
    logger.error("GET /api/charge-documents/[id] failed:", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאה בטעינת תעודה" }, { status: 500 });
  }
}

/** PATCH — while open (pending/partial) and unapproved: notes, lines, discount, add an entry. */
export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const user = await getUser();
    if (!user) return NextResponse.json({ success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" }, { status: 401 });
    const { id } = await ctx.params;
    const parsed = await parseBody(request, patchChargeDocumentSchema);
    if (!parsed.ok) return parsed.response;
    const { notes, editLine, removeLineId, removeMode, addTimeEntryId, summaryMode, showDateRange, discount, dueDate, remindersEnabled } = parsed.data;
    // Extending a deadline doesn't change what the client approved.
    const collectionOnly = Object.keys(parsed.data).every((key) => key === "dueDate" || key === "remindersEnabled");
    const { withTransaction } = await import("@/lib/db");

    const total = await withTransaction(async (client: PoolClient) => {
      const doc = await client.query(
        `SELECT id, client_id, status, approved_at, document_language FROM charge_documents WHERE id = $1 AND user_id = $2 FOR UPDATE`,
        [id, user.id]
      );
      if (doc.rowCount === 0) throw new Error("NOT_FOUND");
      const approved = Boolean(doc.rows[0].approved_at);
      const actions = chargeDocActions({ status: doc.rows[0].status, approved, paidSum: 0 });
      if (!(collectionOnly ? actions.addPayment : actions.edit)) {
        throw new Error(approved ? "APPROVED" : "LOCKED");
      }
      const clientId: string = doc.rows[0].client_id;

      if (typeof notes !== "undefined") {
        await client.query(`UPDATE charge_documents SET notes = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3`, [notes, id, user.id]);
      }

      if (dueDate !== undefined) {
        // A new deadline starts its reminders over.
        await client.query(
          `UPDATE charge_documents
              SET last_reminder_stage = CASE WHEN due_date IS NOT DISTINCT FROM $1::date THEN last_reminder_stage END,
                  due_date = $1::date, updated_at = NOW()
            WHERE id = $2 AND user_id = $3`,
          [dueDate, id, user.id]
        );
      }
      if (remindersEnabled !== undefined) {
        await client.query(
          `UPDATE charge_documents SET reminders_enabled = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3`,
          [remindersEnabled, id, user.id]
        );
      }

      if (typeof showDateRange !== "undefined") {
        await client.query(`UPDATE charge_documents SET show_date_range = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3`, [showDateRange, id, user.id]);
      }
      if (typeof summaryMode !== "undefined") {
        await client.query(`UPDATE charge_documents SET summary_mode = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3`, [summaryMode, id, user.id]);
      }

      if (typeof discount !== "undefined") {
        await client.query(
          `UPDATE charge_documents SET discount_type = $1, discount_value = $2, updated_at = NOW()
            WHERE id = $3 AND user_id = $4`,
          [discount?.type ?? null, discount?.value ?? null, id, user.id]
        );
      }

      if (editLine) {
        await client.query(
          `UPDATE charge_document_lines SET description = COALESCE($1, description),
             notes = COALESCE($2, notes), updated_at = NOW()
            WHERE id = $3 AND document_id = $4 AND user_id = $5`,
          [editLine.description ?? null, editLine.notes ?? null, editLine.lineId, id, user.id]
        );
      }

      if (removeLineId) {
        const line = await client.query(
          `SELECT time_entry_id FROM charge_document_lines WHERE id = $1 AND document_id = $2 AND user_id = $3`,
          [removeLineId, id, user.id]
        );
        if (line.rowCount === 0) throw new Error("LINE_NOT_FOUND");
        const teId: string | null = line.rows[0].time_entry_id;
        await client.query(`DELETE FROM charge_document_lines WHERE id = $1 AND user_id = $2`, [removeLineId, user.id]);
        if (teId) {
          // 'write_off' = agreed with the client not to bill this entry: free it
          // from the document AND stamp written_off_at so it never returns to
          // the billable pool. Default ('return') just frees it.
          await client.query(
            `UPDATE time_entries
                SET charge_document_id = NULL, retainer_overage_minutes = NULL, retainer_overage_rate = NULL, retainer_covered_minutes = NULL,
                    written_off_at = CASE WHEN $3 THEN NOW() ELSE written_off_at END,
                    updated_at = NOW()
              WHERE id = $1 AND user_id = $2`,
            [teId, user.id, removeMode === "write_off"]
          );
        }
      }

      if (addTimeEntryId) {
        // Same lock as issuing: retainer hours must not be used up twice.
        await client.query(`SELECT id FROM clients WHERE id = $1 AND user_id = $2 FOR UPDATE`, [clientId, user.id]);
        const er = await client.query(
          `SELECT te.id, te.date::text AS "date", te.description, te.notes, te.billing_kind AS "billingKind", te.duration,
                  te.quantity, ${EFFECTIVE_RATE_SQL} AS "rate", ${RETAINER_MINUTES_SQL} AS "retainerMinutes", ${ROUNDED_MINUTES_SQL}::int AS "roundedMinutes", te.rate_label AS "rateLabel", te.item_ref AS "itemRef", te.unit AS "unit",
                  te.discount_percent AS "discountPercent",
                  p.name AS "projectName",
                  p.billing_rounding AS "projectRounding",
                  c.billing_rounding AS "clientRounding"
             FROM time_entries te
             JOIN projects p ON te.project_id = p.id
             JOIN clients  c ON p.client_id = c.id
             ${PROFILE_JOIN_SQL}
            WHERE te.id = $1 AND te.user_id = $2 AND p.client_id = $3
              AND te.end_time IS NOT NULL
              AND te.charge_document_id IS NULL AND te.is_billable = true AND te.written_off_at IS NULL
            FOR UPDATE OF te`,
          [addTimeEntryId, user.id, clientId]
        );
        if (er.rowCount === 0) throw new Error("ENTRY_UNAVAILABLE");
        // Resolve the rounding cascade exactly like the POST create path, so a
        // line added via PATCH bills the same rounded minutes as on creation.
        const baseRow = await client.query<{ base: string | null }>(
          `SELECT default_billing_rounding AS base FROM user_profiles WHERE user_id = $1`,
          [user.id]
        );
        const row = er.rows[0] as BillableEntry & {
          projectRounding: string | null;
          clientRounding: string | null;
        };
        const l = buildLineFromEntry({
          ...row,
          billingRounding: resolveRounding(
            row.projectRounding,
            row.clientRounding,
            baseRow.rows[0]?.base ?? null
          ),
        }, doc.rows[0].document_language === "en" ? "en" : "he");
        await client.query(
          `INSERT INTO charge_document_lines
             (id, user_id, document_id, source_type, time_entry_id, period_month, date, label,
              description, notes, item_ref, billing_kind, quantity, rate, amount, discount_percent, unit, project_name)
           VALUES (gen_random_uuid()::text,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
          [user.id, id, l.sourceType, l.timeEntryId, l.periodMonth, l.date, l.label, l.description,
           l.notes, l.itemRef, l.billingKind, l.quantity, l.rate, l.amount, l.discountPercent, l.unit, l.projectName]
        );
        if (!(await claimEntries(client, user.id, id, [row]))) throw new Error("ENTRY_UNAVAILABLE");
      }

      const sum = await client.query(`SELECT amount FROM charge_document_lines WHERE document_id = $1 AND user_id = $2`, [id, user.id]);
      const total = computeDocumentTotal(sum.rows as Array<{ amount: number | null }>);
      await client.query(`UPDATE charge_documents SET total = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3`, [total, id, user.id]);
      // A partially-paid document may be edited, but never below what's already paid.
      const bal = await documentBalance(client, id, user.id);
      if (bal && bal.paidSum > bal.gross + 0.005) throw new Error("BELOW_PAID");
      await recomputeChargeStatus(client, id, user.id);
      return total;
    });

    return NextResponse.json({ success: true, data: { total } });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (msg === "NOT_FOUND") return NextResponse.json({ success: false, error_code: "DOCUMENT_NOT_FOUND", message: "תעודה לא נמצאה" }, { status: 404 });
    if (msg === "LOCKED") return NextResponse.json({ success: false, error_code: "DOCUMENT_LOCKED", message: "התעודה נעולה — בטל תשלום כדי לערוך" }, { status: 409 });
    if (msg === "APPROVED") return NextResponse.json({ success: false, error_code: "DOCUMENT_APPROVED", message: "התעודה אושרה — בטל אישור כדי לערוך" }, { status: 409 });
    if (msg === "LINE_NOT_FOUND") return NextResponse.json({ success: false, error_code: "LINE_NOT_FOUND", message: "שורה לא נמצאה" }, { status: 404 });
    if (msg === "BELOW_PAID") return NextResponse.json({ success: false, error_code: "DOCUMENT_BELOW_PAID", message: "הסכום אחרי השינוי נמוך ממה שכבר שולם — בטל תשלום קודם" }, { status: 409 });
    if (msg === "ENTRY_UNAVAILABLE") return NextResponse.json({ success: false, error_code: "ENTRY_UNAVAILABLE", message: "הפריט כבר חויב או אינו זמין" }, { status: 409 });
    logger.error("PATCH /api/charge-documents/[id] failed:", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאה בעדכון תעודה" }, { status: 500 });
  }
}

/** DELETE — only a canceled document (cleanup of a mistake). */
export async function DELETE(_request: NextRequest, ctx: Ctx) {
  try {
    const user = await getUser();
    if (!user) return NextResponse.json({ success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" }, { status: 401 });
    const { id } = await ctx.params;
    const { query } = await import("@/lib/db");
    const r = await query(
      `DELETE FROM charge_documents WHERE id = $1 AND user_id = $2 AND status = 'canceled' RETURNING id`,
      [id, user.id]
    );
    if (r.rowCount === 0) return NextResponse.json({ success: false, error_code: "DELETE_REQUIRES_CANCELED", message: "ניתן למחוק רק תעודה מבוטלת" }, { status: 409 });
    return NextResponse.json({ success: true });
  } catch (error) {
    logger.error("DELETE /api/charge-documents/[id] failed:", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאה במחיקת תעודה" }, { status: 500 });
  }
}
