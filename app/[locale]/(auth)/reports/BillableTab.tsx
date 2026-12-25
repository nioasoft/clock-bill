"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { showSuccessToast, showErrorToast } from "@/lib/toast";
import { formatDuration, formatDate } from "@/lib/format";
import { formatCurrency } from "@/lib/currency";
import { appToday } from "@/lib/dates";
import { priceEntry, type EntryPrice } from "@/lib/entry-pricing";
import { sumMoney } from "@/lib/money";
import type { RoundingMode } from "@/lib/rounding";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MonthField } from "@/components/ui/month-field";
import { EmptyState } from "@/components/ui/empty-state";
import { SimpleSelect } from "@/components/ui/simple-select";
import { FileText } from "lucide-react";
import { ClientsToBill } from "./ClientsToBill";
import { computedKey, FixedChargeLines, type ComputedRow } from "./FixedChargeLines";
import { OutsidePeriodNotice, type OutsidePeriod } from "./OutsidePeriodNotice";
import { useApiErrorMessage } from "./useApiErrorMessage";

interface Client {
  id: string;
  name: string;
  currency: string;
}

interface BillableEntryRow {
  id: string;
  description: string;
  notes: string | null;
  date: string;
  billing_kind: "hourly" | "item" | null;
  duration: number;
  quantity: number | null;
  rate: number | null;
  rate_label: string | null;
  unit: string | null;
  item_ref: number | null;
  discount_percent: number | null;
  /** Minutes charged beyond the retainer; null when the client isn't on one. */
  retainer_minutes: number | null;
  project_name: string;
  currency: string;
  // Resolved hourly rounding mode (project override ?? client default) from the API.
  billing_rounding: RoundingMode;
}

interface BillableData {
  entries: BillableEntryRow[];
  computedLines: ComputedRow[];
  /** From the payment terms; null when none are set. */
  defaultDueDate: string | null;
  /** Unbilled work the chosen period hides, or null when there is none. */
  outsidePeriod?: OutsidePeriod | null;
}

type LoadState = "idle" | "loading" | "error" | "ready";

type FilterMode = "month" | "range" | "all";

const MODES: { value: FilterMode; labelKey: string }[] = [
  { value: "month", labelKey: "billable.filterModeMonth" },
  { value: "range", labelKey: "billable.filterModeRange" },
  { value: "all", labelKey: "billable.filterModeAll" },
];

/** Same pricing the server applies when the document is issued. */
function entryPrice(entry: BillableEntryRow): EntryPrice {
  return priceEntry({
    billingKind: entry.billing_kind,
    duration: entry.duration,
    quantity: entry.quantity,
    rate: entry.rate,
    billingRounding: entry.billing_rounding,
    discountPercent: entry.discount_percent,
    retainerMinutes: entry.retainer_minutes,
  });
}

