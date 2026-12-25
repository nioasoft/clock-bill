"use client";

import { useLocale, useTranslations } from "next-intl";
import { ChevronLeft, Users } from "lucide-react";
import { useClients } from "@/hooks/use-clients";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrency } from "@/lib/currency";

interface ClientBalance {
  id: string;
  name: string;
  currency: string;
  isActive: boolean;
  unbilledTotal: number;
}

/**
 * What the billing tab shows before a client is chosen: who has work waiting to
 * be billed, largest first within each currency. Picking a row picks the client.
 */
export function ClientsToBill({ onPick }: { onPick: (clientId: string) => void }) {
  const t = useTranslations("Reports.billable");
  const locale = useLocale();
  const { data, isPending } = useClients<ClientBalance>();

  if (isPending) {
    return (
      <div className="space-y-2" role="status" aria-busy="true" aria-label={t("clientLoading")}>
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full rounded-[var(--radius-card)]" />)}
      </div>
    );
  }

  const waiting = (data ?? [])
    .filter((client) => client.isActive && client.unbilledTotal > 0)
    .sort((a, b) => a.currency.localeCompare(b.currency) || b.unbilledTotal - a.unbilledTotal);

  // Nothing waiting, or the list failed: the picker above still works.
  if (waiting.length === 0) {
    return (
      <div className="rounded-[var(--radius-card)] border border-border bg-card">
        <EmptyState icon={Users} message={t("pickClientPrompt")} />
      </div>
    );
  }

  return (
    <section aria-labelledby="clients-to-bill-title" className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-card">
      <h2 id="clients-to-bill-title" className="border-b border-border px-4 py-3 text-base font-semibold text-foreground">
        {t("waitingTitle")}
      </h2>
      <ul className="divide-y divide-border">
        {waiting.map((client) => (
          <li key={client.id}>
            <button
              type="button"
              onClick={() => onPick(client.id)}
              className="flex min-h-14 w-full items-center gap-4 px-4 py-3 text-start transition-colors hover:bg-card-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span dir="auto" className="min-w-0 flex-1 truncate font-medium text-foreground">{client.name}</span>
              <bdi className="shrink-0 font-mono text-sm font-semibold tabular-nums text-foreground">
                {formatCurrency(client.unbilledTotal, client.currency, locale)}
              </bdi>
              <ChevronLeft className="h-4 w-4 shrink-0 text-muted-foreground ltr:rotate-180" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
