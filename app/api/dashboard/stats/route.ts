import { createLogger } from "@/lib/logger";
const logger = createLogger("api:dashboard:stats");
import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { calculateFixedMonthlyCharges } from "@/lib/fixed-charges";
import { addDays, appDateBoundaries } from "@/lib/dates";
import { addMoney } from "@/lib/money";
import { formatCurrency } from "@/lib/currency";
import { CHARGEABLE_SQL, ENTRY_AMOUNT_SQL, PROFILE_JOIN_SQL } from "@/lib/entry-pricing";
import { REVENUE_ROWS_SQL, revenueByCurrency, type RevenueFigure, type RevenueRow } from "@/lib/dashboard-revenue";
import { normalizeDashboardConfig } from "@/lib/dashboard-widgets";

/**
 * GET /api/dashboard/stats
 * Returns dashboard statistics for the authenticated user
 */
export async function GET(_request: NextRequest) {
  try {
    // Get authenticated user
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ success: false, message: "לא מחובר" }, { status: 401 });
    }

    const userId = user.id;

    // Get current date info — all boundaries computed in the app timezone
    // (Asia/Jerusalem) so "today"/"week"/"month" match the user's calendar.
    const now = new Date();
    const {
      today,
      startOfWeek: startOfWeekStr,
      startOfMonth: startOfMonthStr,
      endOfMonth: endOfMonthStr,
    } = appDateBoundaries(now);

    // Get upcoming deadlines date range
    const thirtyDaysStr = addDays(today, 30);

    // Run all independent queries in parallel. Several have been merged to cut
    // DB round-trips (same response shape):
    //  - the three time-period sums → one FILTER aggregate (one index scan)
    //  - clients + projects counts → one row of scalar subqueries
    //  - the user's default currency rides along on the earnings query
    const [
      timeSumsResult,
      countsResult,
      earningsResult,
      recentEntriesResult,
      upcomingDeadlinesResult,
      fixedProjectsResult,
      monthlyEarningsResult,
      projectHoursResult,
    ] = await Promise.all([
      query<{ today: string; week: string; month: string }>(
        `SELECT
            COALESCE(SUM(duration) FILTER (WHERE date = $2), 0) AS today,
            COALESCE(SUM(duration) FILTER (WHERE date >= $3), 0) AS week,
            COALESCE(SUM(duration) FILTER (WHERE date >= $4), 0) AS month
         FROM time_entries
         WHERE user_id = $1 AND date >= LEAST($3::date, $4::date)`,
        [userId, today, startOfWeekStr, startOfMonthStr]
      ),
      query<{ clients: string; projects: string }>(
        `SELECT
            (SELECT COUNT(*) FROM clients  WHERE user_id = $1 AND is_active = TRUE)   AS clients,
            (SELECT COUNT(*) FROM projects WHERE user_id = $1 AND status = 'active')  AS projects`,
        [userId]
      ),
      // One row: the profile settings plus revenue per currency and kind.
      query<{
        default_currency: string | null;
        locale: string | null;
        dashboard_config: unknown;
        revenue: RevenueRow[];
      }>(
        `SELECT
           (SELECT default_currency FROM user_profiles WHERE user_id = $1) AS default_currency,
           (SELECT locale FROM user_profiles WHERE user_id = $1) AS locale,
           (SELECT dashboard_config FROM user_profiles WHERE user_id = $1) AS dashboard_config,
           ${REVENUE_ROWS_SQL} AS revenue`,
        [userId, startOfMonthStr, today, startOfWeekStr]
      ),
      query<{
        id: string;
        description: string;
        date: string;
        duration: number;
        project_id: string;
        billing_kind: string;
        amount: number;
        currency: string;
      }>(
        // Running timers (end_time NULL) are excluded — they'd show as 0:00.
        // `amount` is what the line will be billed at, in the client's currency;
        // 0 for non-billable and written-off work.
        `SELECT te.id, te.description, te.date, te.duration, te.project_id, te.billing_kind,
                COALESCE(c.currency, 'ILS') AS currency,
                (CASE WHEN ${CHARGEABLE_SQL} THEN ${ENTRY_AMOUNT_SQL} ELSE 0 END)::float8 AS amount
         FROM time_entries te
         JOIN projects p ON te.project_id = p.id
         JOIN clients c ON p.client_id = c.id
         ${PROFILE_JOIN_SQL}
         WHERE te.user_id = $1
           AND NOT (te.start_time IS NOT NULL AND te.end_time IS NULL)
         ORDER BY te.date DESC, te.created_at DESC
         LIMIT 5`,
        [userId]
      ),
      query<{
        id: string;
        name: string;
        end_date: string;
        client_id: string;
        client_name: string;
        status: string;
      }>(
        `SELECT p.id, p.name, p.end_date, p.client_id, c.name as client_name, p.status
         FROM projects p
         JOIN clients c ON p.client_id = c.id
         WHERE p.user_id = $1
           AND p.end_date IS NOT NULL
           AND p.end_date >= $2
           AND p.end_date <= $3
           AND p.status != 'completed'
         ORDER BY p.end_date ASC
         LIMIT 10`,
        [userId, today, thirtyDaysStr]
      ),
      query<{
        project_id: string;
        project_name: string;
        client_id: string;
        client_name: string;
        currency: string;
        fixed_monthly_fee: number;
        fixed_monthly_start_date: string | null;
        fixed_monthly_end_date: string | null;
        client_active: boolean;
      }>(
        `SELECT
          p.id as project_id,
          p.name as project_name,
          c.id as client_id,
          c.name as client_name,
          c.currency,
          p.fixed_monthly_fee,
          -- No start date = since the project was created; the chart must not
          -- invent a year of income for a project opened this month.
          COALESCE(p.fixed_monthly_start_date, p.created_at::date) AS fixed_monthly_start_date,
          p.fixed_monthly_end_date,
          c.is_active AS client_active
         FROM projects p
         JOIN clients c ON p.client_id = c.id
         WHERE p.user_id = $1
           AND p.fixed_monthly_enabled = TRUE
           AND COALESCE(p.fixed_monthly_fee, 0) > 0`,
        [userId]
      ),
      // Monthly earnings for the chart (last 12 months) — folded in from the old
      // /api/dashboard/earnings-chart endpoint so the dashboard loads in one call.
      query<{ month: string; total: number }>(
        // Default currency only: one axis can't mix currencies.
        `SELECT TO_CHAR(te.date, 'YYYY-MM') AS month,
                COALESCE(SUM(${ENTRY_AMOUNT_SQL}), 0)::float8 AS total
         FROM time_entries te
         JOIN projects p ON te.project_id = p.id
         JOIN clients c ON p.client_id = c.id
         ${PROFILE_JOIN_SQL}
         WHERE te.user_id = $1
           AND ${CHARGEABLE_SQL}
           AND COALESCE(c.currency, 'ILS') = COALESCE(up.default_currency, 'ILS')
           AND te.date >= ($2::date - INTERVAL '11 months')
         GROUP BY 1
         ORDER BY 1`,
        // Window anchored to the app-timezone month start, not CURRENT_DATE — that
        // reads the DB session clock (Neon = UTC) and would disagree with every
        // other boundary in this handler on the 1st of the month before 03:00.
        [userId, startOfMonthStr]
      ),
      // Hours by project this month (folded in from /api/dashboard/project-hours).
      query<{ project_id: string; project_name: string; total_minutes: string }>(
        `SELECT
           p.id as project_id,
           p.name as project_name,
           COALESCE(SUM(te.duration), 0) as total_minutes
         FROM projects p
         LEFT JOIN time_entries te ON te.project_id = p.id
           AND te.user_id = $1
           AND te.date >= $2
         WHERE p.user_id = $1
           AND p.status = 'active'
         GROUP BY p.id, p.name
         ORDER BY total_minutes DESC`,
        [userId, startOfMonthStr]
      ),
    ]);

    // The whole 12-month chart window; the last month also feeds the cards.
    const [year, month] = startOfMonthStr.split("-").map(Number);
    const chartStart = new Date(Date.UTC(year, month - 12, 1)).toISOString().slice(0, 10);
    const fixedCharges = calculateFixedMonthlyCharges(
      fixedProjectsResult.rows.map((p) => ({
        projectId: p.project_id,
        projectName: p.project_name,
        clientId: p.client_id,
        clientName: p.client_name,
        currency: p.currency || "ILS",
        fixedMonthlyFee: p.fixed_monthly_fee,
        fixedMonthlyStartDate: p.fixed_monthly_start_date,
        fixedMonthlyEndDate: p.fixed_monthly_end_date,
      })),
      chartStart,
      endOfMonthStr
    );

    const userCurrency = earningsResult.rows[0]?.default_currency || 'ILS';

    // Format duration as hours (convert from minutes)
    const formatHours = (minutes: number) => {
      const hours = Math.floor(minutes / 60);
      const mins = minutes % 60;
      return `${hours}:${mins.toString().padStart(2, '0')}`;
    };

    const locale = earningsResult.rows[0]?.locale === "en" ? "en" : "he";
    const money = (amount: number, currency: string = userCurrency) => ({
      amount,
      formatted: formatCurrency(amount, currency, locale),
    });
    const figure = (f: RevenueFigure) => ({
      ...money(f.total),
      byHours: money(f.hours),
      byItems: money(f.items),
    });

    const fixedThisMonth: Record<string, number> = {};
    const earningsByMonth = new Map(monthlyEarningsResult.rows.map((r) => [r.month, r.total]));
    // "Deleting" a client only deactivates it, so its fees must stop accruing here.
    const inactiveProjects = new Set(
      fixedProjectsResult.rows.filter((p) => p.client_active === false).map((p) => p.project_id)
    );
    const thisMonth = startOfMonthStr.slice(0, 7);
    for (const line of fixedCharges) {
      if (line.month === thisMonth && inactiveProjects.has(line.projectId)) continue;
      if (line.month === thisMonth) {
        fixedThisMonth[line.currency] = addMoney(fixedThisMonth[line.currency] ?? 0, line.amount);
      }
      if (line.currency === userCurrency) {
        earningsByMonth.set(line.month, addMoney(earningsByMonth.get(line.month) ?? 0, line.amount));
      }
    }

    const revenue = revenueByCurrency(earningsResult.rows[0]?.revenue ?? [], fixedThisMonth, userCurrency);
    const main = revenue.get(userCurrency)!;
    const otherCurrencies = [...revenue]
      .filter(([currency]) => currency !== userCurrency)
      .map(([currency, r]) => ({
        currency,
        today: money(r.today.total, currency),
        week: money(r.week.total, currency),
        month: money(r.month.total, currency),
      }));

    // Validate/normalize the stored layout server-side — never trust the blob.
    const dashboardConfig = normalizeDashboardConfig(earningsResult.rows[0]?.dashboard_config ?? null);

    return NextResponse.json({
      success: true,
      // Normalized customizable-dashboard layout (which cards/sections show, in
      // what order). NULL stored config → the default layout.
      dashboardConfig,
      stats: {
        today: {
          hours: parseFloat(timeSumsResult.rows[0]?.today || '0') / 60,
          formatted: formatHours(parseFloat(timeSumsResult.rows[0]?.today || '0')),
          revenue: figure(main.today)
        },
        week: {
          hours: parseFloat(timeSumsResult.rows[0]?.week || '0') / 60,
          formatted: formatHours(parseFloat(timeSumsResult.rows[0]?.week || '0')),
          revenue: figure(main.week)
        },
        month: {
          hours: parseFloat(timeSumsResult.rows[0]?.month || '0') / 60,
          formatted: formatHours(parseFloat(timeSumsResult.rows[0]?.month || '0'))
        },
        clientsCount: parseInt(countsResult.rows[0]?.clients || '0'),
        projectsCount: parseInt(countsResult.rows[0]?.projects || '0'),
        earnings: { ...figure(main.month), currency: userCurrency },
        // Revenue in every currency other than the default one.
        otherCurrencies
      },
      recentEntries: recentEntriesResult.rows.map(entry => {
        const isItem = entry.billing_kind === 'item';
        const amount = entry.amount;
        return {
          id: entry.id,
          description: entry.description,
          date: entry.date,
          duration: entry.duration,
          // Item lines have no duration → only an amount. Timer (hourly) lines
          // show the tracked time, plus the billed amount when there's a rate
          // (skip ₪0.00 for unrated / non-billable timers).
          formattedDuration: isItem ? null : formatHours(entry.duration),
          formattedAmount: isItem || amount > 0
            ? formatCurrency(amount, entry.currency, locale)
            : null,
          projectId: entry.project_id
        };
      }),
      upcomingDeadlines: upcomingDeadlinesResult.rows.map(project => ({
        id: project.id,
        name: project.name,
        endDate: project.end_date,
        clientId: project.client_id,
        clientName: project.client_name,
        status: project.status,
        daysUntilDeadline: Math.ceil((new Date(project.end_date).getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
      })),
      // Chart datasets (same shapes the old earnings-chart/project-hours routes returned)
      monthlyEarnings: [...earningsByMonth]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, amount]) => ({ month, ...money(amount) })),
      projectHours: projectHoursResult.rows.map(row => {
        const minutes = parseFloat(row.total_minutes || '0');
        return {
          projectId: row.project_id,
          projectName: row.project_name,
          totalMinutes: minutes,
          totalHours: minutes / 60,
          formatted: formatHours(minutes)
        };
      })
    }, {
      headers: {
        // no-store, NOT max-age: with max-age=30 the browser served the
        // pre-stop cached body to the silent refetch that runs right after
        // stopping a timer, so the dashboard looked stuck until a manual
        // reload. (Dev never reproduced it — Next overrides cache headers
        // with no-store in development.)
        'Cache-Control': 'no-store, must-revalidate'
      }
    });
  } catch (error) {
    logger.error("Error fetching dashboard stats:", error);
    return NextResponse.json(
      { success: false, message: "שגיאה בטעינת הנתונים" },
      { status: 500 }
    );
  }
}
