import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { parseBody } from "@/lib/api-validation";
import { changeClientRate } from "@/lib/client-rates-server";
import { createLogger } from "@/lib/logger";
import { rateChangeResponse } from "@/lib/rate-change-response";
import { newRateSchema, type CatalogRate } from "@/lib/schemas/rates";

const logger = createLogger("api:rates");
const MAX_ROWS = 5000;

/** GET /api/rates — every item and hourly rate of the user, across clients. */
export async function GET() {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" }, { status: 401 });
    }
    const { query } = await import("@/lib/db");
    const result = await query<{ [K in keyof CatalogRate]: CatalogRate[K] }>(
      `SELECT r.id, r.kind, r.name, r.rate, r.is_default AS "isDefault", r.unit, r.project_id AS "projectId",
              p.name AS "projectName", c.id AS "clientId", c.name AS "clientName",
              c.is_active AS "clientActive", COALESCE(c.currency, 'ILS') AS currency
         FROM client_rates r
         JOIN clients c ON c.id = r.client_id AND c.user_id = r.user_id
         LEFT JOIN projects p ON p.id = r.project_id AND p.user_id = r.user_id
        WHERE r.user_id = $1
        ORDER BY c.name, c.id, r.kind DESC, r.is_default DESC, r.name, r.id
        LIMIT ${MAX_ROWS}`,
      [user.id]
    );
    return NextResponse.json(
      { success: true, data: result.rows },
      { headers: { "Cache-Control": "no-store, must-revalidate" } }
    );
  } catch (error) {
    logger.error("Error listing rates:", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאה בטעינת התעריפים" }, { status: 500 });
  }
}

/** POST /api/rates — add one item or hourly rate to a client. */
export async function POST(request: NextRequest) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" }, { status: 401 });
    }
    const parsed = await parseBody(request, newRateSchema);
    if (!parsed.ok) return parsed.response;
    const { clientId, ...rate } = parsed.data;

    const { withTransaction } = await import("@/lib/db");
    return rateChangeResponse(await withTransaction((tx) => changeClientRate(tx, user.id, clientId, { type: "add", rate })));
  } catch (error) {
    logger.error("Error adding rate:", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאה בשמירת הפריט" }, { status: 500 });
  }
}
