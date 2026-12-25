import { NextRequest, NextResponse } from "next/server";
import { logAuditEvent } from "@/lib/audit";
import { getUser } from "@/lib/auth";
import { resolveDocumentLocale } from "@/lib/document-language";
import { createLogger } from "@/lib/logger";
import { generatePublicToken, publicLinkExpiry } from "@/lib/public-token";
import { enforceRateLimit } from "@/lib/rate-limit";

const logger = createLogger("api:charge-documents:id:link");

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST — the document's public link, for sharing it yourself (copy / WhatsApp)
 * instead of by email. Returns the current link while it is valid, so a link
 * already sent to the client keeps working; mints one otherwise.
 */
export async function POST(_request: NextRequest, ctx: Ctx) {
  try {
    const user = await getUser();
    if (!user) return NextResponse.json({ success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" }, { status: 401 });
    const limited = await enforceRateLimit({ name: "charge-document-link", identifier: user.id, limit: 60, windowSec: 60 * 60 });
    if (limited) return limited;

    const { id } = await ctx.params;
    const { withTransaction } = await import("@/lib/db");

    const result = await withTransaction(async (client) => {
      const found = await client.query<{
        doc_number: number; status: string; currency: string;
        document_language: "he" | "en" | null; client_doc_language: "he" | "en" | null;
        valid_token: string | null; public_token_expires_at: Date | null;
      }>(
        `SELECT d.doc_number, d.status, d.currency, d.document_language,
                c.document_language AS client_doc_language, d.public_token_expires_at,
                CASE WHEN d.public_token_expires_at > NOW() THEN d.public_token END AS valid_token
           FROM charge_documents d
           JOIN clients c ON c.id = d.client_id
          WHERE d.id = $1 AND d.user_id = $2
          FOR UPDATE OF d`,
        [id, user.id]
      );
      const doc = found.rows[0];
      if (!doc) return { error: "not_found" as const };
      if (doc.status === "canceled") return { error: "canceled" as const };
      if (doc.valid_token && doc.public_token_expires_at) {
        return { doc, token: doc.valid_token, expiresAt: new Date(doc.public_token_expires_at), minted: false };
      }
      const token = generatePublicToken();
      const expiresAt = publicLinkExpiry();
      await client.query(
        `UPDATE charge_documents
            SET public_token = $1, public_token_expires_at = $2, updated_at = NOW()
          WHERE id = $3 AND user_id = $4`,
        [token, expiresAt, id, user.id]
      );
      return { doc, token, expiresAt, minted: true };
    });

    if ("error" in result) {
      return result.error === "not_found"
        ? NextResponse.json({ success: false, error_code: "DOCUMENT_NOT_FOUND", message: "תעודה לא נמצאה" }, { status: 404 })
        : NextResponse.json({ success: false, error_code: "SEND_REQUIRES_ACTIVE", message: "לא ניתן לשתף מסמך מבוטל" }, { status: 409 });
    }

    const { doc, token, expiresAt, minted } = result;
    if (minted) {
      await logAuditEvent({
        actorId: user.id,
        action: "charge_document.link_created",
        targetType: "charge_document",
        targetId: id,
        metadata: { docNumber: doc.doc_number, expiresAt: expiresAt.toISOString() },
      });
    }

    const docLocale = resolveDocumentLocale(doc.document_language ?? doc.client_doc_language, doc.currency);
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.clock-bill.com";
    const url = `${appUrl}${docLocale === "en" ? "/en" : ""}/doc/${token}`;
    return NextResponse.json({ success: true, data: { url, expiresAt: expiresAt.toISOString() } });
  } catch (error) {
    logger.error("POST link failed:", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאה ביצירת הקישור" }, { status: 500 });
  }
}
