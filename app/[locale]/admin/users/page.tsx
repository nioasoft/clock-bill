"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Link } from "@/src/i18n/navigation";
import { AdminNav } from "@/components/admin/admin-nav";
import { RoleBadge } from "@/components/admin/role-badge";
import { AppLayout } from "@/components/app-layout";
import { LoadError } from "@/components/load-error";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useUserFormats } from "@/hooks/use-user-formats";

interface AdminUserRow {
  id: string;
  email: string;
  role: string;
  createdAt: string;
  businessName: string | null;
  entryCount: number;
  projectCount: number;
  lastEntryDate: string | null;
}

interface UsersPage {
  users: AdminUserRow[];
  page: number;
  totalPages: number;
  totalCount: number;
}

const SEARCH_DELAY_MS = 300;

export default function AdminUsersPage() {
  const t = useTranslations("Admin.users");
  const formats = useUserFormats();
  const [search, setSearch] = useState("");
  const [request, setRequest] = useState({ search: "", page: 1, attempt: 0 });
  const [result, setResult] = useState<UsersPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  // Search once the typing pauses, not on every letter.
  useEffect(() => {
    const term = search.trim();
    const timer = setTimeout(
      () => setRequest((prev) => (prev.search === term ? prev : { ...prev, search: term, page: 1 })),
      SEARCH_DELAY_MS
    );
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      setLoadError(false);
      try {
        const params = new URLSearchParams({ page: String(request.page) });
        if (request.search) params.set("search", request.search);
        const data = await (await fetch(`/api/admin/users?${params}`, { signal: controller.signal })).json();
        if (data.success) {
          setResult({
            users: data.users,
            page: data.pagination.page,
            totalPages: data.pagination.totalPages,
            totalCount: data.pagination.totalCount,
          });
        } else {
          setLoadError(true);
        }
      } catch (error: unknown) {
        if (controller.signal.aborted) return;
        console.error("Error fetching users:", error);
        setLoadError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [request]);

  const goTo = (page: number) => setRequest((prev) => ({ ...prev, page }));
  const lastActivity = (user: AdminUserRow) => formats.date(user.lastEntryDate) || "—";

  return (
    <AppLayout>
      <PageContainer>
        <PageHeader title={t("title")} />
        <AdminNav />

        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchAriaLabel")}
              className="ps-9"
            />
          </div>
          {result && <p role="status" className="text-sm text-muted-foreground">{t("totalUsers", { count: result.totalCount })}</p>}
        </div>

        {loadError ? (
          <LoadError message={t("loadError")} onRetry={() => setRequest((prev) => ({ ...prev, attempt: prev.attempt + 1 }))} />
        ) : !result ? (
          <div role="status" aria-busy="true" aria-label={t("title")} className="space-y-2">
            {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
          </div>
        ) : result.users.length === 0 ? (
          <p className="rounded-[var(--radius-card)] border border-border bg-card p-8 text-center text-muted-foreground">{t("empty")}</p>
        ) : (
          // The previous rows stay, dimmed, while the next ones load.
          <div aria-busy={loading} className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-card transition-opacity aria-busy:opacity-60">
            <table className="hidden w-full text-sm xl:table">
              <thead>
                <tr className="border-b border-border bg-muted/50 text-muted-foreground">
                  <th className="px-4 py-3 text-start font-medium">{t("colEmail")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("colBusinessName")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("colRegistrationDate")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("colLastActivity")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("colEntries")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("colProjects")}</th>
                  <th className="px-4 py-3 text-start font-medium">{t("colRole")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.users.map((user) => (
                  // The email link covers the row, so the whole row opens the user.
                  <tr key={user.id} className="relative transition-colors hover:bg-muted/50">
                    <td className="max-w-72 px-4 py-3">
                      <Link
                        href={`/admin/users/${user.id}`}
                        title={user.email}
                        className="block truncate font-medium text-foreground after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
                      >
                        <bdi>{user.email}</bdi>
                      </Link>
                    </td>
                    <td className="max-w-48 truncate px-4 py-3 text-muted-foreground"><bdi>{user.businessName || "—"}</bdi></td>
                    <td className="px-4 py-3 tabular-nums text-muted-foreground">{formats.date(user.createdAt)}</td>
                    <td className="px-4 py-3 tabular-nums text-muted-foreground">{lastActivity(user)}</td>
                    <td className="px-4 py-3 text-start font-mono tabular-nums">{user.entryCount}</td>
                    <td className="px-4 py-3 text-start font-mono tabular-nums">{user.projectCount}</td>
                    <td className="px-4 py-3"><RoleBadge role={user.role} /></td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="divide-y divide-border xl:hidden">
              {result.users.map((user) => (
                <li key={user.id}>
                  <Link href={`/admin/users/${user.id}`} className="block min-h-11 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <span className="flex items-center justify-between gap-3">
                      <bdi className="truncate text-sm font-medium text-foreground">{user.email}</bdi>
                      {user.role === "admin" && <RoleBadge role={user.role} />}
                    </span>
                    {user.businessName && <span className="block truncate text-sm text-muted-foreground"><bdi>{user.businessName}</bdi></span>}
                    <span className="mt-1 flex flex-wrap gap-x-4 text-xs tabular-nums text-muted-foreground">
                      <span>{t("entriesCount", { count: user.entryCount })}</span>
                      <span>{t("projectsCount", { count: user.projectCount })}</span>
                      <span>{t("colLastActivity")}: {lastActivity(user)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {result && result.totalPages > 1 && !loadError && (
          <div className="mt-4 flex items-center justify-between gap-3">
            <Button variant="outline" onClick={() => goTo(result.page - 1)} disabled={loading || result.page <= 1}>
              <ChevronLeft className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
              {t("prev")}
            </Button>
            <span className="text-sm text-muted-foreground">{t("pageOf", { page: result.page, total: result.totalPages })}</span>
            <Button variant="outline" onClick={() => goTo(result.page + 1)} disabled={loading || result.page >= result.totalPages}>
              {t("next")}
              <ChevronRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
            </Button>
          </div>
        )}
      </PageContainer>
    </AppLayout>
  );
}
