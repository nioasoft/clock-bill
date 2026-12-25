"use client";

import { useTranslations } from "next-intl";
import { Play } from "lucide-react";
import { Link } from "@/src/i18n/navigation";
import { Button } from "@/components/ui/button";

/** The common create actions in one row. Phones get two per line. */
export function QuickActionsCard({ onStartTimer }: { onStartTimer: () => void }) {
  const t = useTranslations("Dashboard");
  return (
    <section
      aria-labelledby="quick-actions-title"
      className="mt-3 flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-card p-4 lg:flex-row lg:items-center lg:justify-between"
    >
      <div className="flex items-center gap-2">
        <h2 id="quick-actions-title" className="text-base font-semibold text-foreground">{t("quickActions.title")}</h2>
        <kbd className="hidden rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground lg:inline-block">T</kbd>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <Button onClick={onStartTimer}>
          <Play className="h-4 w-4 fill-current" aria-hidden="true" />
          {t("quickTimer.startButton")}
        </Button>
        <Button asChild variant="outline"><Link href="/entries?new=manual">{t("quickTimer.manualEntryButton")}</Link></Button>
        <Button asChild variant="outline"><Link href="/entries?new=item">{t("billingItem.addButton")}</Link></Button>
        <Button asChild variant="outline"><Link href="/tasks?create=true">{t("task.createButton")}</Link></Button>
      </div>
    </section>
  );
}
