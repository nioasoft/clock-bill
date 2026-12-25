import { z } from "zod";

/** YYYY-MM-DD naming a day that exists. A bare pattern lets 2026-02-30 through to Postgres, which answers with a 500. */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export const isoDate = z.string({ message: "נא לבחור תאריך" }).refine(isCalendarDate, "תאריך לא תקין");
