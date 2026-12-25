"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { SettingToggle } from "@/components/settings/setting-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { appToday } from "@/lib/dates";
import { formatDate } from "@/lib/format";
import { daysOverdue } from "@/lib/payment-terms";
import { showErrorToast, showSuccessToast } from "@/lib/toast";
import { Link } from "@/src/i18n/navigation";
import { useApiErrorMessage } from "./useApiErrorMessage";

export interface CollectionDocument {
  status: string;
  due_date: string | null;
  reminders_enabled: boolean;
  last_reminder_at: string | null;
  reminder_count: number;
  last_sent_at: string | null;
  client_email: string | null;
  /** The account-level switch for automatic reminders. */
  payment_reminders_enabled: boolean | null;
}

interface DocumentCollectionProps {
  documentId: string;
  doc: CollectionDocument;
  /** Resolves false when saving failed (the error was already shown). */
  onPatch: (body: { dueDate?: string | null; remindersEnabled?: boolean }) => Promise<boolean>;
  onReminded: () => void;
}

/** Due date and client reminders of an open document. */
export function DocumentCollection({ documentId, doc, onPatch, onReminded }: DocumentCollectionProps) {
  const t = useTranslations("Reports.collection");
  const locale = useLocale();
  const apiError = useApiErrorMessage();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saved = doc.due_date ?? "";
  const dueDate = draft ?? saved;
  const overdue = daysOverdue({ status: doc.status, dueDate: doc.due_date }, appToday());

  const patch = async (body: Parameters<typeof onPatch>[0], success: string) => {
    setBusy(true);
    if (await onPatch(body)) {
      setDraft(null);
      showSuccessToast(success);
    }
    setBusy(false);
  };

  const remind = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/charge-documents/${documentId}/remind`, { method: "POST" });
      const json = await res.json();
      if (res.ok && json.success) {
        showSuccessToast(t("reminderSent", { email: json.data.sentTo }));
        onReminded();
      } else {
        showErrorToast(apiError(json, t("reminderError")));
      }
    } catch {
      showErrorToast(t("reminderError"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="collection-title"
      className="space-y-4 rounded-[var(--radius-card)] border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h3 id="collection-title" className="font-semibold text-foreground">{t("title")}</h3>
        {overdue > 0 && (
          <span className="rounded-[var(--radius)] border border-destructive/30 bg-destructive/10 px-2.5 py-0.5 text-xs font-medium text-destructive">
            {t("overdueDays", { count: overdue })}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <Label htmlFor="document-due-date">{t("dueDate")}</Label>
          <Input
            id="document-due-date"
            type="date"
            className="w-44"
            value={dueDate}
            onChange={(e) => setDraft(e.target.value)}
          />
        </div>
        {dueDate !== saved && (
          <Button
            variant="outline"
            className="min-h-[44px]"
            disabled={busy}
            onClick={() => void patch({ dueDate: dueDate || null }, t("dueDateSaved"))}
          >
            {t("saveDueDate")}
          </Button>
        )}
        <Button variant="outline" className="min-h-[44px]" disabled={busy || !doc.client_email} onClick={() => void remind()}>
          {t("remindNow")}
        </Button>
      </div>
      {!doc.client_email && <p className="text-xs text-muted-foreground">{t("noEmail")}</p>}

      {doc.payment_reminders_enabled ? (
        <SettingToggle
          id="document-reminders"
          label={t("autoReminders")}
          hint={t(!doc.due_date ? "autoNeedsDueDate" : !doc.last_sent_at ? "autoNeedsSend" : "autoHint")}
          checked={doc.reminders_enabled}
          onChange={(remindersEnabled) => void patch({ remindersEnabled }, t("remindersSaved"))}
        />
      ) : (
        <p className="text-xs text-muted-foreground">
          {t.rich("autoOff", {
            link: (chunks) => (
              <Link href="/settings#settings-payments" className="font-medium text-primary hover:underline">{chunks}</Link>
            ),
          })}
        </p>
      )}

      {doc.last_reminder_at && (
        <p className="text-xs text-muted-foreground">
          {t("lastReminder", { date: formatDate(doc.last_reminder_at, undefined, locale), count: doc.reminder_count })}
        </p>
      )}
    </section>
  );
}
