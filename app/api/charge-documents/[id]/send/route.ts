import { createLogger } from "@/lib/logger";
const logger = createLogger("api:charge-documents:id:send");
import { NextRequest, NextResponse } from "next/server";
import { logAuditEvent } from "@/lib/audit";
import { getUser } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { chargeDocumentEmail, resolveReplyTo } from "@/lib/emails/charge-document";
import { formatEmailDate } from "@/lib/emails/payment-reminder";
import { generatePublicToken, publicLinkExpiry } from "@/lib/public-token";
import { formatCurrency } from "@/lib/currency";
import { documentMoney, type DiscountType } from "@/lib/charge-documents";
import { resolveDocumentLocale } from "@/lib/document-language";
import { enforceRateLimit } from "@/lib/rate-limit";

type Ctx = { params: Promise<{ id: string }> };

/** POST — email this charge document to its client as a branded link. */
export async function POST(_request: NextRequest, ctx: Ctx) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" }, { status: 401 });
    }
    const limited = await enforceRateLimit({
      name: "charge-document-send",
      identifier: user.id,
      limit: 20,
      windowSec: 60 * 60,
    });
    if (limited) return limited;

    const { id } = await ctx.params;
    const { query } = await import("@/lib/db");

    // Load the document + client email + the document/client language settings.
    const docRes = await query(
      `SELECT d.id, d.doc_number, d.status, d.currency, d.total, d.vat_rate_snapshot,
              d.discount_type, d.discount_value, d.due_date::text AS due_date,
              d.document_language,
              c.name AS client_name, c.email AS client_email, c.document_language AS client_doc_language
         FROM charge_documents d
         JOIN clients c ON d.client_id = c.id
        WHERE d.id = $1 AND d.user_id = $2`,
      [id, user.id]
    );
    if (docRes.rowCount === 0) {
      return NextResponse.json({ success: false, error_code: "DOCUMENT_NOT_FOUND", message: "תעודה לא נמצאה" }, { status: 404 });
    }
    const doc = docRes.rows[0] as {
      id: string; doc_number: number; status: string; currency: string; total: number | null;
      vat_rate_snapshot: number | null; document_language: string | null;
      discount_type: DiscountType | null; discount_value: number | null;
      due_date: string | null;
      client_name: string; client_email: string | null; client_doc_language: string | null;
    };

    if (doc.status === "canceled") {
      return NextResponse.json({ success: false, error_code: "SEND_REQUIRES_ACTIVE", message: "לא ניתן לשלוח מסמך מבוטל" }, { status: 409 });
    }
    const to = doc.client_email?.trim();
    if (!to) {
      return NextResponse.json({ success: false, error_code: "CLIENT_HAS_NO_EMAIL", message: "ללקוח אין כתובת מייל — הוסף כתובת בפרטי הלקוח" }, { status: 422 });
    }

    // Freelancer's business profile (reply-to source + business name).
    const profRes = await query(
      `SELECT business_name, email FROM user_profiles WHERE user_id = $1`,
      [user.id]
    );
    const prof = profRes.rows[0] as { business_name?: string; email?: string } | undefined;
    const businessName: string = prof?.business_name || user.email;
    const replyTo = resolveReplyTo(prof?.email, user.email);

    // Resolve the document's language (snapshot → else client setting → else by currency).
    const docLocale = resolveDocumentLocale(
      (doc.document_language as "he" | "en" | null) ?? (doc.client_doc_language as "he" | "en" | null),
      doc.currency
    );

    // Gross the client owes — same breakdown as the document itself (discount, then VAT).
    const { gross } = documentMoney({
      total: doc.total ?? 0,
      discountType: doc.discount_type,
      discountValue: doc.discount_value,
      vatRate: doc.vat_rate_snapshot,
    });
    const amountLabel = formatCurrency(gross, doc.currency, docLocale);

    // Every send rotates the bearer capability. A forwarded or leaked older
    // email therefore stops working, and the replacement expires after 30 days.
    const token = generatePublicToken();
    const expiresAt = publicLinkExpiry();
    // Conditional: a cancel that committed after the read above must win.
    const minted = await query(
      `UPDATE charge_documents
          SET public_token = $1, public_token_expires_at = $2, updated_at = NOW()
        WHERE id = $3 AND user_id = $4 AND status <> 'canceled'`,
      [token, expiresAt, id, user.id]
    );
    if (minted.rowCount === 0) {
      return NextResponse.json({ success: false, error_code: "SEND_REQUIRES_ACTIVE", message: "לא ניתן לשלוח מסמך מבוטל" }, { status: 409 });
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.clock-bill.com";
    const localePrefix = docLocale === "en" ? "/en" : "";
    const url = `${appUrl}${localePrefix}/doc/${token}`;

    const { subject, html } = chargeDocumentEmail(docLocale, {
      businessName,
      clientName: doc.client_name,
      docNumber: doc.doc_number,
      amountLabel,
      dueLabel: doc.due_date ? formatEmailDate(doc.due_date, docLocale) : null,
      url,
    });

    try {
      const ok = await sendEmail({ to, subject, html, replyTo });
      if (!ok) {
        await query(
          `UPDATE charge_documents
              SET public_token = NULL, public_token_expires_at = NULL, updated_at = NOW()
            WHERE id = $1 AND user_id = $2 AND public_token = $3`,
          [id, user.id, token]
        );
        return NextResponse.json({ success: false, error_code: "EMAIL_SEND_FAILED", message: "שליחת המייל נכשלה — נסה שוב" }, { status: 502 });
      }
    } catch (error) {
      // Revoke only the token minted by this request. A newer concurrent send
      // must remain valid.
      await query(
        `UPDATE charge_documents
            SET public_token = NULL, public_token_expires_at = NULL, updated_at = NOW()
          WHERE id = $1 AND user_id = $2 AND public_token = $3`,
        [id, user.id, token]
      );
      throw error;
    }

    const sentAt = new Date().toISOString();
    await query(`UPDATE charge_documents SET last_sent_at = NOW(), sent_to_email = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3`, [to, id, user.id]);

    // Append-only audit row (privileged path — the tenant role cannot write audit_events).
    await logAuditEvent({
      actorId: user.id,
      action: "charge_document.sent",
      targetType: "charge_document",
      targetId: id,
      metadata: { to, docNumber: doc.doc_number, expiresAt: expiresAt.toISOString() },
    });

    return NextResponse.json({
      success: true,
      sentTo: to,
      sentAt,
      expiresAt: expiresAt.toISOString(),
    });
  } catch (error) {
    logger.error("POST send failed:", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאה בשליחת המסמך" }, { status: 500 });
  }
}

/** DELETE — revoke this document's current public link (idempotent). */
export async function DELETE(_request: NextRequest, ctx: Ctx) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" }, { status: 401 });
    }
    const { id } = await ctx.params;
    const { query } = await import("@/lib/db");
    const revoked = await query(
      `UPDATE charge_documents
          SET public_token = NULL, public_token_expires_at = NULL, updated_at = NOW()
        WHERE id = $1 AND user_id = $2
        RETURNING doc_number`,
      [id, user.id]
    );
    if (revoked.rowCount === 0) {
      return NextResponse.json({ success: false, error_code: "DOCUMENT_NOT_FOUND", message: "תעודה לא נמצאה" }, { status: 404 });
    }

    await logAuditEvent({
      actorId: user.id,
      action: "charge_document.link_revoked",
      targetType: "charge_document",
      targetId: id,
      metadata: { docNumber: revoked.rows[0].doc_number },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    logger.error("DELETE send link failed:", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאה בביטול הקישור" }, { status: 500 });
  }
}
