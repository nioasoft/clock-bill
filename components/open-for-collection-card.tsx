"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/src/i18n/navigation";

interface CurrencyTotal { currency: string; outstanding: number; amountLabel: string; overdueLabel: string | null; }
type State = "loading" | "ready" | "error";

/** Dashboard section: per-currency total still open for collection. Renders
 *  null when nothing is outstanding so the section wrapper collapses. */
export function OpenForCollectionCard() {
  const t = useTranslations("Dashboard");
  const [state, setState] = useState<State>("loading");
  const [totals, setTotals] = useState<CurrencyTotal[]>([]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/charge-documents/outstanding");
        const json = await res.json();
        if (!active) return;
        if (!res.ok || !json.success) { setState("error"); return; }
        setTotals(json.data.totals as CurrencyTotal[]);
        setState("ready");
      } catch {
        if (active) setState("error");
      }
    })();
    return () => { active = false; };
  }, []);

  if (state === "loading") {
    return (
      <div className="bg-card border border-border/50 rounded-[var(--radius-card)] p-6">
        <div className="h-5 w-40 bg-muted rounded animate-pulse mb-4" />
        <div className="h-10 w-32 bg-muted rounded animate-pulse" />
      </div>
    );
  }
  if (state === "error") {
    return (
      <div className="bg-card border border-border/50 rounded-[var(--radius-card)] p-6">
        <h3 className="font-display text-xl font-semibold text-foreground mb-2">{t("openForCollection.title")}</h3>
        <p className="text-sm text-muted-foreground">{t("openForCollection.error")}</p>
      </div>
    );
  }
  if (totals.length === 0) return null;

  return (
    <section
      aria-labelledby="open-for-collection-title"
      className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2 rounded-[var(--radius-card)] border border-border bg-card px-4 py-3 sm:px-5"
    >
      <h2 id="open-for-collection-title" className="text-base font-semibold text-foreground">{t("openForCollection.title")}</h2>
      <ul className="order-last flex w-full flex-wrap items-center gap-x-8 gap-y-2 sm:order-none sm:w-auto sm:flex-1">
        {totals.map((c) => (
          <li key={c.currency} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <bdi className="font-mono text-xl font-bold tabular-nums text-foreground">{c.amountLabel}</bdi>
            {c.overdueLabel && (
              <span className="rounded-[var(--radius)] border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive">
                {t("openForCollection.overdue", { amount: `\u2068${c.overdueLabel}\u2069` })}
              </span>
            )}
          </li>
        ))}
      </ul>
      <Link href="/reports?tab=documents" className="inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline">
        {t("openForCollection.viewAll")}
      </Link>
    </section>
  );
}
