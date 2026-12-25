import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { createLogger } from "@/lib/logger";
import { localNow } from "@/lib/push-schedule";

const logger = createLogger("api:profile:reminder-shown");

/**
 * POST /api/profile/reminder-shown
 * Updates the last_reminder_date to today in the user's timezone (same day the
 * notifications cron compares against)
 */
export async function POST() {
  let userId: string | undefined;
  try {
    // Get current user from session
    const user = await getUser();

    if (!user) {
      return NextResponse.json(
        { success: false, error_code: "UNAUTHORIZED", message: "לא מחובר" },
        { status: 401 }
      );
    }

    userId = user.id;

    const profile = await query<{ timezone: string | null }>(
      `SELECT timezone FROM user_profiles WHERE user_id = $1`,
      [user.id]
    );
    const today = localNow(profile.rows[0]?.timezone ?? null, new Date()).date;

    const result = await query<{ last_reminder_date: string }>(
      `UPDATE user_profiles
       SET last_reminder_date = $2::date, updated_at = NOW()
       WHERE user_id = $1
       RETURNING last_reminder_date`,
      [user.id, today]
    );

    return NextResponse.json({
      success: true,
      lastReminderDate: result.rows[0]?.last_reminder_date,
    });
  } catch (error) {
    logger.error("Failed to update reminder date", error, userId ? { userId } : undefined);
    return NextResponse.json(
      { success: false, error_code: "SERVER_ERROR", message: "Internal server error" },
      { status: 500 }
    );
  }
}
