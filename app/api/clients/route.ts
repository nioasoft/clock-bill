import { MAX_MONEY } from "@/lib/schemas/entries";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { appToday } from "@/lib/dates";
import { addMoney } from "@/lib/money";
import { loadOpenFeeTotals } from "@/lib/recurring-fees";
import { PAYMENT_TERMS } from "@/lib/payment-terms";
import { PERIOD_MONTH } from "@/lib/schemas/charge-documents";
import { getUser } from "@/lib/auth";
import { parseBody } from "@/lib/api-validation";
import { clientRatesSchema } from "@/lib/schemas/rates";
import { EFFECTIVE_RATE_SQL, PROFILE_JOIN_SQL, RETAINER_MINUTES_SQL } from "@/lib/entry-pricing";
import { createLogger } from "@/lib/logger";
import { summarizeClientMoney, type ClientMoneyDocument, type ClientMoneyEntry } from "@/lib/client-money-summary";

const logger = createLogger("clients:list");

/** Body schema for creating a client. Mirrors the previously inline checks. */
const createClientSchema = z.object({
  name: z
    .string({ message: "יש להזין שם לקוח" })
    .trim()
    .min(1, "יש להזין שם לקוח")
    .max(200, "שם הלקוח ארוך מדי (מקסימום 200 תווים)"),
  contactName: z.string().max(200).nullish(),
  email: z.string().max(200, "כתובת האימייל ארוכה מדי").nullish(),
  phone: z.string().max(50, "מספר הטלפון ארוך מדי").nullish(),
  address: z.string().max(500, "הכתובת ארוכה מדי (מקסימום 500 תווים)").nullish(),
  defaultRate: z
    .number()
    .min(0, "התעריף השעתי לא יכול להיות שלילי")
    .nullish(),
  currency: z.string().max(10).nullish(),
  billingRounding: z.enum(["none", "tenth_hour_up", "quarter_hour_up", "half_hour_up", "hour_up"]).nullish(),
  documentLanguage: z.enum(["he", "en"]).nullish(),
  vatMode: z.enum(["add", "exempt"]).nullish(),
  settlementBillingDay: z.number().int().min(1).max(31).nullish(),
  isRetainer: z.boolean().nullish(),
  retainerHours: z.number().min(0).max(744).nullish(),
  retainerMonthlyFee: z.number().min(0).max(MAX_MONEY).nullish(),
  overageRate: z.number().min(0).max(MAX_MONEY).nullish(),
  /** First month the retainer covers; defaults to the current one. */
  retainerStartMonth: z.string().regex(PERIOD_MONTH, "חודש לא תקין").nullish(),
  /** null = the business default. */
  paymentTerms: z.enum(PAYMENT_TERMS).nullish(),
  notes: z.string().max(5000).nullish(),
  rates: clientRatesSchema.nullish(),
});

/**
 * GET /api/clients
 * List all clients for the authenticated user
 */
