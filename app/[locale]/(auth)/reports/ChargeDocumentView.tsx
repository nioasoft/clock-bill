"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations, useLocale, NextIntlClientProvider } from "next-intl";
import { STATUS_META, displayStatus, type ChargeDocStatus } from "./statusMeta";
import { showSuccessToast, showErrorToast } from "@/lib/toast";
import { formatDate } from "@/lib/format";
import { formatCurrency } from "@/lib/currency";
import { resolveDocumentLocale, type DocumentLanguage } from "@/lib/document-language";
import { summarizeLines, documentMoney, type SummaryMode, type SummaryLine } from "@/lib/charge-documents";
import { ChargePaymentsPanel } from "./ChargePaymentsPanel";
import { useDocumentMessages } from "@/lib/document-messages";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { asPdfTemplate, printPdfContent, type OnColorText } from "./printStyles";
import { PdfChargeDocument } from "./PdfChargeDocument";
import { createChargePdf, isIosDevice, shareOrDownload } from "./chargePdfFile";
import { DocumentCollection } from "./DocumentCollection";
import { DiscountEditor } from "./DiscountEditor";
import { DocumentShareActions } from "./DocumentShareActions";
import { mergeDraft } from "./numberInput";
import { useApiErrorMessage } from "./useApiErrorMessage";
import { FileDown, Send } from "lucide-react";
import { ChargeDocumentLines, type LineDraft } from "./ChargeDocumentLines";
import { ChargeDocumentDelivery } from "./ChargeDocumentDelivery";
import { ConfirmDialog, RemoveLineDialog } from "./ChargeDocumentDialogs";
import { ChargeDocumentSummary, ChargeDocumentTotals } from "./ChargeDocumentTotals";
import { DocumentLifecycle } from "./DocumentLifecycle";
import { DocumentNotes } from "./DocumentNotes";
import { DocumentLanguageToggle } from "./DocumentLanguageToggle";
import { SegmentedChoice } from "./SegmentedChoice";
import type { BusinessProfile, ChargeDocument, DocumentLine } from "./chargeDocumentTypes";

type LoadState = "loading" | "error" | "ready";

interface ChargeDocumentViewProps {
  documentId: string;
  onChanged?: () => void;
  onClose?: () => void;
  /** When true, prompt the user once (after load) to export a PDF — used right after issuing. */
  autoPromptPdf?: boolean;
}

/**
 * Detail view for a single internal settlement document. Read/edit/act on a
 * charge document depending on its status, with a print-to-PDF export.
 */
