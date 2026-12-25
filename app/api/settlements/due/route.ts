import { createLogger } from "@/lib/logger";
const logger = createLogger("api:settlements:due");
import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { hasReachedBillingDay, effectiveBillingDay } from "@/lib/settlements";
import { formatCurrency } from "@/lib/currency";
import { loadSettlementClients } from "@/lib/settlements-server";

/**
 * GET /api/settlements/due
 * The caller's clients that are due for settlement: a settlement_billing_day is
 * set, today (user-local) has reached the effective billing day, and unbilled
 * work or an unbilled monthly fee exists. Used by the dashboard "settlements due" section.
 */
export async function GET(_request: NextRequest) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" }, { status: 401 });
    }
    const { query } = await import("@/lib/db");

    // The user's local date (their stored timezone) — used for the billing-day
    // comparison so "today" matches the user, not the server.
    const profRes = await query<{ local_year: number; local_month: number; local_day: number; locale: string | null }>(
      `SELECT EXTRACT(YEAR  FROM (now() AT TIME ZONE COALESCE(timezone,'Asia/Jerusalem')))::int AS local_year,
              EXTRACT(MONTH FROM (now() AT TIME ZONE COALESCE(timezone,'Asia/Jerusalem')))::int AS local_month,
              EXTRACT(DAY   FROM (now() AT TIME ZONE COALESCE(timezone,'Asia/Jerusalem')))::int AS local_day,
              locale
         FROM user_profiles WHERE user_id = $1`,
      [user.id]
    );
    const today = profRes.rows[0] ?? { local_year: new Date().getUTCFullYear(), local_month: new Date().getUTCMonth() + 1, local_day: new Date().getUTCDate(), locale: "he" };
    const locale = today.locale === "en" ? "en" : "he";

    const todayYmd = `${today.local_year}-${String(today.local_month).padStart(2, "0")}-${String(today.local_day).padStart(2, "0")}`;
    const clients = (await loadSettlementClients({ query }, () => todayYmd, user.id))
      .filter((c) => hasReachedBillingDay(today.local_day, c.billingDay, today.local_year, today.local_month))
      .map((c) => ({
        clientId: c.clientId,
        clientName: c.clientName,
        currency: c.currency,
        unbilledTotal: c.unbilledTotal,
        amountLabel: formatCurrency(c.unbilledTotal, c.currency, locale),
        billingDay: c.billingDay,
        daysOverdue: Math.max(0, today.local_day - effectiveBillingDay(c.billingDay, today.local_year, today.local_month)),
      }));

    return NextResponse.json({ success: true, data: { clients } });
  } catch (error) {
    logger.error("GET /api/settlements/due failed:", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאה בטעינת התחשבנויות" }, { status: 500 });
  }
}
