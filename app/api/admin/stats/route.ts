import { createLogger } from "@/lib/logger";
const logger = createLogger("api:admin:stats");
/**
 * GET /api/admin/stats
 * Returns admin dashboard overview statistics
 */
import { NextResponse } from "next/server";
import { adminQuery } from "@/lib/db";
import { getAdminUser } from "@/lib/admin";
import { fillDailyCounts } from "@/lib/admin-view";
import { addDays, appDateBoundaries, APP_TIMEZONE } from "@/lib/dates";

const TREND_DAYS = 30;

export async function GET(): Promise<NextResponse> {
  try {
    const admin = await getAdminUser();
    if (!admin) {
      return NextResponse.json({ success: false, error_code: "FORBIDDEN", message: "אין הרשאה" }, { status: 403 });
    }

    // Sign-ups are stamped in UTC; count them by the Israeli calendar day, like
    // the rest of the app.
    const { today, startOfMonth } = appDateBoundaries();
    const weekStart = addDays(today, -6);
    const trendStart = addDays(today, 1 - TREND_DAYS);
    const signupDay = `(created_at AT TIME ZONE 'UTC' AT TIME ZONE '${APP_TIMEZONE}')::date`;

    // Run all queries in parallel
    const [
      totalUsersResult,
      newTodayResult,
      totalEntriesResult,
      entriesTodayResult,
      activeTimersResult,
      newWeekResult,
      newMonthResult,
      totalProjectsResult,
      registrationTrendResult,
    ] = await Promise.all([
      adminQuery<{ count: string }>('SELECT COUNT(*) as count FROM "user"'),
      adminQuery<{ count: string }>(`SELECT COUNT(*) as count FROM "user" WHERE ${signupDay} = $1`, [today]),
      adminQuery<{ count: string }>("SELECT COUNT(*) as count FROM time_entries"),
      adminQuery<{ count: string }>("SELECT COUNT(*) as count FROM time_entries WHERE date = $1", [today]),
      adminQuery<{ count: string }>(
        "SELECT COUNT(*) as count FROM time_entries WHERE start_time IS NOT NULL AND end_time IS NULL"
      ),
      adminQuery<{ count: string }>(`SELECT COUNT(*) as count FROM "user" WHERE ${signupDay} >= $1`, [weekStart]),
      adminQuery<{ count: string }>(`SELECT COUNT(*) as count FROM "user" WHERE ${signupDay} >= $1`, [startOfMonth]),
      adminQuery<{ count: string }>("SELECT COUNT(*) as count FROM projects"),
      adminQuery<{ day: string; count: string }>(
        `SELECT ${signupDay}::text as day, COUNT(*) as count
         FROM "user"
         WHERE ${signupDay} >= $1
         GROUP BY 1
         ORDER BY 1`,
        [trendStart]
      ),
    ]);

    return NextResponse.json({
      success: true,
      stats: {
        totalUsers: parseInt(totalUsersResult.rows[0].count),
        newToday: parseInt(newTodayResult.rows[0].count),
        totalEntries: parseInt(totalEntriesResult.rows[0].count),
        entriesToday: parseInt(entriesTodayResult.rows[0].count),
        activeTimers: parseInt(activeTimersResult.rows[0].count),
        newThisWeek: parseInt(newWeekResult.rows[0].count),
        newThisMonth: parseInt(newMonthResult.rows[0].count),
        totalProjects: parseInt(totalProjectsResult.rows[0].count),
        registrationTrend: fillDailyCounts(
          registrationTrendResult.rows.map((r) => ({ day: r.day, count: parseInt(r.count) })),
          today,
          TREND_DAYS
        ),
      },
    }, {
      headers: {
        'Cache-Control': 'no-store, must-revalidate'
      }
    });
  } catch (error) {
    logger.error("Admin stats error:", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאת שרת" }, { status: 500 });
  }
}
