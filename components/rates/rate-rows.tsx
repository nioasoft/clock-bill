"use client";

import { useLocale, useTranslations } from "next-intl";
import { Copy, Pencil } from "lucide-react";
import { formatCurrency } from "@/lib/currency";
import type { CatalogRate } from "@/lib/schemas/rates";

interface RateRowsProps {
  rates: CatalogRate[];
  onEdit: (rate: CatalogRate) => void;
  /** Offered where rates of several clients are managed. */
  onCopy?: (rate: CatalogRate) => void;
  readOnly?: boolean;
}

/** Items and hourly rates as rows: tap a row to edit it. */
export function RateRows({ rates, onEdit, onCopy, readOnly = false }: RateRowsProps) {
  const t = useTranslations("Items");
  const locale = useLocale();
  const iconButton =
    "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius)] text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <ul className="divide-y divide-border">
      {rates.map((rate) => {
        const details = [t(`kind.${rate.kind}`), rate.isDefault && t("defaultBadge"), rate.projectName]
          .filter(Boolean)
          .join(" · ");
        const content = (
          <>
            <span className="min-w-0 flex-1">
              <span dir="auto" className="block truncate text-sm font-medium text-foreground">{rate.name}</span>
              <span className="mt-0.5 block truncate text-xs text-muted-foreground">{details}</span>
            </span>
            <span className="shrink-0 text-end">
              <bdi className="block font-mono text-sm font-semibold tabular-nums text-foreground">{formatCurrency(rate.rate, rate.currency, locale)}</bdi>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {rate.kind === "hourly" ? t("perHour") : t("perUnit", { unit: rate.unit || t("unitFallback") })}
              </span>
            </span>
          </>
        );
        if (readOnly) return <li key={rate.id} className="flex items-center gap-4 px-4 py-3">{content}</li>;
        return (
          <li key={rate.id} className="flex items-center pe-2 transition-colors hover:bg-card-elevated">
            <button
              type="button"
              onClick={() => onEdit(rate)}
              className="group flex min-h-14 min-w-0 flex-1 items-center gap-4 px-4 py-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {content}
              <Pencil className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />
              <span className="sr-only">{t("edit")}</span>
            </button>
            {onCopy && (
              <button type="button" onClick={() => onCopy(rate)} className={iconButton} aria-label={t("copyNamed", { name: rate.name })} title={t("copy")}>
                <Copy className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
