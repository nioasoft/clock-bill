"use client";

import { useTranslations } from "next-intl";
import { LoadError } from "@/components/load-error";

/** The session check failed (offline, server error). Not the same as signed out. */
export function SessionError({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("common");
  return (
    <main id="main-content" tabIndex={-1} className="flex min-h-screen items-center justify-center bg-background p-4">
      <LoadError message={t("sessionError")} onRetry={onRetry} />
    </main>
  );
}
