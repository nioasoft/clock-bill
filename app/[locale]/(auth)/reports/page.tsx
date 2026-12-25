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
import { readDocumentId, readReportFilters, resolveReportsTab, type ReportsTab } from "./reportsUrl";

// Each tab is a large screen of its own; load only the one being viewed.
const AdHocReportTab = dynamic(() => import("./AdHocReportTab"), { loading: TabSkeleton });
const BillableTab = dynamic(() => import("./BillableTab"), { loading: TabSkeleton });
const DocumentsTab = dynamic(() => import("./DocumentsTab"), { loading: TabSkeleton });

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
  const openDocId = readDocumentId(searchParams);
  // A document issued just now: the documents tab offers its PDF once.
  const [freshDocId, setFreshDocId] = useState<string | null>(null);

  const goTo = useCallback((next: ReportsTab, nextClientId = "") => {
    const params = new URLSearchParams({ tab: next });
    if (nextClientId) params.set("clientId", nextClientId);
    window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
  }, []);
  // A document has an address of its own, so Back returns to the list and a
  // refresh stays on the document.
  const openDocument = useCallback((id: string | null, forClientId = "") => {
    const params = new URLSearchParams({ tab: "documents" });
    if (forClientId) params.set("clientId", forClientId);
    if (id) params.set("doc", id);
    const url = `${window.location.pathname}?${params.toString()}`;
    if (id) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
    window.scrollTo(0, 0);
  }, []);

  return (
    <>
      <PageHeader title={t("pageTitle")} />

      {/* Tab bar */}
      <div className="mb-4">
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
          onIssued={(id) => {
            setFreshDocId(id);
            openDocument(id);
          }}
        />
      )}
      {tab === "documents" && (
        <DocumentsTab
          clientId={clientId}
          onClientChange={(id) => goTo("documents", id)}
          openId={openDocId}
          onOpenChange={(id) => {
            setFreshDocId(null);
            openDocument(id, clientId);
          }}
          freshId={freshDocId}
        />
      )}
      {tab === "report" && (
        <AdHocReportTab key={searchParams.toString()} linkedFilters={readReportFilters(searchParams)} />
      )}
    </>
  );
}
