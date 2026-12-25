"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

interface DeleteProjectConfirmProps {
  name: string;
  /** Time entries that go with the project; null while unknown. */
  entryCount: number | null;
  /** The server refused: billed entries exist, so archiving is the way out. */
  blocked: boolean;
  canArchive: boolean;
  error: string;
  submitting: boolean;
  onCancel: () => void;
  onDelete: () => void;
  onArchive: () => void;
}

export function DeleteProjectConfirm(props: DeleteProjectConfirmProps) {
  const { name, entryCount, blocked, canArchive, error, submitting, onCancel, onDelete, onArchive } = props;
  const t = useTranslations("Projects");
  return (
    <div className="mb-8 rounded-[var(--radius-card)] border border-destructive/30 bg-card p-6">
      <h2 className="mb-4 text-xl font-semibold text-destructive">{t("delete.title")}</h2>
      {!blocked && (
        <div className="mb-4 space-y-2 text-muted-foreground">
          <p>{t("delete.body", { name })}</p>
          {entryCount !== null && (
            <p className="font-semibold text-foreground">{t("delete.entryCount", { count: entryCount })}</p>
          )}
        </div>
      )}
      {error && (
        <div role="alert" className="mb-4 rounded-[var(--radius-card)] bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button onClick={onCancel} variant="outline" disabled={submitting}>{t("cancel")}</Button>
        {!blocked && (
          <Button onClick={onDelete} disabled={submitting} variant="destructive">
            {submitting ? t("delete.deleting") : t("delete.confirm")}
          </Button>
        )}
        {blocked && canArchive && (
          <Button onClick={onArchive} disabled={submitting}>
            {submitting ? t("archive.archiving") : t("delete.archiveInstead")}
          </Button>
        )}
      </div>
    </div>
  );
}
