"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/src/i18n/navigation";
import { Link } from "@/src/i18n/navigation";
import { AppLayout } from "@/components/app-layout";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { useUserFormats } from "@/hooks/use-user-formats";
import { Search, ChevronLeft, ChevronRight, Shield } from "lucide-react";

interface UserRow {
  id: string;
  email: string;
  role: string;
  createdAt: string;
  businessName: string | null;
  entryCount: number;
  projectCount: number;
  lastEntryDate: string | null;
}

interface Pagination {
  page: number;
  limit: number;
  totalCount: number;
  totalPages: number;
}

export default function AdminUsersPage() {
  const t = useTranslations("Admin");
  const formats = useUserFormats();
  const router = useRouter();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const requestRef = useRef(0);

  const fetchUsers = useCallback(async (searchQuery: string, pageNum: number) => {
    // Search runs on every keystroke; only the newest request may write.
    const request = ++requestRef.current;
    try {
      setLoading(true);
      setLoadError(false);
      const params = new URLSearchParams();
      if (searchQuery) params.set("search", searchQuery);
      params.set("page", String(pageNum));

      const response = await fetch(`/api/admin/users?${params}`);
      const data = await response.json();

      if (request !== requestRef.current) return;
      if (response.status === 403) {
        router.push("/dashboard");
        return;
      }

      if (data.success) {
        setUsers(data.users);
        setPagination(data.pagination);
      } else {
        setLoadError(true);
      }
    } catch (err) {
      if (request !== requestRef.current) return;
      console.error("Error fetching users:", err);
      setLoadError(true);
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    fetchUsers(search, page);
  }, [page, fetchUsers, search]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchUsers(search, 1);
  };

  return (
    <AppLayout>
      <PageContainer>
        <PageHeader title={t("users.title")} subtitle={t("users.subtitle")} />

        {/* Search */}
        <form onSubmit={handleSearch} className="mb-6">
          <div className="relative">
            <Search className="absolute end-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("users.searchPlaceholder")}
              className="pe-10 ps-4"
              aria-label={t("users.searchAriaLabel")}
            />
          </div>
        </form>

        {/* Users Table */}
        {loading ? (
          <div role="status" aria-busy="true" aria-label={t("users.title")} className="space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-16 w-full rounded-lg" />
            ))}
          </div>
        ) : loadError ? (
          <div role="alert" className="rounded-[var(--radius-card)] border border-destructive/20 bg-destructive/10 p-6 text-center text-destructive">
            {t("dashboard.loadError")}
          </div>
        ) : (
          <div className="rounded-[var(--radius-card)] bg-card border border-border/50 overflow-hidden">
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/50">
                    <th className="text-start px-4 py-3 font-medium text-muted-foreground">{t("users.colEmail")}</th>
                    <th className="text-start px-4 py-3 font-medium text-muted-foreground">{t("users.colBusinessName")}</th>
                    <th className="text-start px-4 py-3 font-medium text-muted-foreground">{t("users.colRegistrationDate")}</th>
                    <th className="text-start px-4 py-3 font-medium text-muted-foreground">{t("users.colLastActivity")}</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground">{t("users.colEntries")}</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground">{t("users.colProjects")}</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground">{t("users.colRole")}</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => (
                    <tr
                      key={user.id}
                      className="border-b border-border/50 hover:bg-muted/30 transition-colors cursor-pointer"
                      onClick={() => router.push(`/admin/users/${user.id}`)}
                      tabIndex={0}
                      role="link"
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') router.push(`/admin/users/${user.id}`); }}
                    >
                      <td className="px-4 py-3 font-medium text-foreground">{user.email}</td>
                      <td className="px-4 py-3 text-muted-foreground">{user.businessName || "—"}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {formats.date(user.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {user.lastEntryDate
                          ? formats.date(user.lastEntryDate)
                          : "—"}
                      </td>
                      <td className="px-4 py-3 text-center font-mono tabular-nums">{user.entryCount}</td>
                      <td className="px-4 py-3 text-center font-mono tabular-nums">{user.projectCount}</td>
                      <td className="px-4 py-3 text-center">
                        {user.role === "admin" ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                            <Shield className="h-3 w-3" />
                            {t("users.roleAdmin")}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">{t("users.roleUser")}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {users.length === 0 && (
                    <tr>
                      <td colSpan={7} role="status" className="px-4 py-8 text-center text-muted-foreground">
                        {t("users.empty")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="md:hidden divide-y divide-border">
              {users.map((user) => (
                <Link
                  key={user.id}
                  href={`/admin/users/${user.id}`}
                  className="block min-h-11 p-4 transition-colors hover:bg-muted/30"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-medium text-foreground text-sm">{user.email}</span>
                    {user.role === "admin" && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                        <Shield className="h-3 w-3" />
                        {t("users.roleAdmin")}
                      </span>
                    )}
                  </div>
                  {user.businessName && (
                    <p className="text-xs text-muted-foreground mb-1">{user.businessName}</p>
                  )}
                  <div className="flex items-center gap-4 text-xs text-muted-foreground">
                    <span>{t("users.entriesCount", { count: user.entryCount })}</span>
                    <span>{t("users.projectsCount", { count: user.projectCount })}</span>
                    <span>{formats.date(user.createdAt)}</span>
                  </div>
                </Link>
              ))}
              {users.length === 0 && (
                <div role="status" className="p-8 text-center text-muted-foreground">{t("users.empty")}</div>
              )}
            </div>
          </div>
        )}

        {/* Pagination */}
        {pagination && pagination.totalPages > 1 && (
          <div className="mt-4 flex items-center justify-center gap-4">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="flex min-h-11 touch-manipulation items-center gap-1 rounded-[var(--radius)] border border-border px-3 py-2 text-sm transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
              {t("users.prev")}
            </button>
            <span className="text-sm text-muted-foreground">
              {t("users.pageOf", { page: pagination.page, total: pagination.totalPages })}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              disabled={page >= pagination.totalPages}
              className="flex min-h-11 touch-manipulation items-center gap-1 rounded-[var(--radius)] border border-border px-3 py-2 text-sm transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t("users.next")}
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </PageContainer>
    </AppLayout>
  );
}
