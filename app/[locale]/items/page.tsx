"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Search, Tag } from "lucide-react";
import { Link } from "@/src/i18n/navigation";
import { AppLayout } from "@/components/app-layout";
import { LoadError } from "@/components/load-error";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { RateDialog, type RateDraft } from "@/components/rates/rate-dialog";
import { RateRows } from "@/components/rates/rate-rows";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { SimpleSelect } from "@/components/ui/simple-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs } from "@/components/ui/tabs";
import { useRates } from "@/hooks/use-rates";
import type { CatalogRate, RateKind } from "@/lib/schemas/rates";

type KindFilter = "all" | RateKind;
const KIND_FILTERS: KindFilter[] = ["all", "item", "hourly"];

interface ClientGroup {
  id: string;
  name: string;
  rates: CatalogRate[];
}

/** Rates grouped by client, keeping the order the API sends. */
function groupByClient(rates: CatalogRate[]): ClientGroup[] {
  const groups = new Map<string, ClientGroup>();
  for (const rate of rates) {
    const group = groups.get(rate.clientId) ?? { id: rate.clientId, name: rate.clientName, rates: [] };
    group.rates.push(rate);
    groups.set(rate.clientId, group);
  }
  return [...groups.values()];
}

export default function ItemsPage() {
  const t = useTranslations("Items");
  const { data, isPending, isError, refetch } = useRates();
  const [draft, setDraft] = useState<RateDraft | null>(null);
  const [search, setSearch] = useState("");
  const [clientId, setClientId] = useState("");
  const [kind, setKind] = useState<KindFilter>("all");

  const active = useMemo(() => (data ?? []).filter((r) => r.clientActive), [data]);
  const clients = useMemo(() => groupByClient(active), [active]);
  const groups = useMemo(() => {
    const term = search.trim().toLowerCase();
    return groupByClient(
      active.filter(
        (r) =>
          (!clientId || r.clientId === clientId) &&
          (kind === "all" || r.kind === kind) &&
          (!term || [r.name, r.clientName, r.projectName ?? ""].some((text) => text.toLowerCase().includes(term)))
      )
    );
  }, [active, clientId, kind, search]);

  const newKind: RateKind = kind === "hourly" ? "hourly" : "item";
  const openNew = (forClient = clientId) => setDraft({ clientId: forClient, kind: newKind });

  return (
    <AppLayout>
      <PageContainer maxWidth="max-w-4xl">
        <PageHeader title={t("pageTitle")} inlineAction>
          <Button onClick={() => openNew()}>{t("add")}</Button>
        </PageHeader>

        {isPending ? (
          <div className="space-y-3" role="status" aria-label={t("loading")}>
            <Skeleton className="h-11 w-full" />
            {[0, 1].map((i) => <Skeleton key={i} className="h-48 w-full rounded-[var(--radius-card)]" />)}
          </div>
        ) : isError ? (
          <LoadError message={t("loadError")} onRetry={() => void refetch()} />
        ) : active.length === 0 ? (
          <div className="rounded-[var(--radius-card)] border border-border bg-card">
            <EmptyState icon={Tag} message={t("emptyTitle")} description={t("emptyDescription")} actionLabel={t("add")} onAction={() => openNew()} />
          </div>
        ) : (
          <>
            <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center">
              <div className="relative md:flex-1">
                <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("search")} aria-label={t("search")} className="ps-10" autoComplete="off" />
              </div>
              {clients.length > 1 && (
                <SimpleSelect
                  value={clientId}
                  onChange={setClientId}
                  aria-label={t("client")}
                  className="md:w-52"
                  options={[{ value: "", label: t("allClients") }, ...clients.map((c) => ({ value: c.id, label: c.name }))]}
                />
              )}
              <Tabs
                ariaLabel={t("kindLabel")}
                active={kind}
                onChange={(key) => setKind(key as KindFilter)}
                tabs={KIND_FILTERS.map((key) => ({ key, label: t(`filter.${key}`) }))}
              />
            </div>

            {groups.length === 0 ? (
              <p className="rounded-[var(--radius-card)] border border-border bg-card p-8 text-center text-sm text-muted-foreground" role="status">{t("noResults")}</p>
            ) : (
              <div className="space-y-4">
                {groups.map((group) => (
                  <section key={group.id} aria-labelledby={`items-${group.id}`} className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-card">
                    <div className="flex items-center justify-between gap-3 border-b border-border bg-surface px-4 py-1">
                      <h2 id={`items-${group.id}`} className="min-w-0 text-sm font-semibold text-foreground">
                        <Link href={`/clients/${group.id}?tab=billing`} dir="auto" className="block truncate hover:underline">{group.name}</Link>
                      </h2>
                      <Button size="sm" variant="ghost" className="text-primary hover:text-primary" onClick={() => openNew(group.id)} aria-label={t("addFor", { name: group.name })}>
                        {t("add")}
                      </Button>
                    </div>
                    <RateRows
                      rates={group.rates}
                      onEdit={(rate) => setDraft({ rate })}
                      onCopy={(copyOf) => setDraft({ copyOf })}
                    />
                  </section>
                ))}
              </div>
            )}
          </>
        )}
        {draft && <RateDialog draft={draft} onClose={() => setDraft(null)} />}
      </PageContainer>
    </AppLayout>
  );
}
