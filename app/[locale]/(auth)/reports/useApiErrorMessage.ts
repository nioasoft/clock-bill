"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { messageForError, type ApiErrorData } from "@/lib/api-error";

/**
 * Localized text for a failed API response. Uses the stable error code; a code
 * without a translation (or no code) gets the caller's localized fallback, never
 * the API's Hebrew-only `message`.
 */
export function useApiErrorMessage(): (data: ApiErrorData | null, fallback: string) => string {
  const t = useTranslations();
  return useCallback(
    (data, fallback) =>
      data?.error_code && t.has(`errors.${data.error_code}`) ? messageForError(data, t) : fallback,
    [t]
  );
}