export default function ChargeDocumentView({
  documentId,
  onChanged,
  onClose,
  autoPromptPdf = false,
}: ChargeDocumentViewProps) {
  const t = useTranslations("Reports");
  const apiError = useApiErrorMessage();
  const locale = useLocale();
  const [state, setState] = useState<LoadState>("loading");
  const [doc, setDoc] = useState<ChargeDocument | null>(null);
  const [lines, setLines] = useState<DocumentLine[]>([]);
  const [profile, setProfile] = useState<BusinessProfile | null>(null);

  // ── Document language (printed PDF) ──────────────────────────────────────
  // A SAVED charge document prints in the language SNAPSHOTTED at issuance.
  // Legacy docs (null snapshot) fall back to the client's resolved language.
  // A manual He/En toggle overrides per print WITHOUT mutating the snapshot.
  const snapshotLang = (doc?.document_language ?? null) as DocumentLanguage | null;
  const effectiveDefault: DocumentLanguage =
    snapshotLang ??
    resolveDocumentLocale(
      (doc?.client_document_language ?? null) as DocumentLanguage | null,
      doc?.currency || "ILS"
    );
  const [docLangOverride, setDocLangOverride] = useState<DocumentLanguage | null>(null);
  const docLocale: DocumentLanguage = docLangOverride ?? effectiveDefault;
  const docMessages = useDocumentMessages(docLocale);

  // Document-level notes draft (only editable while pending).
  const [notesDraft, setNotesDraft] = useState("");
  // Last notes known to be saved; a refetch must not overwrite newer typing.
  const savedNotes = useRef("");
  const [savingNotes, setSavingNotes] = useState(false);

  // Summary-block grouping (only editable while pending; persisted on the doc).
  const [savingSummary, setSavingSummary] = useState(false);

  // Confirm dialog: a single reusable destructive/neutral confirmation.
  const [confirm, setConfirm] = useState<{
    title: string;
    description: string;
    actionLabel: string;
    destructive: boolean;
    run: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [actionBusy, setActionBusy] = useState(false);

  // Send-to-client state.
  const [sending, setSending] = useState(false);
  const [sendConfirmOpen, setSendConfirmOpen] = useState(false);
  const [noEmailNotice, setNoEmailNotice] = useState(false);
  // Evaluated when the document loads (the clock is not readable during render).
  const [publicLinkIsActive, setPublicLinkIsActive] = useState(false);

  // Post-issue PDF prompt: show a one-time "create PDF now?" dialog after the
  // document first loads. The ref guards against re-showing on later refetches.
  const [pdfPromptOpen, setPdfPromptOpen] = useState(false);
  const pdfPrompted = useRef(false);

  // Bumped to force a refetch after a mutation. The fetch lives in an effect
  // keyed on [documentId, reloadKey] with an `active` guard so an in-flight
  // response from a previous document/key never overwrites newer state.
  const [reloadKey, setReloadKey] = useState(0);
  const refetch = useCallback((): void => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch(`/api/charge-documents/${documentId}`);
        const json = await res.json();
        if (!active) return;
        if (!res.ok || !json.success) {
          setState("error");
          return;
        }
        const document = json.data.document as ChargeDocument;
        setDoc(document);
        setLines(json.data.lines as DocumentLine[]);
        const previousNotes = savedNotes.current;
        const freshNotes = document.notes ?? "";
        savedNotes.current = freshNotes;
        setNotesDraft((draft) => mergeDraft(draft, previousNotes, freshNotes));
        setPublicLinkIsActive(
          Boolean(document.public_token_expires_at) &&
            new Date(document.public_token_expires_at as string).getTime() > Date.now()
        );
        setState("ready");
        // Offer a PDF export once, right after a freshly-issued doc loads.
        if (autoPromptPdf && !pdfPrompted.current) {
          pdfPrompted.current = true;
          setPdfPromptOpen(true);
        }
      } catch {
        if (active) setState("error");
      }
    })();
    return () => {
      active = false;
    };
  }, [documentId, reloadKey, autoPromptPdf]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch("/api/reports/init");
        const json = await res.json();
        if (active && res.ok && json.success && json.profile) {
          setProfile(json.profile as BusinessProfile);
        }
      } catch {
        // Profile is optional — the PDF falls back to defaults without it.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const isPending = doc?.status === "pending";
  const isPartial = doc?.status === "partial";
  const isPaid = doc?.status === "paid";
  const isCanceled = doc?.status === "canceled";
  const isApproved = Boolean(doc?.approved_at);
  // An approved document is locked for editing until the approval is removed.
  const canEditDoc = isPending && !isApproved;
  const canEditDiscount = (isPending || isPartial) && !isApproved;

  const patchDocument = useCallback(
    async (body: Record<string, unknown>): Promise<boolean> => {
      try {
        const res = await fetch(`/api/charge-documents/${documentId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          showErrorToast(apiError(json, t("doc.updateError")));
          return false;
        }
      } catch {
        // Offline or a non-JSON answer: callers only need to know it failed.
        showErrorToast(t("doc.updateError"));
        return false;
      }
      refetch();
      onChanged?.();
      return true;
    },
    [documentId, refetch, onChanged, apiError, t]
  );

  const handleSaveNotes = useCallback(async (): Promise<void> => {
    if (!canEditDoc) return;
    setSavingNotes(true);
    const ok = await patchDocument({ notes: notesDraft });
    if (ok) {
      savedNotes.current = notesDraft;
      showSuccessToast(t("doc.notesSaved"));
    }
    setSavingNotes(false);
  }, [canEditDoc, notesDraft, patchDocument, t]);

  const handleSetSummary = useCallback(
    async (mode: SummaryMode | null): Promise<void> => {
      setSavingSummary(true);
      await patchDocument({ summaryMode: mode });
      setSavingSummary(false);
    },
    [patchDocument]
  );

  const handleSaveLine = useCallback(
    async (lineId: string, draft: LineDraft): Promise<boolean> => {
      const ok = await patchDocument({ editLine: { lineId, ...draft } });
      if (ok) showSuccessToast(t("doc.lineUpdated"));
      return ok;
    },
    [patchDocument, t]
  );

  // Remove-line choice dialog (time-entry lines only): "return to the billable
  // pool" vs "write off — agreed not to bill". Computed (fixed/retainer) lines
  // have no source entry, so they keep the plain confirm.
  const [removeLineTarget, setRemoveLineTarget] = useState<DocumentLine | null>(null);
  const [removingLine, setRemovingLine] = useState(false);

  const runRemoveLine = useCallback(
    async (line: DocumentLine, mode: "return" | "write_off"): Promise<void> => {
      setRemovingLine(true);
      const ok = await patchDocument(
        mode === "write_off" ? { removeLineId: line.id, removeMode: "write_off" } : { removeLineId: line.id }
      );
      if (ok) {
        showSuccessToast(mode === "write_off" ? t("doc.lineWrittenOff") : t("doc.lineRemoved"));
        setRemoveLineTarget(null);
      }
      setRemovingLine(false);
    },
    [patchDocument, t]
  );

  const requestRemoveLine = useCallback(
    (line: DocumentLine): void => {
      if (line.time_entry_id) {
        setRemoveLineTarget(line);
        return;
      }
      setConfirm({
        title: t("doc.removeLineTitle"),
        description: t("doc.removeLineBody", { label: line.label }),
        actionLabel: t("doc.removeLineAction"),
        destructive: true,
        run: async () => {
          const ok = await patchDocument({ removeLineId: line.id });
          if (ok) showSuccessToast(t("doc.lineRemoved"));
        },
      });
    },
    [patchDocument, t]
  );

  const postAction = useCallback(
    async (path: string, successMessage: string, closeAfter: boolean, method: "POST" | "DELETE" = "POST"): Promise<void> => {
      setActionBusy(true);
      try {
        const res = await fetch(`/api/charge-documents/${documentId}/${path}`, {
          method,
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          showErrorToast(apiError(json, t("doc.actionFailed")));
          return;
        }
        showSuccessToast(successMessage);
        if (closeAfter) {
          onChanged?.();
          onClose?.();
        } else {
          refetch();
          onChanged?.();
        }
      } catch {
        showErrorToast(t("doc.actionFailed"));
      } finally {
        setActionBusy(false);
      }
    },
    [documentId, refetch, onChanged, onClose, apiError, t]
  );

  const handleDelete = useCallback(async (): Promise<void> => {
    setActionBusy(true);
    try {
      const res = await fetch(`/api/charge-documents/${documentId}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showErrorToast(apiError(json, t("doc.deleteFailed")));
        return;
      }
      showSuccessToast(t("doc.deleted"));
      onChanged?.();
      onClose?.();
    } catch {
      showErrorToast(t("doc.deleteFailed"));
    } finally {
      setActionBusy(false);
    }
  }, [documentId, onChanged, onClose, apiError, t]);

  const handleSend = useCallback(async (): Promise<void> => {
    setSending(true);
    try {
      const res = await fetch(`/api/charge-documents/${documentId}/send`, { method: "POST" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setSendConfirmOpen(false);
        if (json.error_code === "CLIENT_HAS_NO_EMAIL") {
          setNoEmailNotice(true);
        } else {
          showErrorToast(apiError(json, t("doc.sendError")));
        }
        return;
      }
      setNoEmailNotice(false);
      showSuccessToast(t("doc.sendSuccess"));
      setSendConfirmOpen(false);
      refetch();
    } catch {
      setSendConfirmOpen(false);
      showErrorToast(t("doc.sendError"));
    } finally {
      setSending(false);
    }
  }, [documentId, apiError, t, refetch]);

  const handleRevokePublicLink = useCallback(async (): Promise<void> => {
    try {
      const res = await fetch(`/api/charge-documents/${documentId}/send`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showErrorToast(apiError(json, t("doc.revokeLinkError")));
        return;
      }
      showSuccessToast(t("doc.revokeLinkSuccess"));
      refetch();
    } catch {
      showErrorToast(t("doc.revokeLinkError"));
    }
  }, [documentId, refetch, apiError, t]);

  const runConfirm = useCallback(async (): Promise<void> => {
    if (!confirm) return;
    setConfirmBusy(true);
    try {
      await confirm.run();
    } finally {
      setConfirmBusy(false);
      setConfirm(null);
    }
  }, [confirm]);

  const [exportingPdf, setExportingPdf] = useState(false);
  const handleExportPdf = useCallback((): void => {
    // Guard: the print routine clones `#pdf-content`, which only renders once
    // the document-language messages have loaded. Never print an empty subtree.
    if (!docMessages) return;
    const template = asPdfTemplate(doc?.pdf_template ?? profile?.preferredPdfTemplate);
    const primary = profile?.pdfPrimaryColor || "#A8622D";
    const accent = profile?.pdfAccentColor || "#347B52";
    const primaryText: OnColorText = profile?.pdfPrimaryText === "dark" ? "dark" : "light";
    // Sanitize: collapse "/" and whitespace runs to "_" so it's a safe filename.
    const filename = `${t("doc.pdfFilenamePrefix")}_${doc?.doc_number ?? ""}_${doc?.client_name ?? ""}`
      .replace(/[/\s]+/g, "_")
      .trim();
    // Hebrew documents print RTL, English LTR — keyed on the DOCUMENT locale
    // (the snapshotted language / manual override), not the UI locale.
    const direction = docLocale === "he" ? "rtl" : "ltr";
    // iOS Safari can cut a long document short when printing, so build the file there.
    if (isIosDevice(navigator.userAgent, navigator.maxTouchPoints)) {
      setExportingPdf(true);
      createChargePdf({ template, primary, accent, primaryText, direction, filename })
        .then(shareOrDownload)
        .catch((error: unknown) => {
          console.error("Failed to build the charge document PDF", error);
          showErrorToast(t("doc.pdfExportFailed"));
        })
        .finally(() => setExportingPdf(false));
      return;
    }
    printPdfContent(template, primary, accent, filename, direction, primaryText);
  }, [doc, profile, t, docLocale, docMessages]);

  // ── States ──────────────────────────────────────────────────────────────
  if (state === "loading") {
    return (
      <div className="space-y-4" role="status" aria-busy="true" aria-label={t("tabs.documents")}>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-5 w-32" />
        <div className="space-y-2 pt-4">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    );
  }

  if (state === "error" || !doc) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 p-8 text-center" role="alert">
        <p className="text-foreground font-medium">{t("doc.loadErrorTitle")}</p>
        <p className="text-sm text-muted-foreground">{t("doc.loadErrorBody")}</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={refetch}>
            {t("actions.retry")}
          </Button>
          {onClose && (
            <Button variant="ghost" onClick={onClose}>
              {t("actions.back")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  const status = STATUS_META[displayStatus(doc.status, doc.approved_at)];

  // Full money breakdown: net subtotal → discount → discounted net → VAT → gross.
  const money = documentMoney({
    total: doc.total,
    discountType: (doc.discount_type as "percent" | "amount" | null) ?? null,
    discountValue: doc.discount_value ?? null,
    vatRate: doc.vat_rate_snapshot,
  });
  const hasVat = doc.vat_rate_snapshot != null && doc.vat_rate_snapshot > 0;
  const hasDiscount = money.discountAmount > 0;
  // Optional summary groups (mirrors the printed PDF).
  const summaryMode =
    doc.summary_mode === "project" || doc.summary_mode === "type"
      ? (doc.summary_mode as SummaryMode)
      : null;
  const summary = summaryMode
    ? summarizeLines(lines as unknown as SummaryLine[], summaryMode)
    : [];

  return (
    <div className="space-y-6">
      {onClose && (
        <Button variant="ghost" onClick={onClose} className="-ms-2 -mb-3">
          {t("doc.backToList")}
        </Button>
      )}

      {/* ── Header ── */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <h2 className="text-xl font-semibold text-foreground">
              {t("documents.docNumber", { number: doc.doc_number })}
            </h2>
            <span
              className={`inline-flex items-center rounded-[var(--radius)] border px-2.5 py-0.5 text-xs font-medium ${status.badge}`}
            >
              {t(status.labelKey)}
            </span>
          </div>
          <p className="text-muted-foreground"><bdi>{doc.client_name}</bdi></p>
          <p className="text-sm text-muted-foreground">
            {t("doc.issuedOn", { date: formatDate(doc.issued_at, undefined, locale) })}
            {doc.due_date ? ` · ${t("documents.dueOn", { date: formatDate(doc.due_date, undefined, locale) })}` : ""}
            {doc.approved_at
              ? ` · ${t(doc.approved_by === "client" ? "doc.approvedByClientOn" : "doc.approvedByOwnerOn", { date: formatDate(doc.approved_at, undefined, locale) })}`
              : ""}
            {doc.paid_at ? ` · ${t("doc.paidOn", { date: formatDate(doc.paid_at, undefined, locale) })}` : ""}
          </p>
        </div>
        <div className="text-end">
          <div className="text-xs text-muted-foreground">{hasVat ? t("doc.totalDue") : t("doc.total")}</div>
          <div className="font-mono text-2xl font-bold tabular-nums text-foreground">
            {formatCurrency(money.gross, doc.currency, locale)}
          </div>
          <div className="text-xs text-muted-foreground">
            {hasVat
              ? t("doc.inclVatNote", { rate: Number((doc.vat_rate_snapshot as number).toFixed(2)) })
              : t(profile?.pdfExclVatNote ? "doc.exclVatNote" : "doc.noVatNote")}
          </div>
        </div>
      </div>

      {/* ── Actions: what this screen is opened for, so before the details ── */}
      <div className="flex flex-wrap items-center gap-2">
        {!isCanceled && !isPaid && (
          <Button
            variant={doc.last_sent_at ? "outline" : "default"}
            className="w-full sm:w-auto"
            disabled={sending}
            aria-busy={sending}
            onClick={() => (doc.client_email ? setSendConfirmOpen(true) : setNoEmailNotice(true))}
          >
            <Send className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
            {sending ? t("actions.working") : doc.last_sent_at ? t("doc.resend") : t("doc.sendToClient")}
          </Button>
        )}

        {!isCanceled && (
          <DocumentShareActions
            documentId={documentId}
            docNumber={doc.doc_number}
            language={effectiveDefault}
            onLinkReady={refetch}
          />
        )}

        <Button variant="outline" onClick={handleExportPdf} disabled={!docMessages || exportingPdf}>
          <FileDown className="h-4 w-4" aria-hidden="true" />
          {t("doc.exportPdf")}
        </Button>

        {isPaid && (
          <Button
            variant="outline"
            disabled={sending}
            aria-busy={sending}
            onClick={() => (doc.client_email ? setSendConfirmOpen(true) : setNoEmailNotice(true))}
          >
            {sending ? t("actions.working") : doc.last_sent_at ? t("doc.resend") : t("doc.sendToClient")}
          </Button>
        )}

        {(isPending || isPartial) && !isApproved && (
          <Button
            variant="outline"
            onClick={() =>
              setConfirm({
                title: t("doc.approveConfirmTitle"),
                description: t("doc.approveConfirmBody"),
                actionLabel: t("doc.approveAction"),
                destructive: false,
                run: () => postAction("approve", t("doc.approvedToast"), false),
              })
            }
            disabled={actionBusy}
            aria-busy={actionBusy}
            className="border-success/40 text-success hover:text-success"
          >
            {t("doc.approveAction")}
          </Button>
        )}

        {isApproved && !isPaid && !isCanceled && (
          <Button
            variant="outline"
            onClick={() =>
              setConfirm({
                title: t("doc.unapproveConfirmTitle"),
                description: t("doc.unapproveConfirmBody"),
                actionLabel: t("doc.unapproveAction"),
                destructive: false,
                run: () => postAction("approve", t("doc.unapprovedToast"), false, "DELETE"),
              })
            }
            disabled={actionBusy}
            aria-busy={actionBusy}
          >
            {t("doc.unapproveAction")}
          </Button>
        )}

        {noEmailNotice && (
          <p className="w-full text-sm text-destructive" role="alert">
            {t("doc.sendNoEmail")}
          </p>
        )}
      </div>

      <div className="grid items-start gap-5 min-[87.5rem]:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="min-w-0 space-y-5">
      {!isCanceled && <DocumentLifecycle status={doc.status as ChargeDocStatus} />}

      {isPaid && (
        <p className="rounded-[var(--radius)] border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          {t("doc.lockedNotice")}
        </p>
      )}

      {isApproved && !isPaid && !isCanceled && (
        <p className="rounded-[var(--radius)] border border-success/30 bg-success/[0.06] px-3 py-2 text-sm text-foreground" role="status">
          {t("doc.approvedLockedNotice")}
        </p>
      )}

      {summaryMode && summary.length > 0 && (
        <ChargeDocumentSummary mode={summaryMode} groups={summary} currency={doc.currency} />
      )}

      <ChargeDocumentLines
        lines={lines}
        currency={doc.currency}
        editable={canEditDoc}
        onSave={handleSaveLine}
        onRemove={requestRemoveLine}
      />

      {(hasVat || hasDiscount) && (
        <ChargeDocumentTotals money={money} vatRate={hasVat ? doc.vat_rate_snapshot : null} currency={doc.currency} />
      )}
      </div>

      {/* Money first, then how the document looks. Two columns between phone and wide screens. */}
      <div className="grid items-start gap-5 md:grid-cols-2 min-[87.5rem]:grid-cols-1">
      {/* ── Payments panel (all non-canceled documents) ── */}
      {!isCanceled && (
        <ChargePaymentsPanel
          documentId={documentId}
          currency={doc.currency}
          locale={locale as "he" | "en"}
          onChanged={() => { refetch(); onChanged?.(); }}
        />
      )}

      {(isPending || isPartial) && (
        <DocumentCollection documentId={documentId} doc={doc} onPatch={patchDocument} onReminded={refetch} />
      )}

      <section aria-labelledby="document-settings-title" className="space-y-4 rounded-[var(--radius-card)] border border-border bg-card p-4">
        <h3 id="document-settings-title" className="font-semibold text-foreground">{t("doc.settingsTitle")}</h3>
        {/* The He/En choice applies per print only and does NOT change the saved snapshot. */}
        <DocumentLanguageToggle value={docLocale} onChange={setDocLangOverride} />
        {canEditDoc && (
          <>
            {/* Persisted on the document; the printed PDF mirrors it. */}
            <SegmentedChoice
              label={t("doc.summaryToggle")}
              value={summaryMode ?? "none"}
              disabled={savingSummary}
              onChange={(mode) => void handleSetSummary(mode === "none" ? null : mode)}
              options={[
                { value: "none", label: t("doc.summaryNone") },
                { value: "project", label: t("doc.summaryByProject") },
                { value: "type", label: t("doc.summaryByType") },
              ]}
            />
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={doc.show_date_range}
                onChange={(e) => void patchDocument({ showDateRange: e.target.checked })}
                className="h-5 w-5 shrink-0 rounded border-border accent-primary"
              />
              {t("doc.showDateRangeLabel")}
            </label>
          </>
        )}
        {canEditDiscount && (
          <DiscountEditor
            type={doc.discount_type as "percent" | "amount" | null}
            value={doc.discount_value}
            onSave={(discount) => patchDocument({ discount })}
          />
        )}
      <DocumentNotes
        notes={doc.notes}
        draft={notesDraft}
        editable={canEditDoc}
        saving={savingNotes}
        onChange={setNotesDraft}
        onSave={() => void handleSaveNotes()}
      />
      </section>
      <ChargeDocumentDelivery
        sentAt={doc.last_sent_at}
        sentTo={doc.sent_to_email}
        linkExpiresAt={publicLinkIsActive ? doc.public_token_expires_at : null}
        onRevoke={() =>
          setConfirm({
            title: t("doc.revokeLinkTitle"),
            description: t("doc.revokeLinkBody"),
            actionLabel: t("doc.revokeLinkAction"),
            destructive: true,
            run: handleRevokePublicLink,
          })
        }
      />

        {isPending && !isApproved && (
          <Button
            variant="ghost"
            onClick={() =>
              setConfirm({
                title: t("doc.cancelDocTitle"),
                description: t("doc.cancelDocBody"),
                actionLabel: t("doc.cancelDocAction"),
                destructive: true,
                run: () => postAction("cancel", t("doc.docCanceled"), true),
              })
            }
            disabled={actionBusy}
            aria-busy={actionBusy}
            className="text-destructive hover:text-destructive"
          >
            {t("doc.cancelDocAction")}
          </Button>
        )}

        {isCanceled && (
          <Button
            variant="ghost"
            onClick={() =>
              setConfirm({
                title: t("doc.deleteDocTitle"),
                description: t("doc.deleteDocBody"),
                actionLabel: t("doc.deleteDocAction"),
                destructive: true,
                run: handleDelete,
              })
            }
            disabled={actionBusy}
            aria-busy={actionBusy}
            className="text-destructive hover:text-destructive"
          >
            {t("doc.deleteDocAction")}
          </Button>
        )}
      </div>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.title}
        description={confirm?.description}
        confirmLabel={confirmBusy ? t("actions.working") : confirm?.actionLabel}
        cancelLabel={t("actions.cancel")}
        destructive={confirm?.destructive}
        busy={confirmBusy}
        onConfirm={() => void runConfirm()}
        onClose={() => setConfirm(null)}
      />

      <RemoveLineDialog
        line={removeLineTarget}
        busy={removingLine}
        onChoose={(line, mode) => void runRemoveLine(line, mode)}
        onClose={() => setRemoveLineTarget(null)}
      />

      {/* Right after issuing, once: "export PDF now?" */}
      <ConfirmDialog
        open={pdfPromptOpen}
        title={t("doc.pdfPromptTitle")}
        description={t("doc.pdfPromptBody")}
        confirmLabel={t("doc.pdfPromptConfirm")}
        cancelLabel={t("doc.pdfPromptLater")}
        onConfirm={() => {
          handleExportPdf();
          setPdfPromptOpen(false);
        }}
        onClose={() => setPdfPromptOpen(false)}
      />

      <ConfirmDialog
        open={sendConfirmOpen}
        title={t("doc.sendConfirmTitle")}
        description={t("doc.sendConfirmBody", { email: doc.client_email ?? doc.sent_to_email ?? "" })}
        note={t("doc.sendConfirmSecurity")}
        confirmLabel={sending ? t("actions.working") : t("doc.sendConfirmAction")}
        cancelLabel={t("actions.cancel")}
        busy={sending}
        onConfirm={() => void handleSend()}
        onClose={() => setSendConfirmOpen(false)}
      />

      {/* ── Hidden PDF print block (light/print styling) ──
          Rendered under a nested provider in the DOCUMENT'S language (own
          useTranslations/useLocale). Cloned to <body> by the print routine.
          Gated on docMessages so the subtree is mounted before window.print()
          runs (same 3-layer guard as the ad-hoc report). */}
      {docMessages && (
        <NextIntlClientProvider locale={docLocale} messages={docMessages}>
          <PdfChargeDocument
            doc={{
              ...doc,
              discount_type: doc.discount_type as "percent" | "amount" | null,
            }}
            lines={lines}
            profile={profile}
          />
        </NextIntlClientProvider>
      )}
    </div>
  );
}
