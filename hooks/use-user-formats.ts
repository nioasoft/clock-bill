"use client";

import { useCallback } from "react";
import { useLocale } from "next-intl";
import { useProfile } from "@/hooks/use-profile";
import { formatCalendarDate } from "@/lib/date-input";
import { formatDateTime, formatTime, type DateFormat, type TimeFormat } from "@/lib/format";

/** Date/time formatters bound to the preference saved in Settings → Display. */
export function useUserFormats() {
  const locale = useLocale();
  const { data: profile } = useProfile();
  const dateFormat = (profile?.dateFormat ?? undefined) as DateFormat | undefined;
  const timeFormat = (profile?.timeFormat ?? undefined) as TimeFormat | undefined;

  return {
    /** A calendar date (API DATE field). */
    date: useCallback(
      (value: string | null | undefined) => formatCalendarDate(value, dateFormat, locale),
      [dateFormat, locale]
    ),
    /** The clock time of a timestamp. */
    time: useCallback((value: string | Date) => formatTime(value, timeFormat, locale), [timeFormat, locale]),
    /** Date and clock time of a timestamp. */
    dateTime: useCallback(
      (value: string | Date) => formatDateTime(value, { dateFormat, timeFormat }, locale),
      [dateFormat, timeFormat, locale]
    ),
  };
}
