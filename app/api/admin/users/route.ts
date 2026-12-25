import { createLogger } from "@/lib/logger";
const logger = createLogger("api:admin:users");
/**
 * GET /api/admin/users
 * Returns paginated user list with search
 */
import { NextRequest, NextResponse } from "next/server";
import { adminQuery } from "@/lib/db";
import { getAdminUser } from "@/lib/admin";
import { z } from "zod";

// A bad value falls back to the first page instead of failing the request.
const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).catch(1),
  limit: z.coerce.number().int().min(1).max(100).catch(20),
});

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const admin = await getAdminUser();
    if (!admin) {
      return NextResponse.json({ success: false, error_code: "FORBIDDEN", message: "אין הרשאה" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") || "";
    const { page, limit } = paginationSchema.parse({
      page: searchParams.get("page"),
      limit: searchParams.get("limit"),
    });
    const offset = (page - 1) * limit;

    let whereClause = "";
    const params: unknown[] = [];

    if (search) {
      params.push(`%${search}%`);
      whereClause = `WHERE u.email ILIKE $1 OR COALESCE(up.business_name, '') ILIKE $1`;
    }

    const countResult = await adminQuery<{ count: string }>(
      `SELECT COUNT(*) as count
       FROM "user" u
       LEFT JOIN user_profiles up ON u.id = up.user_id
       ${whereClause}`,
      params
    );

    const totalCount = parseInt(countResult.rows[0].count);

    const usersResult = await adminQuery<{
      id: string;
      email: string;
      role: string;
      created_at: string;
      business_name: string | null;
      entry_count: string;
      project_count: string;
      last_entry_date: string | null;
    }>(
      `SELECT
         u.id,
         u.email,
         u.role,
         u.created_at,
         up.business_name,
         COALESCE(te_stats.entry_count, 0) as entry_count,
         COALESCE(p_stats.project_count, 0) as project_count,
         te_stats.last_entry_date
       FROM "user" u
       LEFT JOIN user_profiles up ON u.id = up.user_id
       LEFT JOIN (
         SELECT user_id, COUNT(*) as entry_count, MAX(date) as last_entry_date
         FROM time_entries GROUP BY user_id
       ) te_stats ON u.id = te_stats.user_id
       LEFT JOIN (
         SELECT user_id, COUNT(*) as project_count
         FROM projects GROUP BY user_id
       ) p_stats ON u.id = p_stats.user_id
       ${whereClause}
       ORDER BY u.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    );

    return NextResponse.json({
      success: true,
      users: usersResult.rows.map((u) => ({
        id: u.id,
        email: u.email,
        role: u.role ?? "user",
        createdAt: u.created_at,
        businessName: u.business_name,
        entryCount: parseInt(u.entry_count),
        projectCount: parseInt(u.project_count),
        lastEntryDate: u.last_entry_date,
      })),
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit),
      },
    });
  } catch (error) {
    logger.error("Admin users error:", error);
    return NextResponse.json({ success: false, error_code: "SERVER_ERROR", message: "שגיאת שרת" }, { status: 500 });
  }
}
