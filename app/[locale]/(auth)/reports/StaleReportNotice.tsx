"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

/** Shown when the filters were changed after the visible report was generated. */
export function StaleReportNotice({ onRegenerate }: { onRegenerate: () => void }) {
  const t = useTranslations("Reports");
  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-warning/30 bg-warning/[0.06] p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-sm text-foreground">{t("report.staleNotice")}</p>
      <Button variant="outline" onClick={onRegenerate} className="shrink-0">
        {t("report.regenerate")}
      </Button>
    </div>
  );
}
