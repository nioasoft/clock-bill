"use client";

import { useTranslations } from "next-intl";
import { appToday } from "@/lib/dates";
import { HourglassSVG } from "@/components/ui/thematic-elements";

const MONTH_KEYS = [
  "jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec",
] as const;

interface MonthlyEarnings {
  month: string;
  amount: number;
  formatted: string;
}

interface EarningsChartProps {
  /** Monthly earnings rows (from the dashboard stats call). */
  data: MonthlyEarnings[];
  /** Whether the parent is still loading the dashboard data. */
  loading?: boolean;
}

export function EarningsChart({ data, loading = false }: EarningsChartProps) {
  const t = useTranslations("Dashboard.earningsChart");
  const earningsData = data;

  if (loading) {
    return (
      <div className="flex h-full flex-col rounded-[var(--radius-card)] border border-border bg-card p-4 sm:p-5">
        <h3 className="font-display text-base font-semibold text-foreground mb-4">{t("title")}</h3>
        <div className="h-48 flex items-center justify-center">
          <div className="animate-pulse text-muted-foreground">{t("loading")}</div>
        </div>
      </div>
    );
  }

  if (earningsData.length === 0) {
    return (
      <div className="flex h-full flex-col rounded-[var(--radius-card)] border border-border bg-card p-4 sm:p-5">
        <h3 className="font-display text-base font-semibold text-foreground mb-4">{t("title")}</h3>
        <div className="h-48 flex flex-col items-center justify-center gap-3">
          <HourglassSVG size={64} className="text-muted-foreground/30" />
          <p className="text-sm text-muted-foreground text-center">
            {t("empty")}
          </p>
        </div>
      </div>
    );
  }

  const currentMonth = appToday().slice(0, 7);
  const maxAmount = Math.max(...earningsData.map((d) => d.amount));

  // Format the localized month abbreviation from a "YYYY-MM" string.
  const formatMonthName = (monthStr: string) => {
    const [, month] = monthStr.split('-');
    const monthIndex = parseInt(month) - 1;
    const key = MONTH_KEYS[monthIndex];
    return key ? t(`months.${key}`) : "";
  };

  return (
    <div className="flex h-full flex-col rounded-[var(--radius-card)] border border-border bg-card p-4 sm:p-5">
      <h3 className="font-display text-base font-semibold text-foreground">{t("title")}</h3>
      <p className="mt-0.5 mb-5 text-xs text-muted-foreground">
        {t("subtitle", { count: earningsData.length })}
      </p>

      {/* Plain flex bars: responsive and RTL-native. They stretch with the card,
          so this chart ends level with the one beside it. The current month
          carries the accent; earlier months are context. */}
      <div className="flex min-h-44 flex-1 gap-3 sm:gap-5">
        {earningsData.map((data) => {
          const pct = maxAmount > 0 ? (data.amount / maxAmount) * 100 : 0;
          const current = data.month === currentMonth;
          return (
            <div key={data.month} className="flex min-w-0 flex-1 flex-col items-center text-xs">
              <div className="flex w-full flex-1 flex-col items-center justify-end border-b border-border-strong">
                <span className={`mb-1.5 font-semibold tabular-nums ${current ? "text-foreground" : "text-muted-foreground"}`}>
                  <bdi>{data.formatted}</bdi>
                </span>
                {/* The basis leaves room for the figure above the tallest bar. */}
                <div
                  className={`w-full max-w-16 rounded-t-[var(--radius)] ${current ? "bg-primary" : "bg-primary/35"}`}
                  style={{ height: `${Math.max(pct, 2) * 0.82}%` }}
                  role="img"
                  aria-label={`${formatMonthName(data.month)}: ${data.formatted}`}
                />
              </div>
              <span className="mt-2 text-muted-foreground">{formatMonthName(data.month)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
