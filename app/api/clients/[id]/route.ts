import { MAX_MONEY } from "@/lib/schemas/entries";
import { createLogger } from "@/lib/logger";
const logger = createLogger("api:clients:id");
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { appToday } from "@/lib/dates";
import { feePausesAfterReopenSql } from "@/lib/recurring-fees";
import { PAYMENT_TERMS } from "@/lib/payment-terms";
import { PERIOD_MONTH } from "@/lib/schemas/charge-documents";
import { getUser } from "@/lib/auth";
import { parseBody } from "@/lib/api-validation";
import { clientRatesSchema } from "@/lib/schemas/rates";
import { saveClientRates } from "@/lib/client-rates-server";

/** Body schema for updating a client. Mirrors the previously inline checks. */
const updateClientSchema = z.object({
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
  settlementBillingDay: z.number().int().min(1).max(31).nullable().optional(),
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
 * GET /api/clients/[id]
 * Get a single client by ID
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getUser();

    if (!user) {
      return NextResponse.json(
        { success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" },
        { status: 401 }
      );
    }

    const { query } = await import("@/lib/db");
    const { id: clientId } = await params;

    // Get client (+ verify ownership) and rates in parallel — both key off
    // clientId + user.id, so they're independent. A non-owned id just returns
    // empty rows for both; the 404 below is driven by the client result.
    const [result, ratesResult] = await Promise.all([
      query<{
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
        `SELECT id, name, contact_name, email, phone, address, default_rate,
                currency, billing_rounding, document_language, vat_mode, settlement_billing_day, is_retainer, retainer_hours, retainer_monthly_fee, overage_rate, retainer_start_month, payment_terms,
                notes, is_active, created_at
         FROM clients
         WHERE id = $1 AND user_id = $2`,
        [clientId, user.id]
      ),
      query<{
        id: string; kind: string; name: string; rate: number; is_default: boolean; unit: string | null; project_id: string | null;
      }>(
        `SELECT id, kind, name, rate, is_default, unit, project_id
         FROM client_rates WHERE client_id = $1 AND user_id = $2
         ORDER BY kind, is_default DESC, name`,
        [clientId, user.id]
      ),
    ]);

    if (result.rows.length === 0) {
      return NextResponse.json(
        { success: false, error_code: "CLIENT_NOT_FOUND", message: "הלקוח לא נמצא" },
        { status: 404 }
      );
    }

    const client = result.rows[0];

    const rates = ratesResult.rows.map((r) => ({
      id: r.id, kind: r.kind as "hourly" | "item", name: r.name, rate: r.rate, isDefault: r.is_default, unit: r.unit, projectId: r.project_id,
    }));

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
        rates,
      },
    }, {
      headers: {
        'Cache-Control': 'no-store, must-revalidate'
      }
    });
  } catch (error) {
    logger.error("Error fetching client:", error);
    return NextResponse.json(
      { success: false, error_code: "SERVER_ERROR", message: "שגיאה בטעינת הלקוח" },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/clients/[id]
 * Update an existing client
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getUser();

    if (!user) {
      return NextResponse.json(
        { success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" },
        { status: 401 }
      );
    }

    const parsed = await parseBody(request, updateClientSchema);
    if (!parsed.ok) return parsed.response;
    const { name, contactName, email, phone, address, defaultRate, currency, billingRounding, documentLanguage, vatMode, settlementBillingDay, isRetainer, retainerHours, retainerMonthlyFee, overageRate, retainerStartMonth, paymentTerms, notes, rates } = parsed.data;
    if (isRetainer && !((retainerMonthlyFee ?? 0) > 0)) {
      return NextResponse.json(
        { success: false, error_code: "RETAINER_FEE_REQUIRED", message: "ללקוח בריטיינר יש להזין סכום חודשי גדול מ-0" },
        { status: 400 }
      );
    }
    const { id: clientId } = await params;

    const { withTransaction } = await import("@/lib/db");

    // rates === undefined (key absent) => caller didn't manage rates; leave them
    // untouched (the [id] detail form PUTs without rates). An explicit [] wipes them.
    const ratesList = rates ?? null;
    const defaultHourly =
      ratesList?.find((r) => r.kind === "hourly" && r.isDefault) ??
      ratesList?.find((r) => r.kind === "hourly");
    // Sync default_rate to the default hourly rate when one is present. When the
    // caller sends rates but no hourly rate (e.g. items-only), pass null and let
    // the COALESCE below PRESERVE the existing default_rate (don't zero it). When
    // the caller didn't manage rates (detail form), use its submitted defaultRate.
    const effectiveDefaultRate = ratesList !== null
      ? (defaultHourly ? defaultHourly.rate : null)
      : (defaultRate ?? null);

    type ClientRow = {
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
    };
    type RateRow = { id: string; kind: string; name: string; rate: number; is_default: boolean; unit: string | null; project_id: string | null };

    // Update client + replace rates + re-read both, all in ONE transaction
    // (single connection, single begin/commit; still scoped by user_id; RLS bound).
    const txResult = await withTransaction(async (db) => {
      // Verify ownership first, then plan-lock check, before the write.
      const ownsCheck = await db.query<{ id: string }>(
        `SELECT id FROM clients WHERE id = $1 AND user_id = $2`,
        [clientId, user.id]
      );
      if (ownsCheck.rows.length === 0) return { notFound: true as const };

      const { getLockedClientIds } = await import("@/lib/plan-guard");
      if ((await getLockedClientIds(user.id, db)).has(clientId)) return { planLocked: true as const };

      // document_language and vat_mode use direct assignment (NOT COALESCE): an
      // explicit null clears them back to Auto / inherit. Callers (the client edit
      // forms) MUST always include both in the PUT body — omitting one nulls it.
      const updateResult = await db.query<ClientRow>(
        `UPDATE clients
         SET name = $1, contact_name = $2, email = $3, phone = $4, address = $5, default_rate = COALESCE($6, default_rate),
             currency = $7, is_retainer = $8, retainer_hours = $9, retainer_monthly_fee = $10, overage_rate = $11,
             notes = $12, billing_rounding = CASE WHEN $19 THEN $13 ELSE billing_rounding END, document_language = $14, vat_mode = $15,
             settlement_billing_day = $16,
             -- Omitted start = keep the stored one; a retainer switched on (again) starts this month.
             retainer_start_month = CASE WHEN $8
               THEN COALESCE($20, CASE WHEN is_retainer THEN retainer_start_month END, $21) ELSE retainer_start_month END,
             payment_terms = CASE WHEN $22 THEN $23 ELSE payment_terms END
         WHERE id = $17 AND user_id = $18
         RETURNING id, name, contact_name, email, phone, address, default_rate,
                   currency, billing_rounding, document_language, vat_mode, settlement_billing_day, is_retainer, retainer_hours, retainer_monthly_fee, overage_rate, retainer_start_month, payment_terms,
                   notes, is_active, created_at`,
        [
          name.trim(),
          contactName?.trim() || null,
          email?.trim() || null,
          phone?.trim() || null,
          address?.trim() || null,
          effectiveDefaultRate,
          currency || "ILS",
          isRetainer ?? false,
          retainerHours || null,
          retainerMonthlyFee || null,
          overageRate || null,
          notes?.trim() || null,
          billingRounding ?? null,
          documentLanguage ?? null,
          vatMode ?? null,
          settlementBillingDay ?? null,
          clientId,
          user.id,
          // Omitted = keep; explicit null = back to the profile default.
          billingRounding !== undefined,
          retainerStartMonth ?? null,
          appToday().slice(0, 7),
          paymentTerms !== undefined,
          paymentTerms ?? null,
        ]
      );

      // 404 driven by the UPDATE's RETURNING (no separate EXISTS round-trip).
      if (updateResult.rows.length === 0) {
        return { notFound: true as const };
      }

      if (ratesList !== null) {
        // Project-scoped rates must point at a project of THIS client (an id
        // from another client/user would silently never be offered — reject it).
        const scopedIds = [...new Set(ratesList.map((r) => r.projectId).filter((p): p is string => Boolean(p)))];
        if (scopedIds.length > 0) {
          const owned = await db.query<{ id: string }>(
            `SELECT id FROM projects WHERE client_id = $1 AND user_id = $2 AND id = ANY($3::text[])`,
            [clientId, user.id, scopedIds]
          );
          if (owned.rows.length !== scopedIds.length) {
            return { invalidProject: true as const };
          }
        }

        await saveClientRates(db, user.id, clientId, ratesList);
      }

      // Re-read rates inside the same transaction (reuses the one connection).
      const ratesResult = await db.query<RateRow>(
        `SELECT id, kind, name, rate, is_default, unit, project_id
         FROM client_rates WHERE client_id = $1 AND user_id = $2
         ORDER BY kind, is_default DESC, name`,
        [clientId, user.id]
      );

      return { notFound: false as const, client: updateResult.rows[0], rateRows: ratesResult.rows };
    });

    if ("invalidProject" in txResult) {
      return NextResponse.json(
        { success: false, error_code: "INVALID_RATE_PROJECT", message: "תעריף משויך לפרויקט שאינו של הלקוח" },
        { status: 400 }
      );
    }

    const { isPlanLockedSentinel, lockedClientResponse } = await import("@/lib/plan-guard");
    if (isPlanLockedSentinel(txResult)) return lockedClientResponse();

    if (txResult.notFound) {
      return NextResponse.json(
        { success: false, error_code: "CLIENT_NOT_FOUND", message: "הלקוח לא נמצא" },
        { status: 404 }
      );
    }

    const client = txResult.client;
    const updatedRates = txResult.rateRows.map((r) => ({
      id: r.id, kind: r.kind as "hourly" | "item", name: r.name, rate: r.rate, isDefault: r.is_default, unit: r.unit, projectId: r.project_id,
    }));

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
        rates: updatedRates,
      },
    });
  } catch (error) {
    logger.error("Error updating client:", error);
    return NextResponse.json(
      { success: false, error_code: "SERVER_ERROR", message: "שגיאה בעדכון הלקוח" },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/clients/[id]
 * Restore (reactivate) an archived client
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getUser();

    if (!user) {
      return NextResponse.json(
        { success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" },
        { status: 401 }
      );
    }

    // Reactivating a client consumes a slot. Read the plan tier up front; the cap
    // is enforced ATOMICALLY inside the transaction below (per-user advisory lock)
    // to close a TOCTOU race where concurrent reactivations could exceed the cap.
    const { getUserPlan } = await import("@/lib/entitlements");
    const { canAddClient } = await import("@/lib/plans");
    const plan = await getUserPlan(user.id);

    const { withTransaction } = await import("@/lib/db");
    const { id: clientId } = await params;

    type RestoredClientRow = {
      id: string;
      name: string;
      contact_name: string | null;
      email: string | null;
      phone: string | null;
      address: string | null;
      default_rate: number | null;
      notes: string | null;
      is_active: boolean;
      created_at: string;
    };

    const result = await withTransaction(async (db) => {
      // Serialize concurrent create/reactivate calls FOR THIS USER on a per-user
      // advisory lock so the COUNT below always sees the prior txn's committed state.
      await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`clients:${user.id}`]);

      const countRes = await db.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM clients WHERE user_id = $1 AND is_active = TRUE",
        [user.id]
      );
      const activeCount = parseInt(countRes.rows[0]?.count ?? "0", 10);
      if (!canAddClient(plan.tier, activeCount)) {
        return { overLimit: true as const };
      }

      // Restore - set is_active to TRUE; RETURNING the needed cols collapses the
      // update + existence check + re-read into one round-trip.
      const clientResult = await db.query<RestoredClientRow>(
        `UPDATE clients
         SET is_active = TRUE, fee_pauses = ${feePausesAfterReopenSql("$3")}, closed_at = NULL
         WHERE id = $1 AND user_id = $2
         RETURNING id, name, contact_name, email, phone, address, default_rate, notes, is_active, created_at`,
        [clientId, user.id, appToday()]
      );

      return { overLimit: false as const, client: clientResult.rows[0] as RestoredClientRow | undefined };
    });

    if (result.overLimit) {
      return NextResponse.json(
        {
          success: false,
          error_code: "PLAN_LIMIT_REACHED",
          message: "הגעת למגבלת הלקוחות בתוכנית שלך. שדרגו כדי לשחזר לקוח זה.",
        },
        { status: 402 }
      );
    }

    if (!result.client) {
      return NextResponse.json(
        { success: false, error_code: "CLIENT_NOT_FOUND", message: "הלקוח לא נמצא" },
        { status: 404 }
      );
    }

    const client = result.client;

    return NextResponse.json({
      success: true,
      message: "הלקוח שוחזר בהצלחה",
      client: {
        id: client.id,
        name: client.name,
        contactName: client.contact_name,
        email: client.email,
        phone: client.phone,
        address: client.address,
        defaultRate: client.default_rate,
        notes: client.notes,
        isActive: client.is_active,
        createdAt: client.created_at,
      },
    });
  } catch (error) {
    logger.error("Error restoring client:", error);
    return NextResponse.json(
      { success: false, error_code: "SERVER_ERROR", message: "שגיאה בשחזור הלקוח" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/clients/[id]
 * Delete (deactivate) a client
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getUser();

    if (!user) {
      return NextResponse.json(
        { success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" },
        { status: 401 }
      );
    }

    const { query } = await import("@/lib/db");
    const { id: clientId } = await params;

    // Soft delete - set is_active to FALSE; RETURNING id collapses the update +
    // existence check into one round-trip (404 when no row matched).
    const deleteResult = await query<{ id: string }>(
      `UPDATE clients
       SET is_active = FALSE, closed_at = COALESCE(closed_at, $3::date)
       WHERE id = $1 AND user_id = $2
       RETURNING id`,
      [clientId, user.id, appToday()]
    );

    if (deleteResult.rows.length === 0) {
      return NextResponse.json(
        { success: false, error_code: "CLIENT_NOT_FOUND", message: "הלקוח לא נמצא" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "הלקוח נמחק בהצלחה",
    });
  } catch (error) {
    logger.error("Error deleting client:", error);
    return NextResponse.json(
      { success: false, error_code: "SERVER_ERROR", message: "שגיאה במחיקת הלקוח" },
      { status: 500 }
    );
  }
}
