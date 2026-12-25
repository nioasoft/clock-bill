"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import type { RatesStatus as Status } from "@/hooks/use-client-rates";

/** Explains why a form is waiting on the client's rates; silent once they loaded. */
export function RatesStatus({ status, onRetry }: { status: Status; onRetry: () => void }) {
  const t = useTranslations("Timer.rates");
  const tCommon = useTranslations("common");
  if (status === "loading") {
    return <p role="status" className="text-sm text-muted-foreground">{t("loading")}</p>;
  }
  if (status !== "error") return null;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius)] border border-destructive/30 bg-destructive/10 p-3">
      <p className="text-sm text-destructive">{t("error")}</p>
      <Button type="button" variant="outline" onClick={onRetry}>{tCommon("retry")}</Button>
    </div>
  );
}
