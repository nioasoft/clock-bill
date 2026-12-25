"use client";

import { Suspense, useCallback, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppLayout } from "@/components/app-layout";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs } from "@/components/ui/tabs";
import { readReportFilters, resolveReportsTab, type ReportsTab } from "./reportsUrl";

// Each tab is a large screen of its own; load only the one being viewed.
const AdHocReportTab = dynamic(() => import("./AdHocReportTab"), { loading: TabSkeleton });
const BillableTab = dynamic(() => import("./BillableTab"), { loading: TabSkeleton });
const DocumentsTab = dynamic(() => import("./DocumentsTab"), { loading: TabSkeleton });

type BillingStage = "client" | "work" | "document";

const TAB_KEYS: [ReportsTab, string][] = [
  ["billable", "tabs.billable"],
  ["documents", "tabs.documents"],
  ["report", "tabs.report"],
];

export default function SettlementPage() {
  return (
    <AppLayout>
      <PageContainer>
        {/* useSearchParams needs a Suspense boundary for the static prerender. */}
        <Suspense fallback={<TabSkeleton />}>
          <SettlementTabs />
        </Suspense>
      </PageContainer>
    </AppLayout>
  );
}

function TabSkeleton() {
  const t = useTranslations("common");
  return (
    <div className="space-y-3" role="status" aria-busy="true" aria-label={t("loading")}>
      <Skeleton className="h-20 w-full rounded-[var(--radius-card)]" />
      <Skeleton className="h-64 w-full rounded-[var(--radius-card)]" />
    </div>
  );
}

function SettlementTabs() {
  const t = useTranslations("Reports");
  // The URL decides the tab and client, so deep links work on arrival and also
  // when followed from inside this screen (global search, notifications).
  const searchParams = useSearchParams();
  const tab = resolveReportsTab(searchParams);
  const clientId = searchParams.get("clientId") ?? "";
  // Set when a document is freshly issued so the documents tab auto-opens it
  // (and prompts for a PDF). Cleared once the documents tab consumes it.
  const [openDocId, setOpenDocId] = useState<string | null>(null);
  const [billingStage, setBillingStage] = useState<BillingStage>("client");

  const goTo = useCallback((next: ReportsTab, nextClientId = "") => {
    const params = new URLSearchParams({ tab: next });
    if (nextClientId) params.set("clientId", nextClientId);
    window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
  }, []);
  const clearOpenDoc = useCallback(() => setOpenDocId(null), []);

  const activeStage: BillingStage = tab === "documents" ? "document" : billingStage;
  const stageOrder: BillingStage[] = ["client", "work", "document"];
  const activeStageIndex = stageOrder.indexOf(activeStage);

  return (
    <>
      <PageHeader title={t("pageTitle")} />

      {tab !== "report" && (
        <ol
          aria-label={t("workflow.ariaLabel")}
          className="mb-5 grid grid-cols-3 gap-1 rounded-[var(--radius-card)] border border-border bg-card p-1.5 sm:gap-2 sm:p-2"
        >
          {stageOrder.map((stage, index) => {
            const current = index === activeStageIndex;
            const complete = index < activeStageIndex;
            return (
              <li
                key={stage}
                aria-current={current ? "step" : undefined}
                className={`flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-[var(--radius)] px-2 py-2 text-xs font-semibold sm:text-sm ${
                  current
                    ? "bg-primary text-primary-foreground"
                    : complete
                      ? "bg-success/10 text-success"
                      : "text-muted-foreground"
                }`}
              >
                <span aria-hidden="true" className="font-mono tabular-nums">{complete ? "✓" : index + 1}</span>
                <span className="truncate">{t(`workflow.${stage}`)}</span>
              </li>
            );
          })}
        </ol>
      )}

      {/* Tab bar */}
      <div className="mb-6">
        <Tabs
          ariaLabel={t("pageTitle")}
          active={tab}
          onChange={(k) => goTo(k as ReportsTab)}
          tabs={TAB_KEYS.map(([key, labelKey]) => ({ key, label: t(labelKey) }))}
        />
      </div>

      {tab === "billable" && (
        <BillableTab
          initialClientId={clientId}
          onClientPicked={() => goTo("billable")}
          onProgress={setBillingStage}
          onIssued={(id) => {
            setOpenDocId(id);
            setBillingStage("document");
            goTo("documents");
          }}
        />
      )}
      {tab === "documents" && (
        <DocumentsTab
          clientId={clientId}
          onClientChange={(id) => goTo("documents", id)}
          initialOpenId={openDocId}
          onConsumedInitialOpen={clearOpenDoc}
        />
      )}
      {tab === "report" && (
        <AdHocReportTab key={searchParams.toString()} linkedFilters={readReportFilters(searchParams)} />
      )}
    </>
  );
}
