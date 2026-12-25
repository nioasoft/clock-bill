import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { resolveDocumentLocale } from "@/lib/document-language";
import { EFFECTIVE_RATE_SQL, ENTRY_AMOUNT_SQL, PROFILE_JOIN_SQL, UNBILLED_SQL } from "@/lib/entry-pricing";
import { calculateFixedMonthlyCharges, monthBounds, type FixedChargeProject } from "@/lib/fixed-charges";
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
 * The client's unbilled entries in the period, the fixed monthly fees of every
 * month it touches, and a summary of unbilled work the period leaves out.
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
    const { entries, outside, projects, billed, language } = await withTransaction(async (client) => {
      const entries = await client.query<EntryDbRow>(
        `SELECT te.id, te.description, te.notes, te.date, te.billing_kind, te.duration,
                te.quantity, ${EFFECTIVE_RATE_SQL} AS rate, te.rate_label, te.item_ref, te.unit, te.discount_percent,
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
      if (!period) return { entries: entries.rows, outside: null, projects: [], billed: [], language: null };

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
      const projects = await client.query<FixedChargeProject & Record<string, unknown>>(
        `SELECT p.id AS "projectId", p.name AS "projectName", c.id AS "clientId",
                c.name AS "clientName", c.currency AS currency,
                p.fixed_monthly_fee AS "fixedMonthlyFee",
                p.fixed_monthly_start_date AS "fixedMonthlyStartDate",
                p.fixed_monthly_end_date AS "fixedMonthlyEndDate"
           FROM projects p
           JOIN clients c ON p.client_id = c.id
          WHERE p.user_id = $1 AND c.id = $2 AND p.fixed_monthly_enabled = true`,
        [user.id, clientId]
      );
      const billed = await client.query<{ project_id: string | null; period_month: string }>(
        `SELECT DISTINCT l.project_id, l.period_month
           FROM charge_document_lines l
           JOIN charge_documents d ON l.document_id = d.id
          WHERE l.user_id = $1 AND d.client_id = $2 AND d.status <> 'canceled'
            AND l.source_type = 'fixed_monthly' AND l.period_month IS NOT NULL`,
        [user.id, clientId]
      );
      const language = await client.query<{ document_language: "he" | "en" | null; currency: string | null }>(
        `SELECT document_language, currency FROM clients WHERE id = $1 AND user_id = $2`,
        [clientId, user.id]
      );
      return {
        entries: entries.rows,
        outside: outside.rows[0],
        projects: projects.rows,
        billed: billed.rows,
        language: language.rows[0] ?? null,
      };
    });

    const billedKeys = new Set(billed.filter((b) => b.project_id).map((b) => `${b.project_id}|${b.period_month}`));
    // Lines from before project_id existed whose project couldn't be recovered.
    const unknownProjectMonths = new Set(billed.filter((b) => !b.project_id).map((b) => b.period_month));
    // The label is printed on the document, so it follows the document's language.
    const docLocale = resolveDocumentLocale(language?.document_language ?? null, language?.currency ?? "ILS");
    const monthlyFee = docLocale === "en" ? "monthly fee" : "חיוב חודשי";

    const computedLines = period
      ? calculateFixedMonthlyCharges(projects, period.start, period.end).map((line) => {
          const alreadyBilled = billedKeys.has(`${line.projectId}|${line.month}`);
          return {
            sourceType: "fixed_monthly" as const,
            projectId: line.projectId,
            periodMonth: line.month,
            label: `${line.projectName} — ${monthlyFee} ${line.month}`,
            amount: line.amount,
            currency: line.currency,
            alreadyBilled,
            possiblyBilled: !alreadyBilled && unknownProjectMonths.has(line.month),
          };
        })
      : [];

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
