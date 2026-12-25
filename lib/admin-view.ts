import { addDays } from "@/lib/dates";

export interface DailyCount {
  day: string;
  count: number;
}

/** The last `days` calendar days up to `today`, with 0 for days that have no row. */
export function fillDailyCounts(rows: readonly DailyCount[], today: string, days: number): DailyCount[] {
  const counts = new Map(rows.map((row) => [row.day, row.count]));
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(today, i - days + 1);
    return { day, count: counts.get(day) ?? 0 };
  });
}

/** Entry durations are stored in minutes: 135 → "2:15". */
export function minutesToClock(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}
