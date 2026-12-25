"use client";

import { useState } from "react";
import { createTranslator, useTranslations } from "next-intl";
import { Copy, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDocumentMessages } from "@/lib/document-messages";
import type { DocumentLanguage } from "@/lib/document-language";
import { showErrorToast, showSuccessToast } from "@/lib/toast";
import { copyPendingText, whatsAppShareUrl } from "./shareLink";
import { useApiErrorMessage } from "./useApiErrorMessage";

interface DocumentShareActionsProps {
  documentId: string;
  docNumber: number;
  /** Language the client reads the document in (the message matches it). */
  language: DocumentLanguage;
  /** The link may have just been created: lets the parent refresh its status. */
  onLinkReady: () => void;
}

/** Copy the client's public link, or share it on WhatsApp. No email needed. */
export function DocumentShareActions({ documentId, docNumber, language, onLinkReady }: DocumentShareActionsProps) {
  const t = useTranslations("Reports");
  const apiError = useApiErrorMessage();
  const messages = useDocumentMessages(language);
  const [busy, setBusy] = useState(false);
  // Shown for manual copying when the browser refuses clipboard access.
  const [manualUrl, setManualUrl] = useState<string | null>(null);

  /** Current public link. Shows the error itself and returns null on failure. */
  const fetchLink = async (): Promise<string | null> => {
    try {
      const res = await fetch(`/api/charge-documents/${documentId}/link`, { method: "POST" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showErrorToast(apiError(json, t("doc.linkError")));
        return null;
      }
      onLinkReady();
      return json.data.url as string;
    } catch {
      showErrorToast(t("doc.linkError"));
      return null;
    }
  };

  const copyLink = async () => {
    setBusy(true);
    setManualUrl(null);
    const link = fetchLink();
    try {
      await copyPendingText(
        link.then((url) => {
          if (!url) throw new Error("no link");
          return url;
        })
      );
      showSuccessToast(t("doc.linkCopied"));
    } catch {
      setManualUrl(await link);
    } finally {
      setBusy(false);
    }
  };

  const shareOnWhatsApp = async () => {
    if (!messages) return;
    // Opened inside the click: a window opened after the request is blocked.
    const popup = window.open("", "_blank");
    if (popup) popup.opener = null;
    setBusy(true);
    const url = await fetchLink();
    setBusy(false);
    if (!url) {
      popup?.close();
      return;
    }
    // The bundle is loaded at runtime, so its keys are not known to the types.
    const tDoc = createTranslator({ locale: language, messages, namespace: "Reports" }) as unknown as (
      key: string,
      values: Record<string, string | number>
    ) => string;
    const target = whatsAppShareUrl(tDoc("doc.whatsAppMessage", { number: docNumber, url }));
    if (popup) popup.location.href = target;
    else window.location.href = target;
  };

  return (
    <>
      <Button variant="outline" onClick={() => void copyLink()} disabled={busy} aria-busy={busy}>
        <Copy className="h-4 w-4" aria-hidden="true" />
        {t("doc.copyLink")}
      </Button>
      <Button variant="outline" onClick={() => void shareOnWhatsApp()} disabled={busy || !messages} aria-busy={busy}>
        <MessageCircle className="h-4 w-4" aria-hidden="true" />
        {t("doc.shareWhatsApp")}
      </Button>
      {manualUrl && (
        <div className="w-full">
          <Label htmlFor="doc-public-link">{t("doc.linkManualCopy")}</Label>
          <Input id="doc-public-link" readOnly dir="ltr" value={manualUrl} onFocus={(e) => e.target.select()} />
        </div>
      )}
    </>
  );
}
