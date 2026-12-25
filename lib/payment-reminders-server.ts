/**
 * Emails a client a reminder about an unpaid charge document. Used by the
 * "send reminder" button and by the notifications cron.
 */
import type { QueryResultRow } from "pg";
import { logAuditEvent } from "./audit";
import { documentMoney, outstanding, type DiscountType } from "./charge-documents";
import { formatCurrency } from "./currency";
import { resolveDocumentLocale } from "./document-language";
import { sendEmail } from "./email";
import { logger } from "./logger";
import { resolveReplyTo } from "./emails/charge-document";
import { paymentReminderEmail } from "./emails/payment-reminder";
import { dueReminderStage, isReminderHour } from "./payment-reminders";
import { generatePublicToken, publicLinkExpiry } from "./public-token";
import { localNow } from "./push-schedule";
import type { SqlRunner } from "./recurring-fees";

export interface ReminderDocument extends QueryResultRow {
  id: string;
  user_id: string;
  doc_number: number;
  status: string;
  currency: string;
  total: number | null;
  discount_type: DiscountType | null;
  discount_value: number | null;
  vat_rate_snapshot: number | null;
  paid_sum: number;
  due_date: string | null;
  last_reminder_stage: number | null;
  document_language: "he" | "en" | null;
  client_name: string;
  client_email: string | null;
  business_name: string | null;
  business_email: string | null;
  account_email: string;
  /** Who the document was last emailed to. */
  sent_to_email: string | null;
  timezone: string | null;
}

const REMINDER_DOCUMENT_SQL = `
  SELECT d.id, d.user_id, d.doc_number, d.status, d.currency, d.total, d.discount_type, d.discount_value,
         d.vat_rate_snapshot, d.due_date::text AS due_date, d.last_reminder_stage, d.sent_to_email,
         COALESCE(d.document_language, c.document_language) AS document_language,
         c.name AS client_name, NULLIF(btrim(c.email), '') AS client_email,
         up.business_name, up.email AS business_email, u.email AS account_email, up.timezone,
         COALESCE((SELECT SUM(pay.amount) FROM charge_document_payments pay
                    WHERE pay.document_id = d.id AND pay.user_id = d.user_id), 0)::float8 AS paid_sum
    FROM charge_documents d
    JOIN clients c ON c.id = d.client_id AND c.user_id = d.user_id
    JOIN "user" u ON u.id = d.user_id
    LEFT JOIN user_profiles up ON up.user_id = d.user_id`;

export async function loadReminderDocument(db: SqlRunner, id: string, userId: string): Promise<ReminderDocument | null> {
  const { rows } = await db.query<ReminderDocument>(
    `${REMINDER_DOCUMENT_SQL} WHERE d.id = $1 AND d.user_id = $2`,
    [id, userId]
  );
  return rows[0] ?? null;
}

export function amountOwed(doc: ReminderDocument): number {
  const { gross } = documentMoney({
    total: doc.total ?? 0,
    discountType: doc.discount_type,
    discountValue: doc.discount_value,
    vatRate: doc.vat_rate_snapshot,
  });
  return outstanding(gross, Number(doc.paid_sum));
}

/**
 * Sends one reminder; false when it wasn't delivered. The client's existing
 * link keeps working: it is extended while valid. It is replaced when expired,
 * or when the client's address changed, so the previous recipient loses access.
 * An automatic reminder never brings back a link the owner revoked.
 */