export async function GET(_request: NextRequest) {
  try {
    const user = await getUser();

    if (!user) {
      return NextResponse.json(
        { success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" },
        { status: 401 }
      );
    }

    const { query } = await import("@/lib/db");

    // Keep the core client rows compact. Money is derived separately from rate
    // snapshots and charge documents so the list never labels an estimate as billed.
    const result = await query<{
      id: string;
      name: string;
      contact_name: string | null;
      email: string | null;
      phone: string | null;
      address: string | null;
      default_rate: number | null;
      currency: string | null;
      billing_rounding: string | null;
      document_language: string | null;
      vat_mode: string | null;
      settlement_billing_day: number | null;
      is_retainer: boolean | null;
      retainer_hours: number | null;
      retainer_monthly_fee: number | null;
      overage_rate: number | null;
      retainer_start_month: string | null;
      payment_terms: string | null;
      notes: string | null;
      is_active: boolean;
      created_at: string;
      total_hours: number | null;
      project_count: number;
      active_project_count: number;
    }>(
      `SELECT c.id, c.name, c.contact_name, c.email, c.phone, c.address, c.default_rate,
              c.currency, c.billing_rounding, c.document_language, c.vat_mode, c.settlement_billing_day, c.is_retainer, c.retainer_hours, c.retainer_monthly_fee, c.overage_rate, c.retainer_start_month, c.payment_terms,
              c.notes, c.is_active, c.created_at,
              COALESCE(SUM(te.duration), 0) / 60.0 as total_hours,
              COUNT(DISTINCT p.id)::int AS project_count,
              COUNT(DISTINCT p.id) FILTER (WHERE p.status = 'active')::int AS active_project_count
       FROM clients c
       LEFT JOIN projects p ON p.client_id = c.id
       LEFT JOIN time_entries te ON te.project_id = p.id
       WHERE c.user_id = $1
       GROUP BY c.id, c.name, c.contact_name, c.email, c.phone, c.address, c.default_rate,
              c.currency, c.billing_rounding, c.document_language, c.vat_mode, c.settlement_billing_day, c.is_retainer, c.retainer_hours, c.retainer_monthly_fee, c.overage_rate, c.retainer_start_month, c.payment_terms,
              c.notes, c.is_active, c.created_at
       ORDER BY c.created_at DESC
       LIMIT 5000`,
      [user.id]
    );

    const [openFees, profileResult, entryResult, documentResult] = await Promise.all([
      loadOpenFeeTotals({ query }, { userId: user.id }, appToday().slice(0, 7)),
      query<{ default_billing_rounding: string | null }>(
        "SELECT default_billing_rounding FROM user_profiles WHERE user_id = $1",
        [user.id]
      ),
      query<ClientMoneyEntry & Record<string, unknown>>(
        `SELECT c.id AS "clientId", te.id, te.description, te.notes,
                te.billing_kind AS "billingKind", te.duration, te.quantity,
                ${EFFECTIVE_RATE_SQL} AS "rate", ${RETAINER_MINUTES_SQL} AS "retainerMinutes", te.rate_label AS "rateLabel", te.item_ref AS "itemRef", te.unit,
                te.discount_percent AS "discountPercent",
                p.billing_rounding AS "projectRounding",
                c.billing_rounding AS "clientRounding"
           FROM time_entries te
           JOIN projects p ON p.id = te.project_id AND p.user_id = $1
           JOIN clients c ON c.id = p.client_id AND c.user_id = $1
           ${PROFILE_JOIN_SQL}
          WHERE te.user_id = $1
            AND te.charge_document_id IS NULL
            AND te.is_billable = TRUE
            AND te.written_off_at IS NULL`,
        [user.id]
      ),
      query<ClientMoneyDocument & Record<string, unknown>>(
        `SELECT d.client_id AS "clientId", d.currency, d.total,
                d.discount_type AS "discountType", d.discount_value AS "discountValue",
                d.vat_rate_snapshot AS "vatRate",
                COALESCE(SUM(pay.amount), 0)::float8 AS "paidSum"
           FROM charge_documents d
           JOIN clients c ON c.id = d.client_id AND c.user_id = $1
           LEFT JOIN charge_document_payments pay
             ON pay.document_id = d.id AND pay.user_id = $1
          WHERE d.user_id = $1 AND d.status <> 'canceled'
          GROUP BY d.id, d.client_id, d.currency, d.total,
                   d.discount_type, d.discount_value, d.vat_rate_snapshot`,
        [user.id]
      ),
    ]);

    const clientCurrencies = new Map(
      result.rows.map((client) => [client.id, client.currency || "ILS"])
    );
    const moneyByClient = summarizeClientMoney({
      clientCurrencies,
      profileRounding: profileResult.rows[0]?.default_billing_rounding ?? null,
      entries: entryResult.rows,
      documents: documentResult.rows,
    });

    const clients = result.rows.map((client) => ({
      id: client.id,
      name: client.name,
      contactName: client.contact_name,
      email: client.email,
      phone: client.phone,
      address: client.address,
      defaultRate: client.default_rate,
      currency: client.currency || "ILS",
      billingRounding: client.billing_rounding,
      documentLanguage: client.document_language ?? null,
      vatMode: client.vat_mode ?? null,
      settlementBillingDay: client.settlement_billing_day ?? null,
      isRetainer: client.is_retainer ?? false,
      retainerHours: client.retainer_hours,
      retainerMonthlyFee: client.retainer_monthly_fee,
      overageRate: client.overage_rate,
      retainerStartMonth: client.retainer_start_month,
      paymentTerms: client.payment_terms,
      notes: client.notes,
      isActive: client.is_active,
      createdAt: client.created_at,
      unbilledTotal: addMoney(moneyByClient.get(client.id)?.unbilled ?? 0, openFees.get(client.id) ?? 0),
      outstandingTotal: moneyByClient.get(client.id)?.outstanding ?? 0,
      paidTotal: moneyByClient.get(client.id)?.paid ?? 0,
      hasOtherCurrency: moneyByClient.get(client.id)?.hasOtherCurrency ?? false,
      totalHours: client.total_hours || 0,
      projectCount: client.project_count,
      activeProjectCount: client.active_project_count,
    }));

    const { getUserPlan } = await import("@/lib/entitlements");
    const plan = await getUserPlan(user.id);
    const activeCount = clients.filter((c) => c.isActive).length;

    const { getLockedClientIds } = await import("@/lib/plan-guard");
    const lockedClientIds = Array.from(await getLockedClientIds(user.id));

    return NextResponse.json(
      {
        success: true,
        clients,
        plan: {
          tier: plan.tier,
          // null = unlimited (Infinity isn't JSON-serializable)
          clientLimit: Number.isFinite(plan.clientLimit) ? plan.clientLimit : null,
          activeCount,
        },
        lockedClientIds,
      },
      {
        headers: {
          "Cache-Control": "no-store, must-revalidate",
        },
      }
    );
  } catch (error) {
    logger.error("Error fetching clients", error);
    return NextResponse.json(
      { success: false, error_code: "SERVER_ERROR", message: "שגיאה בטעינת הלקוחות" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/clients
 * Create a new client
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getUser();

    if (!user) {
      return NextResponse.json(
        { success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" },
        { status: 401 }
      );
    }

    // Read the plan tier up front; the active-client cap is enforced ATOMICALLY
    // inside the transaction below (per-user advisory lock) to close a TOCTOU race
    // where two concurrent creates could both pass a non-atomic pre-check.
    const { getUserPlan } = await import("@/lib/entitlements");
    const { canAddClient } = await import("@/lib/plans");
    const plan = await getUserPlan(user.id);

    const parsed = await parseBody(request, createClientSchema);
    if (!parsed.ok) return parsed.response;
    const { name, contactName, email, phone, address, defaultRate, currency, billingRounding, documentLanguage, vatMode, settlementBillingDay, isRetainer, retainerHours, retainerMonthlyFee, overageRate, retainerStartMonth, paymentTerms, notes, rates } = parsed.data;
    if (isRetainer && !((retainerMonthlyFee ?? 0) > 0)) {
      return NextResponse.json(
        { success: false, error_code: "RETAINER_FEE_REQUIRED", message: "ללקוח בריטיינר יש להזין סכום חודשי גדול מ-0" },
        { status: 400 }
      );
    }

    const { query, withTransaction } = await import("@/lib/db");

    // default_rate stays in sync with the default hourly rate (legacy fallback).
    const ratesList = rates ?? [];
    const defaultHourly =
      ratesList.find((r) => r.kind === "hourly" && r.isDefault) ??
      ratesList.find((r) => r.kind === "hourly");
    const effectiveDefaultRate = defaultHourly ? defaultHourly.rate : (defaultRate ?? null);

    // Seed currency from the user's base when the client didn't specify one.
    const profileRow = await query<{ default_currency: string | null }>(
      `SELECT default_currency FROM user_profiles WHERE user_id = $1`,
      [user.id]
    );
    const baseCurrency = profileRow.rows[0]?.default_currency || "ILS";

    // Insert client + rates atomically (RLS GUC bound by withTransaction).
    const result = await withTransaction(async (db) => {
      // Serialize concurrent create/reactivate calls FOR THIS USER on a per-user
      // advisory lock so the COUNT below always sees the prior txn's committed state
      // (different users use different keys and never block each other).
      await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`clients:${user.id}`]);

      const countRes = await db.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM clients WHERE user_id = $1 AND is_active = TRUE",
        [user.id]
      );
      const activeCount = parseInt(countRes.rows[0]?.count ?? "0", 10);
      if (!canAddClient(plan.tier, activeCount)) {
        return { overLimit: true as const };
      }

      const clientResult = await db.query<{
        id: string;
        name: string;
        contact_name: string | null;
        email: string | null;
        phone: string | null;
        address: string | null;
        default_rate: number | null;
        currency: string | null;
        billing_rounding: string | null;
        document_language: string | null;
        vat_mode: string | null;
        settlement_billing_day: number | null;
        is_retainer: boolean | null;
        retainer_hours: number | null;
        retainer_monthly_fee: number | null;
        overage_rate: number | null;
        retainer_start_month: string | null;
        payment_terms: string | null;
        notes: string | null;
        is_active: boolean;
        created_at: string;
      }>(
        `INSERT INTO clients (id, user_id, name, contact_name, email, phone, address, default_rate, currency, billing_rounding, document_language, vat_mode, settlement_billing_day, is_retainer, retainer_hours, retainer_monthly_fee, overage_rate, retainer_start_month, payment_terms, notes, is_active)
         VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, TRUE)
         RETURNING id, name, contact_name, email, phone, address, default_rate, currency, billing_rounding, document_language, vat_mode, settlement_billing_day, is_retainer, retainer_hours, retainer_monthly_fee, overage_rate, retainer_start_month, payment_terms, notes, is_active, created_at`,
        [
          user.id,
          name.trim(),
          contactName?.trim() || null,
          email?.trim() || null,
          phone?.trim() || null,
          address?.trim() || null,
          effectiveDefaultRate,
          currency || baseCurrency,
          billingRounding ?? null,
          documentLanguage ?? null,
          vatMode ?? null,
          settlementBillingDay ?? null,
          isRetainer ?? false,
          retainerHours || null,
          retainerMonthlyFee || null,
          overageRate || null,
          isRetainer ? retainerStartMonth ?? appToday().slice(0, 7) : null,
          paymentTerms ?? null,
          notes?.trim() || null,
        ]
      );
      const row = clientResult.rows[0];

      if (ratesList.length > 0) {
        // Single multi-row INSERT (one round-trip) instead of N per-rate inserts.
        await db.query(
          `INSERT INTO client_rates (id, user_id, client_id, kind, name, rate, is_default, unit, project_id)
           SELECT gen_random_uuid()::text, $1, $2, kind, name, rate, is_default, unit, project_id
           FROM unnest($3::text[], $4::text[], $5::numeric[], $6::boolean[], $7::text[], $8::text[])
             AS r(kind, name, rate, is_default, unit, project_id)`,
          [
            user.id,
            row.id,
            ratesList.map((r) => r.kind),
            ratesList.map((r) => r.name.trim()),
            ratesList.map((r) => r.rate),
            ratesList.map((r) => (r.kind === "hourly" ? r.isDefault : false)),
            ratesList.map((r) => (r.kind === "item" ? r.unit ?? null : null)),
            ratesList.map((r) => r.projectId ?? null),
          ]
        );
      }
      return { overLimit: false as const, client: row };
    });

    if (result.overLimit) {
      return NextResponse.json(
        {
          success: false,
          error_code: "PLAN_LIMIT_REACHED",
          message: "הגעת למגבלת הלקוחות בתוכנית שלך. שדרגו כדי להוסיף לקוחות נוספים.",
        },
        { status: 402 }
      );
    }

    const client = result.client;

    return NextResponse.json({
      success: true,
      client: {
        id: client.id,
        name: client.name,
        contactName: client.contact_name,
        email: client.email,
        phone: client.phone,
        address: client.address,
        defaultRate: client.default_rate,
        currency: client.currency || "ILS",
        billingRounding: client.billing_rounding,
        documentLanguage: client.document_language ?? null,
        vatMode: client.vat_mode ?? null,
        settlementBillingDay: client.settlement_billing_day ?? null,
        isRetainer: client.is_retainer ?? false,
        retainerHours: client.retainer_hours,
        retainerMonthlyFee: client.retainer_monthly_fee,
        overageRate: client.overage_rate,
        retainerStartMonth: client.retainer_start_month,
        paymentTerms: client.payment_terms,
        notes: client.notes,
        isActive: client.is_active,
        createdAt: client.created_at,
      },
    });
  } catch (error) {
    logger.error("Error creating client", error);
    return NextResponse.json(
      { success: false, error_code: "SERVER_ERROR", message: "שגיאה ביצירת הלקוח" },
      { status: 500 }
    );
  }
}
