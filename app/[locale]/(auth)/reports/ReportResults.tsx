"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { formatCurrency } from "@/lib/currency";
import { formatDate, formatDuration } from "@/lib/format";
import { Link } from "@/src/i18n/navigation";
import type { ReportData, ReportEntry } from "./reportTypes";

/** Rows shown before "show more": a year of entries should not make an endless page. */
const PAGE_SIZE = 50;

type BreakdownKey = "client" | "project" | "label" | "fixed" | "date" | "week";

interface BreakdownRow {
  key: string;
  title: string;
  detail?: string;
  measure?: string;
  /** Amount per currency. */
  amounts: Record<string, number>;
}

/** The report on screen: totals, one breakdown at a time, then the entries. */
export function ReportResults({ report }: { report: ReportData }) {
  const t = useTranslations("Reports");
  const fixed = report.fixedCharges ?? [];

  if (report.entries.length === 0 && fixed.length === 0) {
    return (
      <div className="rounded-[var(--radius-card)] border border-border bg-card px-4 py-10 text-center">
        <p className="mb-4 text-muted-foreground">{t("report.noEntries")}</p>
        <Button asChild>
          <Link href="/entries">{t("report.logTimeNow")}</Link>
        </Button>
      </div>
    );
  }

  return (
    <>
      <ReportTotals report={report} />
      <ReportBreakdown report={report} />
      {report.entries.length > 0 && <ReportEntries entries={report.entries} />}
    </>
  );
}

function Amounts({ amounts, className }: { amounts: Record<string, number>; className?: string }) {
  const locale = useLocale();
  // A zero next to a real amount says nothing; a lone zero stays.
  const all = Object.entries(amounts);
  const nonZero = all.filter(([, amount]) => amount !== 0);
  return (
    <>
      {(nonZero.length > 0 ? nonZero : all.slice(0, 1)).map(([currency, amount]) => (
        <bdi key={currency} className={`block ${className ?? ""}`}>{formatCurrency(amount, currency, locale)}</bdi>
      ))}
    </>
  );
}

