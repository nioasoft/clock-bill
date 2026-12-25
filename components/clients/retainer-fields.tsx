"use client";

import { useLocale, useTranslations } from "next-intl";
import { MonthField } from "@/components/ui/month-field";
import { CURRENCY_SYMBOLS } from "@/lib/currency";
import { appToday } from "@/lib/dates";
import { fieldClass } from "@/lib/form-styles";

export interface RetainerForm {
  isRetainer: boolean;
  retainerHours: string;
  retainerMonthlyFee: string;
  /** YYYY-MM; "" = this month. */
  retainerStartMonth: string;
  hasOverageRate: boolean;
  overageRate: string;
}

export const EMPTY_RETAINER: RetainerForm = {
  isRetainer: false,
  retainerHours: "",
  retainerMonthlyFee: "",
  retainerStartMonth: "",
  hasOverageRate: false,
  overageRate: "",
};

interface RetainerClient {
  isRetainer: boolean;
  retainerHours: number | null;
  retainerMonthlyFee: number | null;
  retainerStartMonth: string | null;
  overageRate: number | null;
}

export function retainerToForm(client: RetainerClient): RetainerForm {
  return {
    isRetainer: Boolean(client.isRetainer),
    retainerHours: client.retainerHours?.toString() ?? "",
    retainerMonthlyFee: client.retainerMonthlyFee?.toString() ?? "",
    // Switched off = switching it back on starts this month, not where it once began.
    retainerStartMonth: client.isRetainer ? client.retainerStartMonth ?? "" : "",
    hasOverageRate: (client.overageRate ?? 0) > 0,
    overageRate: client.overageRate?.toString() ?? "",
  };
}

/** The retainer part of the client create/update request. */
export function retainerPayload(form: RetainerForm) {
  const amount = (value: string): number | undefined => (form.isRetainer && value ? parseFloat(value) : undefined);
  return {
    isRetainer: form.isRetainer,
    retainerHours: amount(form.retainerHours),
    retainerMonthlyFee: amount(form.retainerMonthlyFee),
    retainerStartMonth: form.isRetainer && form.retainerStartMonth ? form.retainerStartMonth : undefined,
    overageRate: form.hasOverageRate ? amount(form.overageRate) : undefined,
  };
}

interface RetainerFieldsProps {
  value: RetainerForm;
  currency: string;
  /** The client is on a retainer already: its open months follow every change. */
  wasRetainer: boolean;
  disabled: boolean;
  onChange: (patch: Partial<RetainerForm>) => void;
}

/** Retainer switch and terms, shared by the client create and edit forms. */
export function RetainerFields({ value, currency, wasRetainer, disabled, onChange }: RetainerFieldsProps) {
  const t = useTranslations("Clients");
  const locale = useLocale();
  const symbol = CURRENCY_SYMBOLS[currency] || "₪";
  const numberField = (
    id: "retainerHours" | "retainerMonthlyFee" | "overageRate",
    label: string,
    step: string,
    hint?: string
  ) => (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-foreground">{label}</label>
      <input
        type="number"
        id={id}
        name={id}
        min="0"
        step={step}
        value={value[id]}
        onChange={(e) => onChange({ [id]: e.target.value })}
        className={`${fieldClass(false)} font-mono`}
        disabled={disabled}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      {hint && <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );

  return (
    <div className="space-y-3">
      <label className="flex min-h-11 cursor-pointer items-center justify-between rounded-[var(--radius)] border border-border bg-background px-4 py-3">
        <span className="text-sm font-medium text-foreground">{t("retainerClient")}</span>
        <input
          type="checkbox"
          name="isRetainer"
          checked={value.isRetainer}
          onChange={(e) => onChange({ isRetainer: e.target.checked })}
          className="h-4 w-4 rounded border-border accent-primary"
          disabled={disabled}
        />
      </label>

      {wasRetainer && !value.isRetainer && (
        <p role="status" className="text-xs text-warning">{t("retainerOffHint")}</p>
      )}

      {value.isRetainer && (
        <div className="space-y-4 rounded-[var(--radius)] border border-border bg-background/50 p-4">
          <p className="text-xs text-muted-foreground">{t("retainerHint")}</p>
          <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
            {numberField("retainerMonthlyFee", t("monthlyAmountLabel", { symbol }), "0.01")}
            {numberField("retainerHours", t("retainerHoursLabel"), "0.5", t("retainerHoursHint"))}
          </div>
          <div>
            <label htmlFor="retainerStartMonth" className="mb-1.5 block text-sm font-medium text-foreground">
              {t("retainerStartLabel")}
            </label>
            <MonthField
              id="retainerStartMonth"
              className="w-full sm:w-auto"
              locale={locale}
              ariaLabel={t("retainerStartLabel")}
              value={value.retainerStartMonth || appToday().slice(0, 7)}
              onChange={(retainerStartMonth) => onChange({ retainerStartMonth })}
            />
            <p className="mt-1 text-xs text-muted-foreground">{t("retainerStartHint")}</p>
          </div>
          <label className="flex min-h-11 cursor-pointer items-center justify-between rounded-[var(--radius)] border border-border bg-background px-4 py-3">
            <span className="text-sm font-medium text-foreground">{t("separateOverageRate")}</span>
            <input
              type="checkbox"
              name="hasOverageRate"
              checked={value.hasOverageRate}
              onChange={(e) => onChange({ hasOverageRate: e.target.checked })}
              className="h-4 w-4 rounded border-border accent-primary"
              disabled={disabled}
            />
          </label>
          {value.hasOverageRate && numberField("overageRate", t("overageHourlyRateLabel", { symbol }), "0.01")}
          {wasRetainer && <p className="text-xs text-muted-foreground">{t("retainerChangeHint")}</p>}
        </div>
      )}
    </div>
  );
}
