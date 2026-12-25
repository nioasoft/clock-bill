/** Helpers for "YYYY-MM" month values. */

/** Localized month name with year, or "—" for an invalid value. */
export function formatMonth(value: string, locale: string): string {
  const [y, m] = value.split("-").map(Number);
  if (!y || !m) return "—";
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "he-IL", {
    month: "long",
    year: "numeric",
  }).format(new Date(y, m - 1, 1));
}

/** Move a month value by `delta` months. */
export function shiftMonth(value: string, delta: number): string {
  const [y, m] = value.split("-").map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/**
 * Months offered by the picker, newest first: a year ahead to five years back,
 * plus the selected month when stepping took it outside that range.
 */
export function monthOptions(currentMonth: string, selected: string): string[] {
  const months = Array.from({ length: 73 }, (_, i) => shiftMonth(currentMonth, 12 - i));
  if (selected && !months.includes(selected)) months.push(selected);
  return months.sort().reverse();
}
