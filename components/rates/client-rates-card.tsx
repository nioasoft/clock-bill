"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { RateDialog, type RateDraft } from "@/components/rates/rate-dialog";
import { RateRows } from "@/components/rates/rate-rows";
import { useRates } from "@/hooks/use-rates";

interface ClientRatesCardProps {
  clientId: string;
  /** Show what applies on this project: client-wide rates and its own. */
  projectId?: string;
  readOnly?: boolean;
}

/** One client's items and hourly rates, edited in place. */
export function ClientRatesCard({ clientId, projectId, readOnly = false }: ClientRatesCardProps) {
  const t = useTranslations("Items");
  const { data, isPending, isError, refetch } = useRates();
  const [draft, setDraft] = useState<RateDraft | null>(null);
  const rates = (data ?? []).filter(
    (r) => r.clientId === clientId && (!projectId || !r.projectId || r.projectId === projectId)
  );

  return (
    <section aria-labelledby="client-rates-title" className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2">
        <h2 id="client-rates-title" className="text-base font-semibold text-foreground">{t("pageTitle")}</h2>
        {!readOnly && (
          <Button size="sm" variant="outline" onClick={() => setDraft({ clientId, projectId })}>{t("add")}</Button>
        )}
      </div>
      {isPending ? (
        <div className="space-y-2 p-4" role="status" aria-label={t("loading")}>
          {[0, 1].map((i) => <Skeleton key={i} className="h-10 w-full" />)}
        </div>
      ) : isError ? (
        <LoadError message={t("loadError")} onRetry={() => void refetch()} />
      ) : rates.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">{t("clientEmpty")}</p>
      ) : (
        <RateRows rates={rates} onEdit={(rate) => setDraft({ rate })} readOnly={readOnly} />
      )}
      {draft && <RateDialog draft={draft} fixedClient onClose={() => setDraft(null)} />}
    </section>
  );
}
