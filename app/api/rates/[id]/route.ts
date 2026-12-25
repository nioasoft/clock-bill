import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { parseBody } from "@/lib/api-validation";
import { changeClientRate } from "@/lib/client-rates-server";
import { createLogger } from "@/lib/logger";
import type { RateChange } from "@/lib/rate-changes";
import { rateChangeResponse } from "@/lib/rate-change-response";
import { rateFieldsSchema } from "@/lib/schemas/rates";

const logger = createLogger("api:rates:id");

type Params = { params: Promise<{ id: string }> };

async function change(userId: string, rateId: string, step: RateChange): Promise<NextResponse> {
  const { withTransaction } = await import("@/lib/db");
  const failure = await withTransaction(async (tx) => {
    const owner = await tx.query<{ client_id: string }>(
      `SELECT client_id FROM client_rates WHERE id = $1 AND user_id = $2`,
      [rateId, userId]
    );
    if (owner.rows.length === 0) return "notFound" as const;
    return changeClientRate(tx, userId, owner.rows[0].client_id, step);
  });
  return rateChangeResponse(failure);
}

/** PATCH /api/rates/[id] — edit one item or hourly rate. Logged work keeps its own price. */
export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" }, { status: 401 });
    }
    const { id } = await params;
    const parsed = await parseBody(request, rateFieldsSchema);
    if (!parsed.ok) return parsed.response;
    return await change(user.id, id, { type: "update", id, fields: parsed.data });
  } catch (error) {
    logger.error("Error updating rate:", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאה בשמירת הפריט" }, { status: 500 });
  }
}

/** DELETE /api/rates/[id] — remove one item or hourly rate. */
export async function DELETE(_request: NextRequest, { params }: Params) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" }, { status: 401 });
    }
    const { id } = await params;
    return await change(user.id, id, { type: "remove", id });
  } catch (error) {
    logger.error("Error deleting rate:", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאה במחיקת הפריט" }, { status: 500 });
  }
}
