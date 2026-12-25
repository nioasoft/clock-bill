"use client";

import { useLocale, useTranslations } from "next-intl";
import { formatCurrency } from "@/lib/currency";

export interface ComputedRow {
  sourceType: "fixed_monthly" | "retainer";
  /** Missing on a retainer: it belongs to the client. */
  projectId?: string;
  periodMonth: string;
  label: string;
  amount: number;
  currency: string;
  /** This exact project + month is already on a document: cannot be billed again. */
  alreadyBilled: boolean;
  /** Due by now: ticked when billing everything unbilled. */
  suggested: boolean;
  /** A legacy line exists for the month but its project is unknown: warn only. */
  possiblyBilled: boolean;
}

/** Computed lines have no id; one project has at most one fixed fee per month. */
export function computedKey(line: ComputedRow): string {
  return `${line.sourceType}|${line.projectId}|${line.periodMonth}`;
}

interface FixedChargeLinesProps {
  lines: ComputedRow[];
  selected: ReadonlySet<string>;
  onToggle: (key: string) => void;
}

export function FixedChargeLines({ lines, selected, onToggle }: FixedChargeLinesProps) {
  const t = useTranslations("Reports");
  const locale = useLocale();
  return (
    <div className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-card">
      <div className="border-b border-border px-4 py-3">
        <h3 className="font-semibold">{t("billable.fixedHeading")}</h3>
      </div>
      <ul className="divide-y divide-border">
        {lines.map((line) => {
          const key = computedKey(line);
          return (
            <li key={key}>
              <label
                className={`flex min-h-[44px] items-start gap-3 p-4 transition-colors ${
                  line.alreadyBilled ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-muted/40"
                }`}
              >
                <input
                  type="checkbox"
                  checked={selected.has(key)}
                  disabled={line.alreadyBilled}
                  onChange={() => onToggle(key)}
                  className="mt-1 h-5 w-5 shrink-0 rounded border-border accent-primary"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">
                    <bdi>{line.label}</bdi>
                  </p>
                  {line.alreadyBilled ? (
                    <span className="mt-1 inline-block rounded-[var(--radius)] bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                      {t("billable.alreadyBilled")}
                    </span>
                  ) : line.possiblyBilled ? (
                    <span className="mt-1 inline-block rounded-[var(--radius)] border border-warning/30 bg-warning/10 px-2 py-0.5 text-xs text-warning">
                      {t("billable.possiblyBilled")}
                    </span>
                  ) : null}
                </div>
                <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-foreground">
                  {formatCurrency(line.amount, line.currency, locale)}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
