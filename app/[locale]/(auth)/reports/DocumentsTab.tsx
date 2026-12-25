"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download } from "lucide-react";
import { useTranslations, useLocale } from "next-intl";
import { formatDate } from "@/lib/format";
import { formatCurrency } from "@/lib/currency";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/simple-select";
import { Skeleton } from "@/components/ui/skeleton";
import { useClients } from "@/hooks/use-clients";
import { appToday } from "@/lib/dates";
import { daysOverdue } from "@/lib/payment-terms";
import { buildDocumentsCsv, type CsvDocument } from "./documentsCsv";
import ChargeDocumentView from "./ChargeDocumentView";
import { STATUS_META, displayStatus, matchesFilter, type ChargeDocDisplayStatus, type ChargeDocFilter } from "./statusMeta";

interface DocumentRow extends CsvDocument {
  id: string;
  status: string;
  gross: number;
  paid_at: string | null;
  canceled_at: string | null;
  approved_at: string | null;
  approved_by: string | null;
}

/** "Overdue" cuts across the statuses: open, with a due date that passed. */
type ListFilter = ChargeDocFilter | "overdue";

type LoadState = "loading" | "error" | "ready";

function StatusBadge({ display }: { display: ChargeDocDisplayStatus }) {
  const t = useTranslations("Reports");
  const meta = STATUS_META[display];
  return (
    <span
      className={`inline-flex items-center rounded-[var(--radius)] border px-2.5 py-0.5 text-xs font-medium ${meta.badge}`}
    >
      {t(meta.labelKey)}
    </span>
  );
}

/** Status sort order: pending first, then partial, then paid, then canceled. */
const STATUS_ORDER: Record<string, number> = { pending: 0, partial: 1, paid: 2, canceled: 3 };

const FILTER_OPTIONS: { value: ListFilter; labelKey: string }[] = [
  { value: "active", labelKey: "documents.filterActive" },
  { value: "all", labelKey: "documents.filterAll" },
  { value: "overdue", labelKey: "documents.filterOverdue" },
  { value: "pending", labelKey: "status.pending" },
  { value: "approved", labelKey: "status.approved" },
  { value: "partial", labelKey: "status.partial" },
  { value: "paid", labelKey: "status.paid" },
  { value: "canceled", labelKey: "status.canceled" },
];

/** Pending → paid → canceled; within each group, newest doc_number first. */
function sortDocs(rows: DocumentRow[]): DocumentRow[] {
  return [...rows].sort((a, b) => {
    const sa = STATUS_ORDER[a.status] ?? 99;
    const sb = STATUS_ORDER[b.status] ?? 99;
    if (sa !== sb) return sa - sb;
    return b.doc_number - a.doc_number;
  });
}

interface DocumentsTabProps {
  /** Only this client's documents ("" = every client). Lives in the URL. */
  clientId?: string;
  onClientChange?: (clientId: string) => void;
  /** Document id to auto-open on mount (freshly issued); prompts a PDF export. */
  initialOpenId?: string | null;
  /** Called once after the initialOpenId has been consumed (opened). */
  onConsumedInitialOpen?: () => void;
}

/**
 * History of issued internal settlement documents. Lists every document and
 * opens a full ChargeDocumentView (inline) on click.
 */
