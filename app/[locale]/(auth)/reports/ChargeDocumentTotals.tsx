"use client";

import { useLocale, useTranslations } from "next-intl";
import { formatCurrency } from "@/lib/currency";
import type { SummaryMode, documentMoney, summarizeLines } from "@/lib/charge-documents";

interface ChargeDocumentSummaryProps {
  mode: SummaryMode;
  groups: ReturnType<typeof summarizeLines>;
  currency: string;
}

/** Amount per project or per type of work, as printed at the top of the PDF. */
export function ChargeDocumentSummary({ mode, groups, currency }: ChargeDocumentSummaryProps) {
  const t = useTranslations("Reports");
  const locale = useLocale();
  return (
    <div className="overflow-hidden rounded-[var(--radius-card)] border border-border">
      <div className="border-b border-border bg-card-elevated px-3 py-2 text-sm font-medium text-foreground">
        {t("doc.summaryHeading")}
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-muted-foreground">
            <th className="px-3 py-2 text-start font-medium">
              {mode === "project" ? t("doc.summaryColProject") : t("doc.summaryColType")}
            </th>
            <th className="px-3 py-2 text-end font-medium">{t("doc.colAmount")}</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g, i) => (
            <tr key={g.key ?? `__none__${i}`} className="border-b border-border last:border-b-0">
              <td className="px-3 py-2 text-foreground"><bdi>{g.key ?? t("doc.summaryNoProject")}</bdi></td>
              <td className="px-3 py-2 text-end font-mono tabular-nums text-foreground">
                {formatCurrency(g.amount, currency, locale)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface ChargeDocumentTotalsProps {
  money: ReturnType<typeof documentMoney>;
  /** Null when no VAT applies. */
  vatRate: number | null;
  currency: string;
}

/** Subtotal → discount → VAT → amount due. */
export function ChargeDocumentTotals({ money, vatRate, currency }: ChargeDocumentTotalsProps) {
  const t = useTranslations("Reports");
  const locale = useLocale();
  return (
    <div className="flex justify-end">
      <table className="text-sm">
        <tbody>
          <tr>
            <td className="px-3 py-1 text-end text-muted-foreground">{t("doc.subtotal")}</td>
            <td className="px-3 py-1 text-start font-mono tabular-nums text-foreground">
              {formatCurrency(money.netSubtotal, currency, locale)}
            </td>
          </tr>
          {money.discountAmount > 0 && (
            <tr>
              <td className="px-3 py-1 text-end text-muted-foreground">{t("doc.discount")}</td>
              <td className="px-3 py-1 text-start font-mono tabular-nums text-foreground">
                −{formatCurrency(money.discountAmount, currency, locale)}
              </td>
            </tr>
          )}
          {vatRate != null && (
            <tr>
              <td className="px-3 py-1 text-end text-muted-foreground">
                {t("doc.vat", { rate: Number((vatRate).toFixed(2)) })}
              </td>
              <td className="px-3 py-1 text-start font-mono tabular-nums text-foreground">
                {formatCurrency(money.vatAmount, currency, locale)}
              </td>
            </tr>
          )}
          <tr className="border-t border-border">
            <td className="px-3 py-1.5 text-end font-semibold text-foreground">{t("doc.totalDue")}</td>
            <td className="px-3 py-1.5 text-start font-mono font-bold tabular-nums text-foreground">
              {formatCurrency(money.gross, currency, locale)}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
