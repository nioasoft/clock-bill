"use client";

import { useTranslations } from "next-intl";
import { HourglassSVG } from "@/components/ui/thematic-elements";

interface ProjectHours {
  projectId: string;
  projectName: string;
  totalMinutes: number;
  totalHours: number;
  formatted: string;
}

interface ProjectHoursChartProps {
  /** Per-project hours for the current month (from the dashboard stats call). */
  data: ProjectHours[];
  /** Whether the parent is still loading the dashboard data. */
  loading?: boolean;
}

export function ProjectHoursChart({ data, loading = false }: ProjectHoursChartProps) {
  const t = useTranslations("Dashboard.projectHoursChart");
  const projectHours = data;

  if (loading) {
    return (
      <div className="h-full rounded-[var(--radius-card)] border border-border bg-card p-4 sm:p-5">
        <h3 className="font-display text-base font-semibold text-foreground mb-4">{t("titleLoading")}</h3>
        <div className="h-48 flex items-center justify-center">
          <div className="animate-pulse text-muted-foreground">{t("loading")}</div>
        </div>
      </div>
    );
  }

  if (projectHours.length === 0) {
    return (
      <div className="h-full rounded-[var(--radius-card)] border border-border bg-card p-4 sm:p-5">
        <h3 className="font-display text-base font-semibold text-foreground mb-4">{t("titleLoading")}</h3>
        <div className="h-48 flex flex-col items-center justify-center gap-3">
          <HourglassSVG size={64} className="text-muted-foreground/30" />
          <p className="text-sm text-muted-foreground text-center">
            {t("empty")}
          </p>
        </div>
      </div>
    );
  }

  const maxHours = Math.max(...projectHours.map((p) => p.totalHours));
  // Show the heaviest projects first so the chart reads top-to-bottom by size.
  const rows = [...projectHours].sort((a, b) => b.totalHours - a.totalHours);

  return (
    <div className="h-full rounded-[var(--radius-card)] border border-border bg-card p-4 sm:p-5">
      <h3 className="font-display text-base font-semibold text-foreground">{t("title")}</h3>
      <p className="mt-0.5 mb-5 text-xs text-muted-foreground">{t("subtitle")}</p>

      {/* RTL-native horizontal bars: each fills from the inline-start (right). */}
      <div className="space-y-3">
        {rows.map((project) => {
          const pct = maxHours > 0 ? (project.totalHours / maxHours) * 100 : 0;
          return (
            <div key={project.projectId}>
              <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                <span dir="auto" className="truncate font-medium text-foreground">{project.projectName}</span>
                <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                  {project.formatted}
                </span>
              </div>
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-muted/40"
                role="img"
                aria-label={`${project.projectName}: ${project.formatted}`}
              >
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${Math.max(pct, 2)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
