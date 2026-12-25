"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { NextIntlClientProvider, useLocale, useTranslations } from "next-intl";
import { FileDown, FileSpreadsheet, Share2 } from "lucide-react";
import { getPathname } from "@/src/i18n/navigation";
import { showSuccessToast, showErrorToast } from "@/lib/toast";
import { resolveDocumentLocale, type DocumentLanguage } from "@/lib/document-language";
import { useDocumentMessages } from "@/lib/document-messages";
import { appToday } from "@/lib/dates";
import { printPdfContent } from "./printStyles";
import { PdfReportContent } from "./PdfReportContent";
import { StaleReportNotice } from "./StaleReportNotice";
import { useApiErrorMessage } from "./useApiErrorMessage";
import {
  defaultReportFilters,
  reportFilterParams,
  sameReportFilters,
  toDateOnly,
  type ReportFilters,
} from "./reportsUrl";
import { DocumentLanguageToggle } from "./DocumentLanguageToggle";
import { ReportFiltersCard } from "./ReportFiltersCard";
import { ReportResults } from "./ReportResults";
import { LoadPresetDialog, SavePresetDialog } from "./ReportPresetDialogs";
import type { Client, PdfTemplate, Project, ReportData, ReportPreset, UserProfile } from "./reportTypes";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

/** The API returns preset dates as full ISO strings; date inputs need YYYY-MM-DD. */
function normalizePresets(presets: ReportPreset[] | undefined): ReportPreset[] {
  return (presets ?? []).map((preset) => ({
    ...preset,
    startDate: toDateOnly(preset.startDate) || null,
    endDate: toDateOnly(preset.endDate) || null,
  }));
}

