import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { resolveDocumentLocale } from "@/lib/document-language";
import { EFFECTIVE_RATE_SQL, ENTRY_AMOUNT_SQL, PROFILE_JOIN_SQL, RETAINER_MINUTES_SQL, UNBILLED_SQL } from "@/lib/entry-pricing";
import { appToday } from "@/lib/dates";
import { monthBounds } from "@/lib/fixed-charges";
import { feeKey, loadBilledFeeMonths, loadRecurringFees, openFeeLines, recurringCharges } from "@/lib/recurring-fees";
import { resolveDueDate } from "@/lib/payment-terms";
import { settledMonth } from "@/lib/settlements";
import { createLogger } from "@/lib/logger";
import { resolveRounding } from "@/lib/rounding";
import { PERIOD_MONTH } from "@/lib/schemas/charge-documents";
import { isCalendarDate } from "@/lib/schemas/dates";

const logger = createLogger("api:charge-documents:billable");

interface EntryDbRow extends Record<string, unknown> {
  project_rounding: string | null;
  client_rounding: string | null;
  profile_rounding: string | null;
}

/** The requested period; null = everything unbilled, regardless of date. */
function parsePeriod(params: URLSearchParams): { start: string; end: string } | null {
  const from = params.get("from");
  const to = params.get("to");
  if (from && to && isCalendarDate(from) && isCalendarDate(to) && from <= to) {
    return { start: from, end: to };
  }
  const month = params.get("periodMonth");
  return month && PERIOD_MONTH.test(month) ? monthBounds(month) : null;
}

/**
 * GET /api/charge-documents/billable?clientId=&(periodMonth=YYYY-MM | from=&to= | all=1)
 * The client's unbilled entries in the period, the monthly fees (fixed and
 * retainer) of every month it touches, and a summary of unbilled work the period leaves out.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" }, { status: 401 });
    }
    const { withTransaction } = await import("@/lib/db");
    const { searchParams } = new URL(request.url);
    const clientId = searchParams.get("clientId");
    if (!clientId) {
      return NextResponse.json({ success: false, error_code: "CLIENT_REQUIRED", message: "נא לבחור לקוח" }, { status: 400 });
    }
    const period = searchParams.get("all") === "1" ? null : parsePeriod(searchParams);

    // One transaction = one RLS bind and one pooled connection for every read.
    const { entries, outside, fees, billedFees, settings } = await withTransaction(async (client) => {
      const entries = await client.query<EntryDbRow>(
        `SELECT te.id, te.description, te.notes, te.date, te.billing_kind, te.duration,
                te.quantity, ${EFFECTIVE_RATE_SQL} AS rate, ${RETAINER_MINUTES_SQL} AS retainer_minutes, te.rate_label, te.item_ref, te.unit, te.discount_percent,
                p.name AS project_name, c.currency,
                p.billing_rounding AS project_rounding, c.billing_rounding AS client_rounding,
                up.default_billing_rounding AS profile_rounding
           FROM time_entries te
           JOIN projects p ON te.project_id = p.id
           JOIN clients  c ON p.client_id = c.id
           ${PROFILE_JOIN_SQL}
          WHERE te.user_id = $1 AND c.id = $2 AND ${UNBILLED_SQL}
            AND ($3::date IS NULL OR te.date >= $3::date)
            AND ($4::date IS NULL OR te.date <= $4::date)
          ORDER BY te.date DESC, te.created_at DESC`,
        [user.id, clientId, period?.start ?? null, period?.end ?? null]
      );
      const fees = await loadRecurringFees(client, { userId: user.id, clientId });
      const billedFees = await loadBilledFeeMonths(client, { userId: user.id, clientId });
      const settings = await client.query<{
        document_language: "he" | "en" | null; currency: string | null;
        client_terms: string | null; business_terms: string | null;
        settlement_billing_day: number | null;
      }>(
        `SELECT c.document_language, c.currency, c.settlement_billing_day, c.payment_terms AS client_terms, up.payment_terms AS business_terms
           FROM clients c LEFT JOIN user_profiles up ON up.user_id = c.user_id
          WHERE c.id = $1 AND c.user_id = $2`,
        [clientId, user.id]
      );
      const common = { entries: entries.rows, fees, billedFees, settings: settings.rows[0] ?? null };
      if (!period) return { ...common, outside: null };

      const outside = await client.query<{ count: number; amount: number; oldest: string | null }>(
        `SELECT COUNT(*)::int AS count, COALESCE(SUM(${ENTRY_AMOUNT_SQL}), 0)::float8 AS amount,
                MIN(te.date)::text AS oldest
           FROM time_entries te
           JOIN projects p ON te.project_id = p.id
           JOIN clients  c ON p.client_id = c.id
           ${PROFILE_JOIN_SQL}
          WHERE te.user_id = $1 AND c.id = $2 AND ${UNBILLED_SQL}
            AND (te.date < $3::date OR te.date > $4::date)`,
        [user.id, clientId, period.start, period.end]
      );
      return { ...common, outside: outside.rows[0] };
    });

    // The label is printed on the document, so it follows the document's language.
    const docLocale = resolveDocumentLocale(settings?.document_language ?? null, settings?.currency ?? "ILS");
    const monthlyFee = docLocale === "en" ? "monthly fee" : "חיוב חודשי";
    const retainer = docLocale === "en" ? "Monthly retainer" : "ריטיינר חודשי";

    // "Everything unbilled" also means the fee-months nobody billed yet.
    const today = appToday();
    const month = today.slice(0, 7);
    // Suggest the months a settlement covers now; a running month only near its end.
    const suggestedThrough = settledMonth(settings?.settlement_billing_day ?? Number(today.slice(8)), today);
    const charges = period
      ? recurringCharges(fees, period.start, period.end)
      : openFeeLines(fees, billedFees.billed, month);
    const computedLines = charges
      .map((line) => {
        const alreadyBilled = billedFees.billed.has(feeKey(line, line.month));
        return {
          sourceType: line.type,
          projectId: line.type === "retainer" ? undefined : line.projectId,
          periodMonth: line.month,
          label: line.type === "retainer" ? `${retainer} ${line.month}` : `${line.projectName} — ${monthlyFee} ${line.month}`,
          amount: line.amount,
          currency: line.currency,
          alreadyBilled,
          suggested: period === null && line.month <= suggestedThrough,
          possiblyBilled:
            !alreadyBilled && line.type !== "retainer" && billedFees.unknownProject.has(`${line.clientId}|${line.month}`),
        };
      });

    return NextResponse.json({
      success: true,
      data: {
        // The resolved rounding mode lets the preview bill the same minutes the
        // server will when the document is issued.
        entries: entries.map(({ project_rounding, client_rounding, profile_rounding, ...entry }) => ({
          ...entry,
          billing_rounding: resolveRounding(project_rounding, client_rounding, profile_rounding),
        })),
        computedLines,
        // What the document's due date will be unless the user picks another.
        defaultDueDate: resolveDueDate(today, settings?.client_terms, settings?.business_terms),
        outsidePeriod:
          outside && outside.count > 0
            ? { count: outside.count, amount: outside.amount, oldestDate: outside.oldest }
            : null,
      },
    });
  } catch (error) {
    logger.error("GET /api/charge-documents/billable failed:", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאה בטעינת פריטים לחיוב" }, { status: 500 });
  }
}
