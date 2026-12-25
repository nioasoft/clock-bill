"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ImageIcon, TrendingUp } from "lucide-react";
import { Link } from "@/src/i18n/navigation";
import { AdminNav } from "@/components/admin/admin-nav";
import { StatStrip, StatStripSkeleton } from "@/components/admin/stat-strip";
import { AppLayout } from "@/components/app-layout";
import { LoadError } from "@/components/load-error";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";

interface SystemStats {
  topUsers: { userId: string; email: string; entryCount: number }[];
  projectStatuses: { status: string; count: number }[];
  currencies: { currency: string; count: number }[];
  avgEntriesPerUser: number;
  totalLogos: number;
}

interface BarRow {
  key: string;
  label: string;
  count: number;
  /** Shown after the count, e.g. a share of the total. */
  note?: string;
  href?: string;
}

const CARD = "rounded-[var(--radius-card)] border border-border bg-card p-5 sm:p-6";

function BarList({ title, rows, empty }: { title: string; rows: BarRow[]; empty: string }) {
  const max = Math.max(...rows.map((row) => row.count), 1);
  return (
    <section className={CARD}>
      <h2 className="mb-3 font-display text-lg font-semibold text-foreground">{title}</h2>
      {rows.length === 0 ? (
        <p role="status" className="py-4 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ol className="space-y-1">
          {rows.map((row) => (
            <li key={row.key} className="py-1">
              <div className="flex items-center justify-between gap-3 text-sm">
                {row.href ? (
                  <Link href={row.href} dir="ltr" className="flex min-h-11 min-w-0 items-center font-medium text-foreground hover:underline">
                    <span className="truncate">{row.label}</span>
                  </Link>
                ) : (
                  <span className="truncate font-medium text-foreground">{row.label}</span>
                )}
                <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                  <span className="text-foreground">{row.count}</span>
                  {row.note && <span className="ms-2 text-xs"><bdi>{row.note}</bdi></span>}
                </span>
              </div>
              <div aria-hidden="true" className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary" style={{ width: `${(row.count / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Adds each row's share of the total. */
function withShare(rows: Omit<BarRow, "note">[]): BarRow[] {
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  return rows.map((row) => ({ ...row, note: `${Math.round((row.count / Math.max(total, 1)) * 100)}%` }));
}

export default function AdminStatsPage() {
  const t = useTranslations("Admin.stats");
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const data = await (await fetch("/api/admin/system-stats")).json();
      if (data.success) setStats(data.stats);
      else setLoadError(true);
    } catch (error: unknown) {
      console.error("Error fetching system stats:", error);
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const statusLabel = (status: string) =>
    status === "active" || status === "completed" || status === "paused" || status === "archived"
      ? t(`projectStatus.${status}`)
      : status;

  return (
    <AppLayout>
      <PageContainer>
        <PageHeader title={t("title")} />
        <AdminNav />
        {loadError ? (
          <LoadError message={t("loadError")} onRetry={() => void load()} />
        ) : !stats ? (
          <StatStripSkeleton label={t("title")} />
        ) : (
          <div className="space-y-6">
            <StatStrip
              columns="grid-cols-2"
              items={[
                { label: t("avgEntriesPerUser"), value: stats.avgEntriesPerUser, Icon: TrendingUp },
                { label: t("totalLogos"), value: stats.totalLogos, Icon: ImageIcon },
              ]}
            />
            <div className="grid items-start gap-6 lg:grid-cols-2">
              <BarList
                title={t("topUsersTitle")}
                empty={t("noData")}
                rows={stats.topUsers.map((user) => ({
                  key: user.userId,
                  label: user.email,
                  count: user.entryCount,
                  href: `/admin/users/${user.userId}`,
                }))}
              />
              <div className="space-y-6">
                <BarList
                  title={t("projectStatusTitle")}
                  empty={t("noData")}
                  rows={withShare(stats.projectStatuses.map((p) => ({ key: p.status, label: statusLabel(p.status), count: p.count })))}
                />
                <BarList
                  title={t("currencyTitle")}
                  empty={t("noData")}
                  rows={withShare(stats.currencies.map((c) => ({ key: c.currency, label: c.currency, count: c.count })))}
                />
              </div>
            </div>
          </div>
        )}
      </PageContainer>
    </AppLayout>
  );
}
