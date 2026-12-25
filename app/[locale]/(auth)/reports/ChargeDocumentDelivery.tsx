"use client";

import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";

interface ChargeDocumentDeliveryProps {
  sentAt: string | null;
  sentTo: string | null;
  /** When the client's link stops working; null when there is no working link. */
  linkExpiresAt: string | null;
  onRevoke: () => void;
}

/** When the client got the document and whether their link still opens (it can exist without an email). */
export function ChargeDocumentDelivery({ sentAt, sentTo, linkExpiresAt, onRevoke }: ChargeDocumentDeliveryProps) {
  const t = useTranslations("Reports");
  const locale = useLocale();
  if (!sentAt && !linkExpiresAt) return null;
  // Instants, not calendar days: read them in the viewer's time zone.
  const day = (instant: string) => formatDate(new Date(instant), undefined, locale);

  return (
    <div className="space-y-2 rounded-[var(--radius-card)] border border-border bg-card px-4 py-3 text-xs text-muted-foreground" role="status">
      {sentAt && <p>{t("doc.sentStatus", { date: day(sentAt), email: sentTo ?? "" })}</p>}
      {linkExpiresAt ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p>{t("doc.publicLinkActive", { date: day(linkExpiresAt) })}</p>
          <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={onRevoke}>
            {t("doc.revokeLinkAction")}
          </Button>
        </div>
      ) : (
        <p>{t("doc.publicLinkInactive")}</p>
      )}
    </div>
  );
}
