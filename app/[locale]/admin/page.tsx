"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Activity, CalendarDays, FileText, FolderKanban, UserPlus, Users } from "lucide-react";
import { AdminNav } from "@/components/admin/admin-nav";
import { RegistrationsChart } from "@/components/admin/registrations-chart";
import { StatStrip, StatStripSkeleton } from "@/components/admin/stat-strip";
import { AppLayout } from "@/components/app-layout";
import { LoadError } from "@/components/load-error";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import type { DailyCount } from "@/lib/admin-view";

interface AdminStats {
  totalUsers: number;
  newToday: number;
  totalEntries: number;
  entriesToday: number;
  activeTimers: number;
  newThisWeek: number;
  newThisMonth: number;
  totalProjects: number;
  registrationTrend: DailyCount[];
}

export default function AdminDashboardPage() {
  const t = useTranslations("Admin.dashboard");
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loadError, setLoadError] = useState(false);

  // Access is decided on the server, by the admin layout and by the API.
  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const data = await (await fetch("/api/admin/stats")).json();
      if (data.success) setStats(data.stats);
      else setLoadError(true);
    } catch (error: unknown) {
      console.error("Error fetching admin stats:", error);
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const today = (count: number) => count > 0 && t("newTodayDelta", { count });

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
              columns="grid-cols-2 md:grid-cols-3 xl:grid-cols-6"
              items={[
                { label: t("totalUsers"), value: stats.totalUsers, Icon: Users, delta: today(stats.newToday) },
                { label: t("newThisWeek"), value: stats.newThisWeek, Icon: UserPlus },
                { label: t("newThisMonth"), value: stats.newThisMonth, Icon: CalendarDays },
                { label: t("totalEntries"), value: stats.totalEntries, Icon: FileText, delta: today(stats.entriesToday) },
                { label: t("totalProjects"), value: stats.totalProjects, Icon: FolderKanban },
                { label: t("activeTimers"), value: stats.activeTimers, Icon: Activity },
              ]}
            />
            <RegistrationsChart data={stats.registrationTrend} />
          </div>
        )}
      </PageContainer>
    </AppLayout>
  );
}