export async function sendPaymentReminder(
  db: SqlRunner,
  doc: ReminderDocument,
  options: { today: string; automatic: boolean }
): Promise<boolean> {
  if (!doc.client_email) return false;
  const addressChanged =
    doc.sent_to_email !== null && doc.sent_to_email.trim().toLowerCase() !== doc.client_email.toLowerCase();
  const link = await db.query<{ public_token: string }>(
    `UPDATE charge_documents
        SET public_token = CASE WHEN public_token IS NOT NULL AND public_token_expires_at > NOW()
                                   AND NOT $5::boolean THEN public_token ELSE $1 END,
            public_token_expires_at = $2
      WHERE id = $3 AND user_id = $4 AND status IN ('pending', 'partial')
        AND (public_token IS NOT NULL OR NOT $6::boolean)
      RETURNING public_token`,
    [generatePublicToken(), publicLinkExpiry(), doc.id, doc.user_id, addressChanged, options.automatic]
  );
  if (!link.rows[0]) return false;

  const locale = resolveDocumentLocale(doc.document_language, doc.currency);
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.clock-bill.com";
  const { subject, html } = paymentReminderEmail(locale, {
    businessName: doc.business_name || doc.account_email,
    clientName: doc.client_name,
    docNumber: doc.doc_number,
    amountLabel: formatCurrency(amountOwed(doc), doc.currency, locale),
    dueDate: doc.due_date,
    overdue: doc.due_date !== null && doc.due_date < options.today,
    url: `${appUrl}${locale === "en" ? "/en" : ""}/doc/${link.rows[0].public_token}`,
  });
  const delivered = await sendEmail({
    to: doc.client_email,
    subject,
    html,
    replyTo: resolveReplyTo(doc.business_email, doc.account_email),
  });
  if (!delivered) return false;

  // The email is out: failing here must not make the caller send it again.
  try {
    await db.query(
      `UPDATE charge_documents SET last_reminder_at = NOW(), reminder_count = reminder_count + 1, reminder_retry_after = NULL,
              sent_to_email = $3
        WHERE id = $1 AND user_id = $2`,
      [doc.id, doc.user_id, doc.client_email]
    );
  } catch (error) {
    logger.error(`Reminder for document ${doc.id} was sent but not recorded`, error);
  }
  await logAuditEvent({
    actorId: doc.user_id,
    action: "charge_document.reminder_sent",
    targetType: "charge_document",
    targetId: doc.id,
    metadata: { to: doc.client_email, docNumber: doc.doc_number, automatic: options.automatic },
  });
  return true;
}

/**
 * Documents whose business opted in and that already reached the client by
 * email. A NULL token means the owner revoked the link: never mint a new one
 * behind their back.
 */
export async function loadAutomaticReminders(db: SqlRunner): Promise<ReminderDocument[]> {
  const { rows } = await db.query<ReminderDocument>(
    `${REMINDER_DOCUMENT_SQL}
      WHERE up.payment_reminders_enabled = TRUE AND d.reminders_enabled = TRUE
        AND d.status IN ('pending', 'partial')
        AND d.due_date BETWEEN CURRENT_DATE - 18 AND CURRENT_DATE + 4
        AND d.public_token IS NOT NULL
        AND d.last_sent_at < NOW() - INTERVAL '20 hours'
        AND (d.last_reminder_at IS NULL OR d.last_reminder_at < NOW() - INTERVAL '20 hours')
        AND (d.reminder_retry_after IS NULL OR d.reminder_retry_after < NOW())
        AND NULLIF(btrim(c.email), '') IS NOT NULL`
  );
  return rows;
}

/** Sends the document's reminder if one is due now. True when it was sent. */
export async function sendDueReminder(db: SqlRunner, doc: ReminderDocument, now: Date): Promise<boolean> {
  const local = localNow(doc.timezone, now);
  if (!doc.due_date || !isReminderHour(local) || amountOwed(doc) <= 0) return false;
  const stage = dueReminderStage({ dueDate: doc.due_date, today: local.date, lastStage: doc.last_reminder_stage });
  if (stage === null) return false;

  // Reserve first, so overlapping runs can't email the client twice.
  const reserved = await db.query(
    `UPDATE charge_documents SET last_reminder_stage = $1
      WHERE id = $2 AND user_id = $3 AND status IN ('pending', 'partial') AND reminders_enabled = TRUE
        AND due_date = $4::date AND last_reminder_stage IS NOT DISTINCT FROM $5::int`,
    [stage, doc.id, doc.user_id, doc.due_date, doc.last_reminder_stage]
  );
  if (!reserved.rowCount) return false;

  const release = () =>
    // Tried again tomorrow, not every 15 minutes.
    db.query(
      `UPDATE charge_documents SET last_reminder_stage = $1::int, reminder_retry_after = NOW() + INTERVAL '20 hours'
        WHERE id = $2 AND last_reminder_stage = $3`,
      [doc.last_reminder_stage, doc.id, stage]
    );
  let sent = false;
  try {
    // Re-read: a payment may have come in since the batch was loaded.
    const fresh = await loadReminderDocument(db, doc.id, doc.user_id);
    if (!fresh || amountOwed(fresh) <= 0) return false;
    sent = await sendPaymentReminder(db, fresh, { today: local.date, automatic: true });
  } catch (error) {
    await release();
    throw error;
  }
  if (!sent) {
    await release();
    throw new Error("payment reminder not delivered");
  }
  return true;
}
