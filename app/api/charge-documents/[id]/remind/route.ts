import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { createLogger } from "@/lib/logger";
import { amountOwed, loadReminderDocument, sendPaymentReminder } from "@/lib/payment-reminders-server";
import { localNow } from "@/lib/push-schedule";
import { enforceRateLimit } from "@/lib/rate-limit";

const logger = createLogger("api:charge-documents:id:remind");

type Ctx = { params: Promise<{ id: string }> };

/** POST — email the client a payment reminder for this document now. */
export async function POST(_request: NextRequest, ctx: Ctx) {
  try {
    const user = await getUser();
    if (!user) return NextResponse.json({ success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" }, { status: 401 });
    const { id } = await ctx.params;
    const { query } = await import("@/lib/db");

    const doc = await loadReminderDocument({ query }, id, user.id);
    if (!doc) {
      return NextResponse.json({ success: false, error_code: "DOCUMENT_NOT_FOUND", message: "תעודה לא נמצאה" }, { status: 404 });
    }
    if ((doc.status !== "pending" && doc.status !== "partial") || amountOwed(doc) <= 0) {
      return NextResponse.json({ success: false, error_code: "REMINDER_NOTHING_OWED", message: "אין יתרה פתוחה לתשלום במסמך" }, { status: 409 });
    }
    if (!doc.client_email) {
      return NextResponse.json({ success: false, error_code: "CLIENT_HAS_NO_EMAIL", message: "ללקוח אין כתובת מייל — הוסף כתובת בפרטי הלקוח" }, { status: 422 });
    }
    // Checked last, so a refused request doesn't use up the allowance.
    for (const [identifier, limit] of [[`${user.id}:${id}`, 2], [user.id, 30]] as const) {
      const limited = await enforceRateLimit({ name: "charge-document-remind", identifier, limit, windowSec: 24 * 60 * 60 });
      if (limited) return limited;
    }

    const today = localNow(doc.timezone, new Date()).date;
    if (!(await sendPaymentReminder({ query }, doc, { today, automatic: false }))) {
      return NextResponse.json({ success: false, error_code: "EMAIL_SEND_FAILED", message: "שליחת המייל נכשלה — נסה שוב" }, { status: 502 });
    }
    return NextResponse.json({ success: true, data: { sentTo: doc.client_email, sentAt: new Date().toISOString() } });
  } catch (error) {
    logger.error("POST remind failed:", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאה בשליחת התזכורת" }, { status: 500 });
  }
}