export default function BillableTab({
  initialClientId = "",
  onClientPicked,
  onIssued,
}: {
  /** Client from a deep link: opens on all of their unbilled work, ticked. */
  initialClientId?: string;
  /** The user picked a client by hand, so the deep link no longer applies. */
  onClientPicked?: () => void;
  onIssued?: (documentId: string) => void;
}) {
  const t = useTranslations("Reports");
  const apiError = useApiErrorMessage();
  const locale = useLocale();
  const [clients, setClients] = useState<Client[]>([]);
  const [clientsLoading, setClientsLoading] = useState(true);
  const [clientsError, setClientsError] = useState(false);
  const [clientsReloadKey, setClientsReloadKey] = useState(0);
  const [clientId, setClientId] = useState<string>(initialClientId);
  // A single month (default), an explicit from–to range, or everything unbilled.
  const [filterMode, setFilterMode] = useState<FilterMode>(initialClientId ? "all" : "month");
  // Current month (YYYY-MM) on the app's calendar, not the UTC one.
  const [periodMonth, setPeriodMonth] = useState<string>(() => appToday().slice(0, 7));
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");

  const [state, setState] = useState<LoadState>("idle");
  const [data, setData] = useState<BillableData | null>(null);

  const [selectedEntryIds, setSelectedEntryIds] = useState<Set<string>>(new Set());
  const [selectedComputed, setSelectedComputed] = useState<Set<string>>(new Set());
  const [dueDate, setDueDate] = useState("");
  const [issuing, setIssuing] = useState(false);

  // Bumping this re-triggers the billable fetch (retry button, post-issue reload).
  const [reloadKey, setReloadKey] = useState(0);

  // Reuse the reports bootstrap endpoint so the picker matches the rest of the screen.
  useEffect(() => {
    const fetchClients = async () => {
      setClientsLoading(true);
      setClientsError(false);
      try {
        const response = await fetch("/api/reports/init");
        const json = await response.json();
        if (!json.success) throw new Error("clients load failed");
        setClients(json.clients || []);
      } catch (error) {
        console.error("Error loading clients:", error);
        setClientsError(true);
      } finally {
        setClientsLoading(false);
      }
    };
    fetchClients();
  }, [clientsReloadKey]);

  // A deep link followed while this tab is already open.
  useEffect(() => {
    if (!initialClientId) return;
    setClientId(initialClientId);
    setFilterMode("all");
  }, [initialClientId]);

  // Retry / post-issue reload: bump the key the fetch effect depends on.
  const reloadBillable = () => setReloadKey((k) => k + 1);

  useEffect(() => {
    if (!clientId) {
      setState("idle");
      setData(null);
      return;
    }
    // Range mode needs both ends before it can fetch; until then, stay idle so we
    // don't load the whole unfiltered list.
    const rangeReady = filterMode === "range" && !!fromDate && !!toDate && fromDate <= toDate;
    if (filterMode === "range" && !rangeReady) {
      setState("idle");
      setData(null);
      return;
    }
    let ignore = false;
    setState("loading");
    setSelectedEntryIds(new Set());
    setSelectedComputed(new Set());
    (async () => {
      try {
        const params =
          filterMode === "all"
            ? new URLSearchParams({ clientId, all: "1" })
            : filterMode === "range"
              ? new URLSearchParams({ clientId, from: fromDate, to: toDate })
              : new URLSearchParams({ clientId, periodMonth });
        const res = await fetch(
          `/api/charge-documents/billable?${params.toString()}`
        );
        const json = await res.json();
        // Ignore a response that arrived after client/month changed mid-flight.
        if (ignore) return;
        if (!json.success) throw new Error(json.message || "load failed");
        const loaded = json.data as BillableData;
        setData(loaded);
        setDueDate(loaded.defaultDueDate ?? "");
        // "Everything unbilled" is for billing it all: start with it ticked.
        if (filterMode === "all") {
          setSelectedEntryIds(new Set(loaded.entries.map((e) => e.id)));
          setSelectedComputed(
            new Set(loaded.computedLines.filter((l) => l.suggested && !l.possiblyBilled).map(computedKey))
          );
        }
        setState("ready");
      } catch (error) {
        if (ignore) return;
        console.error("Error loading billable items:", error);
        setState("error");
      }
    })();
    return () => {
      ignore = true;
    };
  }, [clientId, filterMode, periodMonth, fromDate, toDate, reloadKey]);

  const toggleEntry = (id: string) => {
    setSelectedEntryIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleComputed = (key: string) => {
    setSelectedComputed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Select-all over the currently shown entries: select every row when not all
  // are selected, otherwise clear. Operates only on what's loaded/visible.
  const allEntriesSelected =
    !!data && data.entries.length > 0 && data.entries.every((e) => selectedEntryIds.has(e.id));
  const toggleAllEntries = () => {
    if (!data) return;
    setSelectedEntryIds(allEntriesSelected ? new Set() : new Set(data.entries.map((e) => e.id)));
  };

  // The billable endpoint returns a single client's items, so all rows share one currency.
  const clientCurrency = useMemo(() => {
    const row = data?.entries[0] ?? data?.computedLines[0];
    return row?.currency ?? clients.find((c) => c.id === clientId)?.currency ?? "ILS";
  }, [data, clients, clientId]);

  const selectedTotal = useMemo(() => {
    if (!data) return 0;
    // Sum via integer-cents so the footer total matches what the server stores.
    const entryAmounts = data.entries
      .filter((e) => selectedEntryIds.has(e.id))
      .map((e) => entryPrice(e).amount);
    const computedAmounts = data.computedLines
      .filter((l) => selectedComputed.has(computedKey(l)))
      .map((l) => l.amount);
    return sumMoney([...entryAmounts, ...computedAmounts]);
  }, [data, selectedEntryIds, selectedComputed]);

  const selectionCount = selectedEntryIds.size + selectedComputed.size;
  const nothingSelected = selectionCount === 0;


  const handleIssue = async () => {
    if (!data || nothingSelected || issuing) return;
    setIssuing(true);
    try {
      const computedLines = data.computedLines
        .filter((l) => selectedComputed.has(computedKey(l)))
        .map((l) => ({
          sourceType: l.sourceType,
          projectId: l.projectId,
          periodMonth: l.periodMonth,
          label: l.label,
          amount: l.amount,
        }));

      const response = await fetch("/api/charge-documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId,
          timeEntryIds: Array.from(selectedEntryIds),
          computedLines,
          dueDate: dueDate || null,
        }),
      });
      const json = await response.json();

      if (json.success) {
        showSuccessToast(t("billable.issuedToast", { number: json.data.docNumber }));
        setSelectedEntryIds(new Set());
        setSelectedComputed(new Set());
        onIssued?.(json.data.id);
        // Re-fetch so the just-billed entries drop off the list (a second issue would 409).
        reloadBillable();
      } else {
        showErrorToast(apiError(json, t("billable.issueError")));
        // Someone (or another tab) billed part of this already: show the current state.
        if (response.status === 409) reloadBillable();
      }
    } catch (error) {
      console.error("Error issuing charge document:", error);
      showErrorToast(t("billable.issueError"));
    } finally {
      setIssuing(false);
    }
  };

  const hasItems =
    !!data && (data.entries.length > 0 || data.computedLines.length > 0);

  return (
    <div className="pb-36 lg:pb-28">
      {/* Filter bar — compact, inline labels, in a card (matches Entries). */}
      <div className="mb-4 rounded-[var(--radius-card)] border border-border bg-card p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6">
          <div className="flex items-center gap-3">
            <label htmlFor="billClient" className="text-sm font-medium text-foreground whitespace-nowrap">
              {t("billable.clientLabel")}
            </label>
            <SimpleSelect
              id="billClient"
              className="w-full sm:w-60"
              value={clientId}
              onChange={(id) => {
                setClientId(id);
                onClientPicked?.();
              }}
              disabled={clientsLoading}
              placeholder={clientsLoading ? t("billable.clientLoading") : t("billable.clientPlaceholder")}
              options={clients.map((client) => ({ value: client.id, label: client.name }))}
            />
          </div>

          {/* Month vs. date-range mode */}
          <div className="flex rounded-[var(--radius)] border border-border bg-surface p-1">
            {MODES.map((mode) => (
              <button
                key={mode.value}
                type="button"
                aria-pressed={filterMode === mode.value}
                onClick={() => setFilterMode(mode.value)}
                className={`min-h-11 flex-1 whitespace-nowrap rounded-[calc(var(--radius)-2px)] px-3 py-2 text-sm font-semibold transition-colors sm:flex-initial ${
                  filterMode === mode.value ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                {t(mode.labelKey)}
              </button>
            ))}
          </div>

          {filterMode === "month" ? (
            <div className="flex items-center gap-2">
              <label htmlFor="billMonth" className="sr-only sm:not-sr-only sm:whitespace-nowrap sm:text-sm sm:font-medium sm:text-foreground">
                {t("billable.monthLabel")}
              </label>
              <MonthField
                id="billMonth"
                className="w-full sm:w-auto"
                locale={locale}
                ariaLabel={t("billable.monthLabel")}
                value={periodMonth}
                onChange={setPeriodMonth}
              />
            </div>
          ) : filterMode === "range" ? (
            <div className="flex items-center gap-x-4 gap-y-2 flex-wrap">
              <div className="flex items-center gap-2">
                <label htmlFor="billFrom" className="text-sm font-medium text-foreground whitespace-nowrap">
                  {t("billable.fromLabel")}
                </label>
                <input
                  id="billFrom"
                  type="date"
                  value={fromDate}
                  max={toDate || undefined}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="min-h-11 w-40 rounded-[var(--radius)] border border-border px-3 py-2 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="billTo" className="text-sm font-medium text-foreground whitespace-nowrap">
                  {t("billable.toLabel")}
                </label>
                <input
                  id="billTo"
                  type="date"
                  value={toDate}
                  min={fromDate || undefined}
                  onChange={(e) => setToDate(e.target.value)}
                  className="min-h-11 w-40 rounded-[var(--radius)] border border-border px-3 py-2 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>
          ) : null}
        </div>
        {filterMode === "all" && (
          <p className="mt-3 text-xs text-muted-foreground">{t("billable.allNote")}</p>
        )}
        {clientsError && (
          <div role="alert" className="mt-3 flex flex-wrap items-center gap-3">
            <p className="text-sm text-destructive">{t("billable.clientsError")}</p>
            <Button variant="outline" onClick={() => setClientsReloadKey((k) => k + 1)}>
              {t("actions.retry")}
            </Button>
          </div>
        )}
      </div>

      {clientId && state === "ready" && data?.outsidePeriod && data.outsidePeriod.count > 0 && (
        <OutsidePeriodNotice
          outside={data.outsidePeriod}
          currency={clientCurrency}
          onShowAll={() => setFilterMode("all")}
        />
      )}

      {/* States */}
      {!clientId && (
        <ClientsToBill
          onPick={(id) => {
            // The row's amount is everything unbilled, so open exactly that.
            setClientId(id);
            setFilterMode("all");
            onClientPicked?.();
          }}
        />
      )}

      {clientId && state === "loading" && <BillableSkeleton />}

      {clientId && state === "error" && (
        <div className="rounded-[var(--radius-card)] border border-destructive/40 bg-destructive/10 p-6 text-center">
          <p className="text-destructive mb-4">{t("billable.loadError")}</p>
          <Button variant="outline" onClick={reloadBillable} className="min-h-[44px]">
            {t("actions.retry")}
          </Button>
        </div>
      )}

      {clientId && state === "ready" && !hasItems && (
        <div className="rounded-[var(--radius-card)] border border-border bg-card">
          <EmptyState icon={FileText} message={t(data?.outsidePeriod ? "billable.emptyPeriodTitle" : "billable.emptyTitle")} description={data?.outsidePeriod ? undefined : t("billable.emptyBody")} />
        </div>
      )}

      {clientId && state === "ready" && hasItems && data && (
        <div className="space-y-6">
          {/* Unbilled entries */}
          {data.entries.length > 0 && (
            <div className="rounded-[var(--radius-card)] border border-border bg-card overflow-hidden">
              <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-foreground">{t("billable.entriesHeading")}</h2>
                <label className="flex items-center gap-2 cursor-pointer text-sm text-muted-foreground min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={allEntriesSelected}
                    ref={(el) => {
                      if (el) {
                        el.indeterminate =
                          data.entries.some((e) => selectedEntryIds.has(e.id)) && !allEntriesSelected;
                      }
                    }}
                    onChange={toggleAllEntries}
                    className="h-5 w-5 shrink-0 rounded border-border accent-primary"
                  />
                  {t("billable.selectAll")}
                </label>
              </div>
              <ul className="divide-y divide-border">
                {data.entries.map((entry) => {
                  const selected = selectedEntryIds.has(entry.id);
                  const { amount, billedMinutes, chargedMinutes } = entryPrice(entry);
                  const covered = billedMinutes - chargedMinutes;
                  return (
                    <li key={entry.id}>
                      <label className="flex items-start gap-3 px-4 py-3 min-h-[44px] cursor-pointer hover:bg-muted/40 transition-colors">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleEntry(entry.id)}
                          className="mt-1 h-5 w-5 shrink-0 rounded border-border accent-primary"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-baseline gap-2 flex-wrap">
                            <span className="text-sm text-muted-foreground tabular-nums">
                              {formatDate(entry.date, undefined, locale)}
                            </span>
                            <span className="text-sm font-medium text-foreground">
                              <bdi>{entry.project_name}</bdi>
                            </span>
                          </div>
                          <p className="text-sm text-foreground mt-0.5">
                            <bdi>{entry.description}</bdi>
                          </p>
                          {entry.notes && (
                            <p className="text-xs text-muted-foreground mt-0.5">
                              <bdi>{entry.notes}</bdi>
                            </p>
                          )}
                          <div className="flex items-center gap-2 flex-wrap mt-1 text-xs text-muted-foreground">
                            <span>
                              {entry.billing_kind === "item"
                                ? (entry.unit
                                    ? t("units.itemsWithUnit", { count: entry.quantity ?? 0, unit: entry.unit })
                                    : t("units.items", { count: entry.quantity ?? 0 }))
                                : formatDuration(billedMinutes, locale)}
                            </span>
                            {entry.billing_kind !== "item" &&
                              billedMinutes !== entry.duration && (
                                <span className="text-[11px]">
                                  {t("billable.actualDuration", { duration: formatDuration(entry.duration, locale) })}
                                </span>
                              )}
                            {covered > 0 && (
                              <span className="rounded-full bg-success/10 px-1.5 py-0.5 text-[11px] font-medium text-success">
                                {chargedMinutes === 0
                                  ? t("billable.inRetainer")
                                  : t("billable.partlyInRetainer", { duration: formatDuration(covered, locale) })}
                              </span>
                            )}
                            {entry.rate_label && <span>· <bdi>{entry.rate_label}</bdi></span>}
                            {entry.billing_kind === "item" &&
                              entry.item_ref != null && (
                                <span>· {t("units.ref", { ref: entry.item_ref })}</span>
                              )}
                          </div>
                        </div>
                        <span className="font-mono text-sm font-semibold text-foreground tabular-nums whitespace-nowrap">
                          {entry.discount_percent ? (
                            <span className="me-1.5 inline-flex rounded-full bg-success/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-success">
                              {t("billable.discountBadge", { percent: entry.discount_percent })}
                            </span>
                          ) : null}
                          {formatCurrency(amount, entry.currency, locale)}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Computed fixed / retainer lines */}
          {data.computedLines.length > 0 && (
            <FixedChargeLines lines={data.computedLines} selected={selectedComputed} onToggle={toggleComputed} />
          )}

          <div className="rounded-[var(--radius-card)] border border-border bg-card p-4">
            <label htmlFor="billDueDate" className="block text-sm font-medium text-foreground">{t("billable.dueDateLabel")}</label>
            <input
              id="billDueDate"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              aria-describedby="billDueDate-hint"
              className="mt-1.5 min-h-11 w-44 rounded-[var(--radius)] border border-border px-3 py-2 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
            <p id="billDueDate-hint" className="mt-1 text-xs text-muted-foreground">
              {t(data.defaultDueDate ? "billable.dueDateFromTerms" : "billable.dueDateOptional")}
            </p>
          </div>
        </div>
      )}

      {/* Sticky footer — aligns with the content column on desktop by honoring
          the sidebar width (var set in AppLayout); full-width on mobile. */}
      {clientId && state === "ready" && hasItems && <div
        className="fixed inset-x-0 bottom-16 lg:bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur transition-[margin] duration-200 lg:[margin-inline-start:var(--app-sidebar-w)]"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">{t("billable.selectedTotal")}</p>
            <p className="font-mono text-lg font-bold text-foreground tabular-nums">
              {formatCurrency(selectedTotal, clientCurrency, locale)}
            </p>
          </div>
          <Button
            onClick={handleIssue}
            disabled={nothingSelected || issuing}
            className="min-h-[44px]"
          >
            {issuing ? (
              <span className="flex items-center gap-2">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                {t("billable.issuing")}
              </span>
            ) : (
              t("billable.issueButton")
            )}
          </Button>
        </div>
      </div>}
    </div>
  );
}

function BillableSkeleton() {
  return (
    <div className="rounded-[var(--radius-card)] border border-border bg-card overflow-hidden">
      <div className="px-4 py-3 border-b border-border">
        <Skeleton className="h-5 w-32" />
      </div>
      <ul className="divide-y divide-border">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="flex items-start gap-3 p-4">
            <Skeleton className="mt-1 h-5 w-5 shrink-0" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-56" />
            </div>
            <Skeleton className="h-4 w-16" />
          </li>
        ))}
      </ul>
    </div>
  );
}
