/**
 * Bilingual payment reminder to a freelancer's client about an open charge
 * document. Polite on purpose: the first one goes out before the due date.
 */
import { emailButton, emailLayout, type EmailLocale } from "@/lib/email";
import { escapeHtml } from "@/lib/emails/charge-document";

export interface PaymentReminderEmailParams {
  businessName: string;
  clientName: string;
  docNumber: number;
  /** Pre-formatted amount still owed. */
  amountLabel: string;
  /** YYYY-MM-DD; null for a manual reminder on a document without one. */
  dueDate: string | null;
  overdue: boolean;
  url: string;
}

/** A calendar date in the document's language, independent of the server timezone. */
export function formatEmailDate(date: string, locale: EmailLocale): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "he-IL", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

const paragraph = (text: string): string =>
  `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">${text}</p>`;
const small = (text: string): string =>
  `<p style="margin:12px 0 0;font-size:13px;color:#71717a;">${text}</p>`;

export function paymentReminderEmail(
  locale: EmailLocale,
  p: PaymentReminderEmailParams
): { subject: string; html: string } {
  const business = escapeHtml(p.businessName);
  const client = escapeHtml(p.clientName);
  const amount = escapeHtml(p.amountLabel);
  const due = p.dueDate ? formatEmailDate(p.dueDate, locale) : null;

  if (locale === "en") {
    const status = !due
      ? `Statement #${p.docNumber} from ${business} has ${amount} left to pay.`
      : p.overdue
        ? `Statement #${p.docNumber} from ${business} was due on ${due}. ${amount} is still open.`
        : `Statement #${p.docNumber} from ${business} is due on ${due}. The amount to pay is ${amount}.`;
    return {
      subject: `Payment reminder: statement #${p.docNumber} from ${p.businessName}`,
      html: emailLayout({
        locale: "en",
        heading: "Payment reminder",
        bodyHtml:
          paragraph(`Hi ${client},`) +
          paragraph(status) +
          emailButton(p.url, "View statement") +
          small("Already paid? Please ignore this message.") +
          small(`Reply to this email to reach ${business} directly.`),
      }),
    };
  }

  const status = !due
    ? `בהתחשבנות מס' ${p.docNumber} מאת ${business} נותרו לתשלום ${amount}.`
    : p.overdue
      ? `מועד התשלום של התחשבנות מס' ${p.docNumber} מאת ${business} היה ב-${due}. נותרו לתשלום ${amount}.`
      : `מועד התשלום של התחשבנות מס' ${p.docNumber} מאת ${business} הוא ${due}. הסכום לתשלום: ${amount}.`;
  return {
    subject: `תזכורת תשלום: התחשבנות מס' ${p.docNumber} מאת ${p.businessName}`,
    html: emailLayout({
      locale: "he",
      heading: "תזכורת תשלום",
      bodyHtml:
        paragraph(`שלום ${client},`) +
        paragraph(status) +
        emailButton(p.url, "צפייה בהתחשבנות") +
        small("כבר שילמתם? אפשר להתעלם מההודעה.") +
        small(`אפשר להשיב למייל הזה כדי ליצור קשר ישירות עם ${business}.`),
    }),
  };
}
