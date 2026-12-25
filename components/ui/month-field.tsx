"use client";

import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SimpleSelect } from "@/components/ui/simple-select";
import { appToday } from "@/lib/dates";
import { formatMonth, monthOptions, shiftMonth } from "./month-utils";

interface MonthFieldProps {
  /** Month value as "YYYY-MM", or "" when none is chosen. */
  value: string;
  onChange: (value: string) => void;
  /** "he" | "en" — controls the displayed month-name formatting. */
  locale?: string;
  id?: string;
  /** Extra classes on the wrapper (e.g. "w-full"). */
  className?: string;
  ariaLabel?: string;
}

/**
 * Month control: previous / next buttons around a month list. Built from our own
 * controls because `<input type="month">` and showPicker() are missing in some
 * desktop browsers, where the old trigger did nothing.
 */
export function MonthField({ value, onChange, locale = "he", id, className = "", ariaLabel }: MonthFieldProps) {
  const t = useTranslations("common");
  const currentMonth = appToday().slice(0, 7);
  const label = value ? formatMonth(value, locale) : "";
  const step = (delta: number) => onChange(shiftMonth(value || currentMonth, delta));

  return (
    <div role="group" aria-label={ariaLabel} className={`inline-flex min-w-64 items-center gap-1 ${className}`}>
      <Button type="button" variant="outline" size="icon" className="shrink-0" onClick={() => step(-1)} aria-label={t("previousMonth")}>
        <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
      </Button>
      <SimpleSelect
        id={id}
        className="h-11 min-w-0 flex-1"
        value={value}
        onChange={onChange}
        placeholder={t("chooseMonth")}
        aria-label={[ariaLabel, label].filter(Boolean).join(": ") || undefined}
        options={monthOptions(currentMonth, value).map((month) => ({ value: month, label: formatMonth(month, locale) }))}
      />
      <Button type="button" variant="outline" size="icon" className="shrink-0" onClick={() => step(1)} aria-label={t("nextMonth")}>
        <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
      </Button>
      <span className="sr-only" aria-live="polite">{label}</span>
    </div>
  );
}