function ReportTotals({ report }: { report: ReportData }) {
  const t = useTranslations("Reports");
  const { summary } = report;
  const hasFixed = Object.values(summary.fixedAmounts ?? {}).some((amount) => amount !== 0);
  const figure = "font-mono text-xl font-bold tabular-nums text-foreground sm:text-2xl";

  return (
    // The 1px gaps over the border color draw the dividers at every breakpoint.
    <dl className={`grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-card)] border border-border bg-border ${hasFixed ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
      <div className={`bg-card px-4 py-3 ${hasFixed ? "" : "col-span-2 lg:col-span-1"}`}>
        <dt className="text-xs font-medium text-muted-foreground">{t("summary.totalAmount")}</dt>
        <dd className="mt-1">
          {Object.keys(summary.totalAmounts).length > 0
            ? <Amounts amounts={summary.totalAmounts} className={figure} />
            : <span className="text-muted-foreground">{t("summary.notAvailable")}</span>}
        </dd>
      </div>
      {hasFixed && (
        <div className="bg-card px-4 py-3">
          <dt className="text-xs font-medium text-muted-foreground">{t("summary.ofWhichFixed")}</dt>
          <dd className="mt-1"><Amounts amounts={summary.fixedAmounts} className={figure} /></dd>
        </div>
      )}
      <div className="bg-card px-4 py-3">
        <dt className="text-xs font-medium text-muted-foreground">{t("summary.totalHours")}</dt>
        <dd className={`mt-1 ${figure}`}>{t("summary.hoursValue", { hours: summary.totalHours.toFixed(1) })}</dd>
      </div>
      <div className="bg-card px-4 py-3">
        <dt className="text-xs font-medium text-muted-foreground">{t("summary.totalEntries")}</dt>
        <dd className={`mt-1 ${figure}`}>{summary.totalEntries}</dd>
      </div>
    </dl>
  );
}

function useBreakdowns(report: ReportData): Record<BreakdownKey, BreakdownRow[]> {
  const t = useTranslations("Reports");
  const locale = useLocale();
  const day = (value: string) => formatDate(value, undefined, locale);
  const count = (n: number) => t("breakdown.entries", { count: n });
  // Clients that only paid a monthly fee have no hours to show.
  const worked = (minutes: number, entries: number) => (entries > 0 ? formatDuration(minutes, locale) : undefined);
  const month = (value: string) => value.split("-").reverse().join("/");

  return {
    client: report.byClient.map((row) => ({
      key: row.clientId,
      title: row.clientName,
      detail: row.entries.length > 0 ? count(row.entries.length) : undefined,
      measure: worked(row.totalMinutes, row.entries.length),
      amounts: row.totalAmounts,
    })),
    project: report.byProject.map((row) => ({
      key: row.projectId,
      title: row.projectName || t("report.retainer"),
      detail: [
        row.clientName,
        row.hourlyRate ? t("report.perHour", { amount: formatCurrency(row.hourlyRate, row.currency, locale) }) : "",
      ].filter(Boolean).join(" · "),
      measure: worked(row.totalMinutes, row.entries.length),
      amounts: { [row.currency]: row.totalAmount },
    })),
    label: (report.byRateLabel ?? []).map((row, index) => ({
      key: `${row.label}-${row.currency}-${index}`,
      title: row.label,
      detail: count(row.entryCount),
      measure: row.kind === "item"
        ? t("units.items", { count: row.totalQuantity })
        : formatDuration(row.totalMinutes, locale),
      amounts: { [row.currency]: row.totalAmount },
    })),
    fixed: (report.fixedCharges ?? []).map((row, index) => ({
      key: `${row.projectId}-${row.month}-${index}`,
      title: row.clientName,
      detail: row.projectName || t(row.type === "retainer" ? "report.retainer" : "report.fixedMonthly"),
      measure: month(row.month),
      amounts: { [row.currency]: row.amount },
    })),
    date: (report.byDate ?? []).map((row) => ({
      key: row.date,
      title: day(row.date),
      detail: count(row.entryCount),
      measure: formatDuration(row.totalMinutes, locale),
      amounts: row.totalAmounts,
    })),
    week: (report.byWeek ?? []).map((row) => ({
      key: row.weekStart,
      title: t("summary.weekRange", { start: day(row.weekStart), end: day(row.weekEnd) }),
      detail: count(row.entryCount),
      measure: formatDuration(row.totalMinutes, locale),
      amounts: row.totalAmounts,
    })),
  };
}

function ReportBreakdown({ report }: { report: ReportData }) {
  const t = useTranslations("Reports");
  const breakdowns = useBreakdowns(report);
  const available = (Object.keys(breakdowns) as BreakdownKey[]).filter((key) => breakdowns[key].length > 0);
  const [picked, setPicked] = useState<BreakdownKey>("client");
  const active = available.includes(picked) ? picked : available[0];
  if (!active) return null;

  return (
    <section aria-label={t("breakdown.title")} className="space-y-3">
      <Tabs
        ariaLabel={t("breakdown.title")}
        active={active}
        onChange={(key) => setPicked(key as BreakdownKey)}
        tabs={available.map((key) => ({ key, label: t(`breakdown.${key}`) }))}
      />
      <ShowMoreList key={active} items={breakdowns[active]}>
        {(rows) => (
          <ul className="divide-y divide-border overflow-hidden rounded-[var(--radius-card)] border border-border bg-card">
            {rows.map((row) => (
              <li key={row.key} className="flex items-center gap-4 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground"><bdi>{row.title}</bdi></p>
                  {row.detail && <p className="truncate text-xs text-muted-foreground"><bdi>{row.detail}</bdi></p>}
                </div>
                <div className="shrink-0 text-end sm:flex sm:items-center sm:gap-6">
                  <p className="text-xs tabular-nums text-muted-foreground sm:order-first sm:text-sm">{row.measure}</p>
                  <p className="font-mono text-sm font-semibold tabular-nums text-foreground sm:min-w-32">
                    <Amounts amounts={row.amounts} />
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </ShowMoreList>
    </section>
  );
}

function ShowMoreList<T>({ items, children }: { items: T[]; children: (visible: T[]) => React.ReactNode }) {
  const t = useTranslations("Reports");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const hidden = items.length - limit;
  return (
    <>
      {children(items.slice(0, limit))}
      {hidden > 0 && (
        <Button variant="outline" className="w-full" onClick={() => setLimit((current) => current + PAGE_SIZE)}>
          {t("report.showMore", { count: Math.min(hidden, PAGE_SIZE) })}
        </Button>
      )}
    </>
  );
}

function useEntryText() {
  const t = useTranslations("Reports");
  const locale = useLocale();
  return {
    day: (entry: ReportEntry) => formatDate(entry.date, undefined, locale),
    measure: (entry: ReportEntry) =>
      entry.billingKind !== "item"
        ? formatDuration(entry.duration, locale)
        : entry.unit
          ? t("units.itemsWithUnit", { count: entry.quantity ?? 0, unit: entry.unit })
          : t("units.items", { count: entry.quantity ?? 0 }),
    amount: (entry: ReportEntry) =>
      entry.isBillable ? formatCurrency(entry.amount ?? 0, entry.currency, locale) : t("report.notBillable"),
    extra: (entry: ReportEntry) =>
      [
        entry.rateLabel,
        entry.billingKind === "item" && entry.itemRef != null ? t("units.ref", { ref: entry.itemRef }) : null,
        entry.notes,
      ].filter((part): part is string => Boolean(part)),
  };
}

function EntryExtra({ parts }: { parts: string[] }) {
  if (parts.length === 0) return null;
  return (
    <p className="mt-0.5 text-xs text-muted-foreground">
      {parts.map((part, index) => (
        <span key={index}>{index > 0 && " · "}<bdi>{part}</bdi></span>
      ))}
    </p>
  );
}

function ReportEntries({ entries }: { entries: ReportEntry[] }) {
  const t = useTranslations("Reports");
  const text = useEntryText();
  const headClass = "px-4 py-2.5 text-start text-xs font-semibold text-muted-foreground";

  return (
    <section aria-labelledby="report-entries-title" className="space-y-3">
      <h2 id="report-entries-title" className="text-base font-semibold text-foreground">{t("sections.detailedEntries")}</h2>
      <ShowMoreList items={entries}>
        {(rows) => (
          <div className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-card">
            <ul className="divide-y divide-border md:hidden">
              {rows.map((entry) => (
                <li key={entry.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 text-sm font-medium text-foreground"><bdi>{entry.description}</bdi></p>
                    <p className="shrink-0 font-mono text-sm font-semibold tabular-nums"><bdi>{text.amount(entry)}</bdi></p>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    <bdi>{entry.clientName}</bdi> · <bdi>{entry.projectName}</bdi>
                  </p>
                  <EntryExtra parts={text.extra(entry)} />
                  <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                    <bdi>{text.day(entry)}</bdi> · <bdi>{text.measure(entry)}</bdi>
                  </p>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-surface">
                  <tr>
                    <th className={headClass}>{t("columns.date")}</th>
                    <th className={headClass}>{t("columns.client")}</th>
                    <th className={headClass}>{t("columns.description")}</th>
                    <th className={headClass}>{t("columns.duration")}</th>
                    <th className={headClass}>{t("columns.amount")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((entry) => (
                    <tr key={entry.id} className="align-top transition-colors hover:bg-muted/25">
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-muted-foreground">{text.day(entry)}</td>
                      <td className="px-4 py-3">
                        <bdi className="text-foreground">{entry.clientName}</bdi>
                        <p className="mt-0.5 text-xs text-muted-foreground"><bdi>{entry.projectName}</bdi></p>
                      </td>
                      <td className="px-4 py-3">
                        <bdi className="text-foreground">{entry.description}</bdi>
                        <EntryExtra parts={text.extra(entry)} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-muted-foreground"><bdi>{text.measure(entry)}</bdi></td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold tabular-nums"><bdi>{text.amount(entry)}</bdi></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </ShowMoreList>
    </section>
  );
}