export default function AdHocReportTab({
  linkedFilters = null,
}: {
  /** Filters from a shared link: applied and generated on arrival. */
  linkedFilters?: ReportFilters | null;
}) {
  const t = useTranslations("Reports");
  const apiError = useApiErrorMessage();
  const locale = useLocale();
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [listsLoading, setListsLoading] = useState(true);
  const [listsError, setListsError] = useState(false);
  const [reportData, setReportData] = useState<ReportData | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  // The report opens on this month by itself, so the form starts folded.
  const [showFilters, setShowFilters] = useState(false);
  const [showSavePresetDialog, setShowSavePresetDialog] = useState(false);
  const [showLoadPresetDialog, setShowLoadPresetDialog] = useState(false);
  const [presets, setPresets] = useState<ReportPreset[]>([]);
  // What the form shows. May differ from the report on screen until regenerated.
  const [filters, setFilters] = useState<ReportFilters>(() => linkedFilters ?? defaultReportFilters());
  // What the visible report was generated with. Everything derived from the
  // report (period, PDF, Excel, shared link, language) must use this one.
  const [generatedFilters, setGeneratedFilters] = useState<ReportFilters | null>(null);
  const reportFilters = generatedFilters ?? filters;
  const reportSeq = useRef(0);
  const [error, setError] = useState("");
  const [showWorkTimes, setShowWorkTimes] = useState(false);

  // ── Document language (printed PDF / Excel) ──────────────────────────────
  // The generated document renders in the CLIENT's language, not the UI locale.
  // For a single selected client we resolve from its setting+currency; for
  // "all clients" we fall back to the UI locale. A manual He/En toggle can
  // override per print, and the override resets when the client changes.
  const selectedClient = reportFilters.clientId
    ? clients.find((c) => c.id === reportFilters.clientId)
    : undefined;
  const clientDocLocale: DocumentLanguage = selectedClient
    ? resolveDocumentLocale(
        (selectedClient.documentLanguage ?? null) as DocumentLanguage | null,
        selectedClient.currency || "ILS"
      )
    : locale === "en"
      ? "en"
      : "he";

  const [docLangOverride, setDocLangOverride] = useState<DocumentLanguage | null>(null);
  // Reset the manual override whenever the selected client changes.
  useEffect(() => {
    setDocLangOverride(null);
  }, [reportFilters.clientId]);

  const docLocale: DocumentLanguage = docLangOverride ?? clientDocLocale;
  const docMessages = useDocumentMessages(docLocale);

  // Single bootstrap call: profile + clients + projects + presets in one
  // request (one DB transaction) instead of four parallel fetches.
  useEffect(() => {
    const fetchInit = async () => {
      try {
        const response = await fetch("/api/reports/init");
        const data = await response.json();
        if (!data.success) throw new Error("reports init failed");

        if (data.profile) {
          setUserProfile({
            businessName: data.profile.businessName,
            logoUrl: data.profile.logoUrl,
            phone: data.profile.phone,
            email: data.profile.email,
            address: data.profile.address,
            taxId: data.profile.taxId,
            defaultCurrency: data.profile.defaultCurrency,
            preferredPdfTemplate: data.profile.preferredPdfTemplate || "modern",
            pdfPrimaryColor: data.profile.pdfPrimaryColor || "#A8622D",
            pdfAccentColor: data.profile.pdfAccentColor || "#347B52",
          });
        }

        setClients(data.clients || []);
        setProjects(data.projects || []);
        setPresets(normalizePresets(data.presets));
      } catch (error) {
        console.error("Error loading reports init:", error);
        setListsError(true);
      } finally {
        setListsLoading(false);
      }
    };

    fetchInit();
  }, []);

  const runReport = useCallback(
    async (next: ReportFilters): Promise<void> => {
      // Only the latest request may update the screen.
      const seq = ++reportSeq.current;
      setReportLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/reports?${reportFilterParams(next).toString()}`);
        const data = await response.json();
        if (seq !== reportSeq.current) return;
        if (data.success) {
          setReportData(data.report);
          setGeneratedFilters(next);
          // Keep the generated report in focus while leaving the current filter
          // summary one accessible disclosure away.
          setShowFilters(false);
        } else {
          setError(apiError(data, t("report.generateError")));
        }
      } catch (error) {
        if (seq !== reportSeq.current) return;
        console.error("Error generating report:", error);
        setError(t("report.generateError"));
      } finally {
        if (seq === reportSeq.current) setReportLoading(false);
      }
    },
    [apiError, t]
  );

  const generateReport = () => void runReport(filters);

  // Show a report on arrival: the shared link's filters, or this month so far.
  useEffect(() => {
    void runReport(filters);
    // Mount-only: later filter edits must not re-run the link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Resolves true when saved, so the dialog can close. */
  const handleSavePreset = async (name: string): Promise<boolean> => {
    try {
      const response = await fetch("/api/reports/presets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          clientId: filters.clientId || null,
          projectId: filters.projectId || null,
          startDate: filters.startDate || null,
          endDate: filters.endDate || null,
        }),
      });

      const data = await response.json();

      if (data.success) {
        showSuccessToast(t("preset.saved"));

        // Refresh presets list
        const presetsResponse = await fetch("/api/reports/presets");
        const presetsData = await presetsResponse.json();
        if (presetsData.success) {
          setPresets(normalizePresets(presetsData.presets));
        }
        return true;
      } else {
        showErrorToast(apiError(data, t("preset.saveError")));
      }
    } catch (error) {
      console.error("Error saving preset:", error);
      showErrorToast(t("preset.saveError"));
    }
    return false;
  };

  const handleLoadPreset = async (preset: ReportPreset) => {
    const defaults = defaultReportFilters();
    const next: ReportFilters = {
      clientId: preset.clientId || "",
      projectId: preset.projectId || "",
      startDate: preset.startDate || defaults.startDate,
      endDate: preset.endDate || defaults.endDate,
      includeFixedCharges: true,
    };
    setFilters(next);
    setShowLoadPresetDialog(false);
    void runReport(next);
    showSuccessToast(t("preset.loaded"));
  };

  const handleDeletePreset = async (presetId: string) => {
    try {
      const response = await fetch(`/api/reports/presets/${presetId}`, {
        method: "DELETE",
      });

      const data = await response.json();

      if (data.success) {
        showSuccessToast(t("preset.deleted"));

        // Refresh presets list
        const presetsResponse = await fetch("/api/reports/presets");
        const presetsData = await presetsResponse.json();
        if (presetsData.success) {
          setPresets(normalizePresets(presetsData.presets));
        }
      } else {
        showErrorToast(apiError(data, t("preset.deleteError")));
      }
    } catch (error) {
      console.error("Error deleting preset:", error);
      showErrorToast(t("preset.deleteError"));
    }
  };

  const handleExportPdf = () => {
    // Guard: the print routine clones `#pdf-content`, which only renders once
    // the document-language messages have loaded. Never print an empty subtree.
    if (!docMessages) return;
    const template = (userProfile?.preferredPdfTemplate || "modern") as PdfTemplate;
    confirmExportPdf(template);
  };

  const confirmExportPdf = (template: PdfTemplate) => {
    // Delegate to the shared, direction-aware print helper (same routine the
    // charge-document view uses) so RTL/LTR and template styling stay consistent.
    const clientName = reportFilters.clientId
      ? clients.find((c) => c.id === reportFilters.clientId)?.name || "all-clients"
      : "all-clients";
    const dateRange = `${reportFilters.startDate}_to_${reportFilters.endDate}`;
    const pdfFilename = `report_${dateRange}_${clientName}`;
    const primaryColor = userProfile?.pdfPrimaryColor || "#A8622D";
    const accentColor = userProfile?.pdfAccentColor || "#347B52";
    // Hebrew documents print RTL, English LTR — keyed on the DOCUMENT locale
    // (the client's language / manual override), not the freelancer's UI locale.
    printPdfContent(
      template,
      primaryColor,
      accentColor,
      pdfFilename,
      docLocale === "he" ? "rtl" : "ltr"
    );
  };

  const handleExportExcel = async () => {
    try {
      const params = reportFilterParams(reportFilters);
      // Excel headers/labels render in the DOCUMENT locale (client language),
      // not the UI locale. The route builds locale-keyed labels from ?locale=.
      params.append("locale", docLocale);

      // Fetch Excel file from API
      const response = await fetch(`/api/reports/excel?${params.toString()}`);

      if (!response.ok) {
        throw new Error(t("excel.error"));
      }

      // Get blob and create download link
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;

      // Extract filename from Content-Disposition header or use default
      const contentDisposition = response.headers.get("Content-Disposition");
      let filename = `report_${appToday()}.xlsx`;
      if (contentDisposition) {
        const filenameMatch = contentDisposition.match(/filename="?(.+)"?/i);
        if (filenameMatch && filenameMatch[1]) {
          filename = decodeURIComponent(filenameMatch[1]);
        }
      }

      a.download = filename;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      showSuccessToast(t("excel.success"));
    } catch (error) {
      console.error("Error exporting Excel:", error);
      showErrorToast(t("excel.error"));
    }
  };

  const handleShareReport = async () => {
    try {
      const params = reportFilterParams(reportFilters);

      params.set("tab", "report");

      // getPathname keeps the /en prefix for English users.
      const shareUrl = `${window.location.origin}${getPathname({ href: "/reports", locale })}?${params.toString()}`;

      // Copy to clipboard
      await navigator.clipboard.writeText(shareUrl);
      showSuccessToast(t("share.copied"));
    } catch (error) {
      console.error("Error copying link:", error);
      showErrorToast(t("share.error"));
    }
  };

  return (
    <>
      <ReportFiltersCard
        filters={filters}
        clients={clients}
        projects={projects}
        loadingLists={listsLoading}
        listsError={listsError}
        open={showFilters}
        onOpenChange={setShowFilters}
        showWorkTimes={showWorkTimes}
        onShowWorkTimesChange={setShowWorkTimes}
        onChange={setFilters}
        generating={reportLoading}
        onGenerate={(next) => {
          setFilters(next);
          void runReport(next);
        }}
        hasPresets={presets.length > 0}
        onLoadPreset={() => setShowLoadPresetDialog(true)}
        onSavePreset={() => setShowSavePresetDialog(true)}
      />

      {error && (
        <div role="alert" className="mb-6 flex flex-col gap-3 rounded-[var(--radius-card)] border border-destructive/40 bg-destructive/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-destructive">{error}</p>
          <Button variant="outline" onClick={generateReport} disabled={reportLoading} className="shrink-0">
            {t("report.generate")}
          </Button>
        </div>
      )}

      {reportLoading && (
        <div role="status" aria-live="polite" aria-atomic="true" className="space-y-4">
          <span className="sr-only">{t("report.generating")}</span>
          <Skeleton className="h-20 w-full rounded-[var(--radius-card)]" />
          <Skeleton className="h-64 w-full rounded-[var(--radius-card)]" />
        </div>
      )}

      {reportData && !reportLoading && (
        <div className="space-y-5">
          {!sameReportFilters(filters, reportFilters) && <StaleReportNotice onRegenerate={generateReport} />}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Which language the printed PDF / Excel render in (the client's, unless overridden here). */}
            <DocumentLanguageToggle value={docLocale} onChange={setDocLangOverride} />
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => void handleShareReport()} title={t("share.copyTooltip")}>
                <Share2 className="h-4 w-4" aria-hidden="true" />
                {t("share.button")}
              </Button>
              <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => void handleExportExcel()}>
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                {t("excel.button")}
              </Button>
              <Button className="flex-1 sm:flex-none" onClick={handleExportPdf} disabled={!docMessages}>
                <FileDown className="h-4 w-4" aria-hidden="true" />
                {t("pdf.button")}
              </Button>
            </div>
          </div>

          {/* Printable report subtree — rendered under a nested provider in
              the CLIENT's document language (own useTranslations/useLocale).
              Cloned to <body> by the print routine. Gated on docMessages so the
              subtree is mounted before window.print() runs. */}
          {docMessages && (
            <NextIntlClientProvider locale={docLocale} messages={docMessages}>
              <PdfReportContent
                report={reportData}
                userProfile={userProfile}
                filters={reportFilters}
                showWorkTimes={showWorkTimes}
              />
            </NextIntlClientProvider>
          )}

          <ReportResults report={reportData} />
        </div>
      )}

      <SavePresetDialog
        open={showSavePresetDialog}
        onOpenChange={setShowSavePresetDialog}
        filters={filters}
        clients={clients}
        projects={projects}
        onSave={handleSavePreset}
      />
      <LoadPresetDialog
        open={showLoadPresetDialog}
        onOpenChange={setShowLoadPresetDialog}
        presets={presets}
        clients={clients}
        projects={projects}
        onLoad={handleLoadPreset}
        onDelete={handleDeletePreset}
      />
    </>
  );
}
