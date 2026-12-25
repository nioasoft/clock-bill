/**
 * Pure URL / filter logic of the reports screen: which tab a link opens, and
 * how report filters travel to and from the query string. Kept free of React so
 * it can be unit-tested.
 */
import { addDays, appDateBoundaries, appToday } from "@/lib/dates";

export type ReportsTab = "billable" | "documents" | "report";

/** Report filters (date range + client/project scope). */
export interface ReportFilters {
  clientId: string;
  projectId: string;
  startDate: string;
  endDate: string;
  includeFixedCharges: boolean;
}

type ReadableParams = Pick<URLSearchParams, "get" | "has">;

/** The tab a link points at. Legacy shared report links carry filters but no tab. */
export function resolveReportsTab(params: ReadableParams): ReportsTab {
  const tab = params.get("tab");
  if (tab === "billable" || tab === "documents" || tab === "report") return tab;
  const hasFilters = ["clientId", "projectId", "startDate", "endDate"].some((key) => params.has(key));
  return hasFilters ? "report" : "billable";
}

/** This month so far, all clients. */
export function defaultReportFilters(): ReportFilters {
  return {
    clientId: "",
    projectId: "",
    startDate: appDateBoundaries().startOfMonth,
    endDate: appToday(),
    includeFixedCharges: true,
  };
}

/** Filters from a shared link, or null when the URL carries none. */
export function readReportFilters(params: ReadableParams): ReportFilters | null {
  const clientId = params.get("clientId");
  const projectId = params.get("projectId");
  const startDate = params.get("startDate");
  const endDate = params.get("endDate");
  if (!clientId && !projectId && !startDate && !endDate) return null;
  const defaults = defaultReportFilters();
  return {
    clientId: clientId ?? "",
    projectId: projectId ?? "",
    startDate: startDate || defaults.startDate,
    endDate: endDate || defaults.endDate,
    includeFixedCharges: params.get("includeFixedCharges") !== "0",
  };
}

/** Query params for the report / Excel APIs and for shared links. */
export function reportFilterParams(filters: ReportFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.clientId) params.append("clientId", filters.clientId);
  if (filters.projectId) params.append("projectId", filters.projectId);
  if (filters.startDate) params.append("startDate", filters.startDate);
  if (filters.endDate) params.append("endDate", filters.endDate);
  params.append("includeFixedCharges", filters.includeFixedCharges ? "1" : "0");
  return params;
}

export function sameReportFilters(a: ReportFilters, b: ReportFilters): boolean {
  return reportFilterParams(a).toString() === reportFilterParams(b).toString();
}

/**
 * Calendar day (YYYY-MM-DD) of an API date value. DATE columns arrive as full
 * ISO strings anchored at the SERVER's local midnight, so a plain slice is a day
 * early when the server runs in Israel; reading it in the app timezone is right
 * for both UTC and Israeli servers.
 */
export function toDateOnly(value: string | null | undefined): string {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : appToday(date);
}

export type ReportPeriod = "thisMonth" | "lastMonth" | "thisYear";
type DateRange = Pick<ReportFilters, "startDate" | "endDate">;

/** The quick periods of the report, as calendar days. */
export function reportPeriods(today: string = appToday()): Record<ReportPeriod, DateRange> {
  const startOfMonth = `${today.slice(0, 7)}-01`;
  const endOfLastMonth = addDays(startOfMonth, -1);
  return {
    thisMonth: { startDate: startOfMonth, endDate: today },
    lastMonth: { startDate: `${endOfLastMonth.slice(0, 7)}-01`, endDate: endOfLastMonth },
    thisYear: { startDate: `${today.slice(0, 4)}-01-01`, endDate: today },
  };
}

/** The quick period a date range equals, if any. */
export function matchReportPeriod(range: DateRange, today: string = appToday()): ReportPeriod | null {
  const periods = reportPeriods(today);
  return (
    (Object.keys(periods) as ReportPeriod[]).find(
      (key) => periods[key].startDate === range.startDate && periods[key].endDate === range.endDate
    ) ?? null
  );
}

/** The document a link opens. It ends up in a request path, so only a UUID passes. */
export function readDocumentId(params: ReadableParams): string | null {
  const id = params.get("doc");
  return id && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? id : null;
}