export default function DocumentsTab({
  clientId = "",
  onClientChange,
  initialOpenId,
  onConsumedInitialOpen,
}: DocumentsTabProps = {}) {
  const t = useTranslations("Reports");
  const locale = useLocale();
  const [state, setState] = useState<LoadState>("loading");
  const [docs, setDocs] = useState<DocumentRow[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  // True only for a doc opened via initialOpenId (freshly issued) — drives the PDF prompt.
  const [autoPrompt, setAutoPrompt] = useState(false);
  const [filter, setFilter] = useState<ListFilter>("active");
  const { data: clients = [] } = useClients<{ id: string; name: string }>();
  const loadSeq = useRef(0);

  // Client-side: the list is already fetched whole (API caps at 5000), so
  // filtering here costs nothing and avoids a refetch per selection.
  // ponytail: move to the API only if doc counts approach that cap.
  const visible = useMemo(
    () =>
      docs
        .map((doc) => ({ doc, display: displayStatus(doc.status, doc.approved_at), overdue: daysOverdue({ status: doc.status, dueDate: doc.due_date }, appToday()) }))
        .filter(({ display, overdue }) => (filter === "overdue" ? overdue > 0 : matchesFilter(display, filter))),
    [docs, filter]
  );

  const load = useCallback(async (): Promise<void> => {
    // Only the latest request may update the list (the client can change mid-load).
    const seq = ++loadSeq.current;
    try {
      const params = clientId ? `?${new URLSearchParams({ clientId }).toString()}` : "";
      const res = await fetch(`/api/charge-documents${params}`);
      const json = await res.json();
      if (seq !== loadSeq.current) return;
      if (!res.ok || !json.success) {
        setState("error");
        return;
      }
      setDocs(sortDocs(json.data as DocumentRow[]));
      setState("ready");
    } catch {
      if (seq === loadSeq.current) setState("error");
    }
  }, [clientId]);

  // Manual retry: reset to the loading skeleton, then refetch.
  const retry = useCallback((): void => {
    setState("loading");
    void load();
  }, [load]);

  useEffect(() => {
    // A client filter change starts over: list, skeleton, and any open document.
    setState("loading");
    setOpenId(null);
    void load();
  }, [load]);

  // Auto-open a freshly-issued document once, then hand the flag back to the shell.
  useEffect(() => {
    if (!initialOpenId) return;
    setOpenId(initialOpenId);
    setAutoPrompt(true);
    onConsumedInitialOpen?.();
  }, [initialOpenId, onConsumedInitialOpen]);

  // Exactly the rows on screen, so the filters choose what the accountant gets.
  const exportCsv = () => {
    const csv = buildDocumentsCsv(
      visible.map(({ doc, display }) => ({ doc, status: t(STATUS_META[display].labelKey) })),
      ["number", "date", "dueDate", "client", "status", "currency", "net", "vat", "gross", "outstanding"].map((key) =>
        t(`documents.csv.${key}`)
      )
    );
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `documents_${appToday()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // ── Detail view (inline) ──────────────────────────────────────────────────
  if (openId) {
    return (
      <ChargeDocumentView
        documentId={openId}
        autoPromptPdf={autoPrompt}
        onChanged={() => void load()}
        onClose={() => {
          setOpenId(null);
          setAutoPrompt(false);
        }}
      />
    );
  }

  // ── Loading ───────────────────────────────────────────────────────────────
  if (state === "loading") {
    return (
      <div className="space-y-3" role="status" aria-label={t("tabs.documents")} aria-busy="true">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-20 w-full rounded-[var(--radius-card)]" />
        ))}
      </div>
    );
  }

  // ── Error ─────────────────────────────────────────────────────────────────
  if (state === "error") {
    return (
      <div className="flex flex-col items-center justify-center gap-3 p-8 text-center" role="alert">
        <p className="text-foreground font-medium">{t("documents.loadErrorTitle")}</p>
        <p className="text-sm text-muted-foreground">{t("documents.loadErrorBody")}</p>
        <Button variant="outline" onClick={retry} className="min-h-[44px]">
          {t("actions.retry")}
        </Button>
      </div>
    );
  }

  // ── Empty ─────────────────────────────────────────────────────────────────
  if (docs.length === 0 && !clientId) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 p-10 text-center">
        <p className="text-lg font-medium text-foreground">{t("documents.emptyTitle")}</p>
        <p className="text-sm text-muted-foreground max-w-sm">
          {t.rich("documents.emptyBody", {
            tab: (chunks) => <span className="text-foreground">{chunks}</span>,
          })}
        </p>
      </div>
    );
  }

  // ── Success ───────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
        <div className="sm:w-64">
          <Label htmlFor="documents-client-filter">{t("documents.clientFilterLabel")}</Label>
          <SimpleSelect
            id="documents-client-filter"
            value={clientId}
            onChange={(id) => onClientChange?.(id)}
            options={[
              { value: "", label: t("filters.allClients") },
              ...clients.map((client) => ({ value: client.id, label: client.name })),
            ]}
          />
        </div>
        <div className="sm:w-64">
        <Label htmlFor="documents-status-filter">{t("documents.filterLabel")}</Label>
        <SimpleSelect
          id="documents-status-filter"
          value={filter}
          onChange={(value) => setFilter(value as ListFilter)}
          options={FILTER_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) }))}
        />
        </div>
        <Button variant="outline" onClick={exportCsv} disabled={visible.length === 0} className="col-span-2">
          <Download className="h-4 w-4" aria-hidden="true" />
          {t("documents.exportCsv")}
        </Button>
      </div>
      {visible.length !== docs.length && (
        <p className="text-xs text-muted-foreground">
          <bdi>{t("documents.showingCount", { shown: visible.length, total: docs.length })}</bdi>
        </p>
      )}

      {visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 p-10 text-center">
          <p className="text-lg font-medium text-foreground">{t(docs.length === 0 ? "documents.noClientDocsTitle" : "documents.noMatchTitle")}</p>
          <p className="text-sm text-muted-foreground">{t("documents.noMatchBody")}</p>
          <Button
            variant="outline"
            onClick={() => {
              setFilter("all");
              // Nothing at all for this client: only clearing the client helps.
              if (docs.length === 0) onClientChange?.("");
            }}
            className="mt-2 min-h-[44px]"
          >
            {t("documents.showAll")}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map(({ doc: d, display, overdue }) => {
            const meta = STATUS_META[display];
            return (
            <button
              key={d.id}
              type="button"
              onClick={() => setOpenId(d.id)}
              className={`flex min-h-14 w-full flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-border p-4 text-start transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${meta.surface}`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground">{t("documents.docNumber", { number: d.doc_number })}</span>
                  <StatusBadge display={display} />
                  {overdue > 0 && (
                    <span className="inline-flex items-center rounded-[var(--radius)] border border-destructive/30 bg-destructive/10 px-2.5 py-0.5 text-xs font-medium text-destructive">
                      {t("collection.overdueDays", { count: overdue })}
                    </span>
                  )}
                </div>
                <div className="text-sm text-muted-foreground">
                  <bdi>{d.client_name}</bdi> · {formatDate(d.issued_at, undefined, locale)}
                  {d.due_date && d.outstanding > 0 && d.status !== "canceled" && <> · {t("documents.dueOn", { date: formatDate(d.due_date, undefined, locale) })}</>}
                </div>
              </div>
              <div className="text-end">
                <div className="font-mono text-lg font-semibold tabular-nums text-foreground"><bdi>{formatCurrency(d.gross, d.currency, locale)}</bdi></div>
                {d.status === "partial" && (
                  <div className="text-xs text-muted-foreground">
                    <bdi>{t("doc.outstandingShort", { amount: formatCurrency(d.outstanding, d.currency, locale) })}</bdi>
                  </div>
                )}
              </div>
            </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
