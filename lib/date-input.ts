import { appToday } from "@/lib/dates";
import { formatDate, type DateFormat } from "@/lib/format";

/**
 * Calendar date (YYYY-MM-DD) from an API DATE field, for `<input type="date">`.
 * The API serialises DATE columns as the server's local midnight in ISO form;
 * reading it in the app timezone gives the stored day whether the server runs in
 * UTC or in Israel. Empty/invalid input yields "".
 */
export function dateInputValue(value: string | null | undefined): string {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : appToday(date);
}

/** Format an API DATE field without letting the browser timezone shift the day. */
export function formatCalendarDate(
  value: string | null | undefined,
  dateFormat: DateFormat | undefined,
  locale: string
): string {
  const ymd = dateInputValue(value);
  return ymd ? formatDate(new Date(`${ymd}T12:00:00`), dateFormat, locale) : "";
}
