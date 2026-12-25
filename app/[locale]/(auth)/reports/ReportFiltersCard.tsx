"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldMessage } from "@/components/ui/field-message";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/simple-select";
import { formatDate } from "@/lib/format";
import {
  defaultReportFilters,
  matchReportPeriod,
  reportPeriods,
  type ReportFilters,
  type ReportPeriod,
} from "./reportsUrl";
import type { Client, Project } from "./reportTypes";

const PERIODS: ReportPeriod[] = ["thisMonth", "lastMonth", "thisYear"];

interface ReportFiltersCardProps {
  filters: ReportFilters;
  clients: Client[];
  projects: Project[];
  loadingLists: boolean;
  listsError: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  showWorkTimes: boolean;
  onShowWorkTimesChange: (show: boolean) => void;
  onChange: (filters: ReportFilters) => void;
  generating: boolean;
  onGenerate: (filters: ReportFilters) => void;
  hasPresets: boolean;
  onLoadPreset: () => void;
  onSavePreset: () => void;
}

/** What the report covers: one-tap periods, and the full form one tap away. */
export function ReportFiltersCard({
  filters,
  clients,
  projects,
  loadingLists,
  listsError,
  open,
  onOpenChange,
  showWorkTimes,
  onShowWorkTimesChange,
  onChange,
  generating,
  onGenerate,
  hasPresets,
  onLoadPreset,
  onSavePreset,
}: ReportFiltersCardProps) {
  const t = useTranslations("Reports");
  const locale = useLocale();
  const [invalidRange, setInvalidRange] = useState(false);
  const activePeriod = matchReportPeriod(filters);
  const clientProjects = projects.filter((project) => project.clientId === filters.clientId);
  const clientName = clients.find((client) => client.id === filters.clientId)?.name;
  const projectName = projects.find((project) => project.id === filters.projectId)?.name;

  const update = (patch: Partial<ReportFilters>) => {
    setInvalidRange(false);
    onChange({ ...filters, ...patch });
  };

  const generate = (event: React.FormEvent) => {
    event.preventDefault();
    if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
      setInvalidRange(true);
      return;
    }
    onGenerate(filters);
  };

  return (
    <section aria-label={t("filters.title")} className="mb-5 rounded-[var(--radius-card)] border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 sm:px-4">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">
            <bdi>{clientName ?? t("filters.allClients")}</bdi>
            {projectName && <> · <bdi>{projectName}</bdi></>}
          </p>
          <p className="text-sm tabular-nums text-muted-foreground">
            {t("summary.periodRange", {
              start: formatDate(filters.startDate, undefined, locale),
              end: formatDate(filters.endDate, undefined, locale),
            })}
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {PERIODS.map((period) => (
            <Button
              key={period}
              variant={activePeriod === period ? "secondary" : "ghost"}
              size="sm"
              className="flex-1 text-sm sm:flex-none"
              aria-pressed={activePeriod === period}
              disabled={generating}
              onClick={() => {
                setInvalidRange(false);
                onGenerate({ ...filters, ...reportPeriods()[period] });
              }}
            >
              {t(`filters.${period}`)}
            </Button>
          ))}
          <Button
            variant="outline"
            className="w-full sm:w-auto"
            onClick={() => onOpenChange(!open)}
            aria-expanded={open}
            aria-controls="ad-hoc-report-filters"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            {t("filters.title")}
          </Button>
        </div>
      </div>

      {open && (
        <form id="ad-hoc-report-filters" onSubmit={generate} className="space-y-4 border-t border-border p-3 sm:p-4">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <div>
              <Label htmlFor="reportStartDate">{t("filters.startDate")}</Label>
              <Input
                type="date"
                id="reportStartDate"
                value={filters.startDate}
                hasError={invalidRange}
                aria-describedby={invalidRange ? "report-range-error" : undefined}
                onChange={(e) => update({ startDate: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="reportEndDate">{t("filters.endDate")}</Label>
              <Input
                type="date"
                id="reportEndDate"
                value={filters.endDate}
                hasError={invalidRange}
                aria-describedby={invalidRange ? "report-range-error" : undefined}
                onChange={(e) => update({ endDate: e.target.value })}
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <Label htmlFor="reportClient">{t("filters.client")}</Label>
              <SimpleSelect
                id="reportClient"
                value={filters.clientId}
                // Another client's project would leave the report empty.
                onChange={(clientId) => update({ clientId, projectId: "" })}
                disabled={loadingLists}
                options={[
                  { value: "", label: t("filters.allClients") },
                  ...clients.map((client) => ({ value: client.id, label: client.name })),
                ]}
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <Label htmlFor="reportProject">{t("filters.project")}</Label>
              <SimpleSelect
                id="reportProject"
                value={filters.projectId}
                onChange={(projectId) => update({ projectId })}
                disabled={loadingLists || !filters.clientId}
                options={[
                  { value: "", label: t("filters.allProjects") },
                  ...clientProjects.map((project) => ({ value: project.id, label: project.name })),
                ]}
              />
            </div>
          </div>
          {invalidRange && <FieldMessage id="report-range-error" variant="error">{t("filters.invalidRange")}</FieldMessage>}
          {listsError && <FieldMessage variant="error">{t("filters.listsError")}</FieldMessage>}

          <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            <ReportOption
              label={t("filters.includeFixed")}
              hint={t("filters.includeFixedHint")}
              checked={filters.includeFixedCharges}
              onChange={(includeFixedCharges) => update({ includeFixedCharges })}
            />
            <ReportOption
              label={t("filters.showWorkTimes")}
              hint={t("filters.showWorkTimesHint")}
              checked={showWorkTimes}
              onChange={onShowWorkTimesChange}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={generating} aria-busy={generating} className="w-full sm:w-auto">
              {generating ? t("report.generating") : t("report.generate")}
            </Button>
            {hasPresets && (
              <Button type="button" variant="outline" onClick={onLoadPreset}>{t("preset.load")}</Button>
            )}
            <Button type="button" variant="outline" onClick={onSavePreset}>{t("preset.save")}</Button>
            <Button type="button" variant="ghost" onClick={() => update(defaultReportFilters())}>{t("filters.clear")}</Button>
          </div>
        </form>
      )}
    </section>
  );
}

interface ReportOptionProps {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

function ReportOption({ label, hint, checked, onChange }: ReportOptionProps) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1 text-sm font-medium text-foreground">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-5 w-5 shrink-0 rounded border-border accent-primary"
      />
      <span>
        {label}
        <span className="block text-xs font-normal text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}
