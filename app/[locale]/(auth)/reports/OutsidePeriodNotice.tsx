"use client";

import { useLocale, useTranslations } from "next-intl";
import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/currency";
import { formatDate } from "@/lib/format";

export interface OutsidePeriod {
  count: number;
  amount: number;
  oldestDate: string;
}

interface OutsidePeriodNoticeProps {
  outside: OutsidePeriod;
  currency: string;
  onShowAll: () => void;
}

/** Unbilled work the chosen period hides — the work that is easiest to forget. */
export function OutsidePeriodNotice({ outside, currency, onShowAll }: OutsidePeriodNoticeProps) {
  const t = useTranslations("Reports");
  const locale = useLocale();
  return (
    <div
      role="status"
      className="mb-6 flex flex-col gap-3 rounded-[var(--radius-card)] border border-primary/40 bg-primary/[0.06] p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
        <div>
          <p className="font-semibold text-foreground">
            {t.rich("billable.outsideTitle", {
              count: outside.count,
              amount: formatCurrency(outside.amount, currency, locale),
              b: (chunks) => <bdi className="tabular-nums">{chunks}</bdi>,
            })}
          </p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t("billable.outsideBody", { date: formatDate(outside.oldestDate, undefined, locale) })}
          </p>
        </div>
      </div>
      <Button onClick={onShowAll} className="shrink-0">
        {t("billable.outsideAction")}
      </Button>
    </div>
  );
}
