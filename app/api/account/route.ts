import { NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { createLogger } from "@/lib/logger";
import { deleteFile } from "@/lib/storage";
import { deleteUserDatabaseRows } from "@/lib/user-data-lifecycle";
import { getPolar } from "@/lib/polar";
import { cancelPolarBilling, PolarCancellationError, POLAR_CANCELLATION_MESSAGE } from "@/lib/auth/polar-customer";

const logger = createLogger("account:delete");

/**
 * DELETE /api/account
 *
 * Permanently and irreversibly deletes the authenticated user's tenant-owned
 * application data and Better Auth identity (the "delete my data" right — חוק
 * הגנת הפרטיות / GDPR). Database deletion is transactional: app data first
 * (children → parents to satisfy FKs), then account → session → user.
 */
export async function DELETE() {
  let userId: string | undefined;
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ success: false, message: "לא מחובר" }, { status: 401 });
    }
    userId = user.id;
    const uid = user.id;

    const profile = await query<{
      logo_url: string | null;
      signature_url: string | null;
      polar_subscription_id: string | null;
      subscription_status: string | null;
    }>(
      `SELECT logo_url, signature_url, polar_subscription_id, subscription_status
         FROM user_profiles WHERE user_id = $1`,
      [uid]
    );
    const row = profile.rows[0];

    // Billing first: once the rows are gone nothing links the charge to a user.
    await cancelPolarBilling(
      uid,
      row ? { subscriptionId: row.polar_subscription_id, status: row.subscription_status } : null,
      getPolar
    );

    // Storage is outside the database transaction. Delete the public objects
    // first and fail closed: a successful response must not leave a logo or
    // signature behind after the profile row (and its URLs) is gone.
    const files = [row?.logo_url, row?.signature_url].filter(
      (url): url is string => Boolean(url)
    );
    await Promise.all(files.map((url) => deleteFile(url)));

    await withTransaction(async (client) => {
      await deleteUserDatabaseRows(client, uid);
    });

    logger.info("Account permanently deleted", { userId: uid });
    return NextResponse.json({ success: true, message: "החשבון נמחק לצמיתות" });
  } catch (error) {
    if (error instanceof PolarCancellationError) {
      return NextResponse.json({ success: false, message: POLAR_CANCELLATION_MESSAGE }, { status: 502 });
    }
    logger.error("Failed to delete account", error, userId ? { userId } : undefined);
    return NextResponse.json(
      { success: false, message: "שגיאה במחיקת החשבון" },
      { status: 500 }
    );
  }
}
