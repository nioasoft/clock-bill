"use client";

import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/currency";
import { formatDuration } from "@/lib/format";
import type { EntriesTotals } from "./use-entries-list";

/** Hours and amounts of the whole filter, one amount per currency. */
export function EntriesTotalsRow({ totals }: { totals: EntriesTotals | null }) {
  const t = useTranslations("Entries.list");
  const locale = useLocale();
  if (!totals) return null;
  const amounts = Object.entries(totals.amounts).filter(([, amount]) => amount !== 0);
  return (
    <dl aria-label={t("totalsLabel")} className="order-last flex w-full flex-wrap items-baseline gap-x-6 gap-y-1 border-t border-border pt-3 sm:order-none sm:w-auto sm:flex-1 sm:border-0 sm:pt-0">
      <div className="flex items-baseline gap-2">
        <dt className="text-xs font-semibold text-muted-foreground">{t("totalHours")}</dt>
        <dd className="font-mono text-base font-bold tabular-nums text-foreground">{formatDuration(totals.minutes, locale)}</dd>
      </div>
      {amounts.length > 0 && (
        <div className="flex flex-wrap items-baseline gap-2">
          <dt className="text-xs font-semibold text-muted-foreground">{t("totalAmount")}</dt>
          {amounts.map(([currency, amount]) => (
            <dd key={currency} className="font-mono text-base font-bold tabular-nums text-foreground">
              <bdi>{formatCurrency(amount, currency, locale)}</bdi>
            </dd>
          ))}
        </div>
      )}
    </dl>
  );
}

interface EntriesPagerProps {
  shown: number;
  total: number;
  hasMore: boolean;
  loading: boolean;
  error: boolean;
  onLoadMore: () => void;
}

/** "Showing X of Y" with a way to get the rest. */
export function EntriesPager({ shown, total, hasMore, loading, error, onLoadMore }: EntriesPagerProps) {
  const t = useTranslations("Entries.list");
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
      <p role="status" className="text-sm tabular-nums text-muted-foreground">{t("showing", { shown, total })}</p>
      {error && <p role="alert" className="text-sm text-destructive">{t("loadMoreError")}</p>}
      {hasMore && (
        <Button type="button" variant="outline" onClick={onLoadMore} disabled={loading}>
          {loading ? t("loadingMore") : t("loadMore")}
        </Button>
      )}
    </div>
  );
}
