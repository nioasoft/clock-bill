"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { DocumentLine } from "./chargeDocumentTypes";

interface ConfirmDialogProps {
  open: boolean;
  title?: string;
  description?: string;
  /** A second, quieter paragraph. */
  note?: string;
  confirmLabel?: string;
  cancelLabel: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  note,
  confirmLabel,
  cancelLabel,
  destructive = false,
  busy = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{cancelLabel}</Button>
          <Button variant={destructive ? "destructive" : "default"} onClick={onConfirm} disabled={busy} aria-busy={busy}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface RemoveLineDialogProps {
  /** The line being removed, or null when closed. */
  line: DocumentLine | null;
  busy: boolean;
  onChoose: (line: DocumentLine, mode: "return" | "write_off") => void;
  onClose: () => void;
}

/** Logged work leaves the document either back to billing or as a write-off. */
export function RemoveLineDialog({ line, busy, onChoose, onClose }: RemoveLineDialogProps) {
  const t = useTranslations("Reports");
  const optionClass =
    "w-full rounded-[var(--radius)] border border-border bg-card px-4 py-3 text-start transition-colors hover:bg-card-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
  return (
    <Dialog open={line !== null} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("doc.removeLineChoiceTitle")}</DialogTitle>
          <DialogDescription>{line ? t("doc.removeLineBody", { label: line.label }) : ""}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <button type="button" disabled={busy} onClick={() => line && onChoose(line, "return")} className={optionClass}>
            <span className="block text-sm font-medium text-foreground">{t("doc.removeLineReturnOption")}</span>
            <span className="block text-xs text-muted-foreground">{t("doc.removeLineReturnHint")}</span>
          </button>
          <button type="button" disabled={busy} onClick={() => line && onChoose(line, "write_off")} className={optionClass}>
            <span className="block text-sm font-medium text-destructive">{t("doc.removeLineWriteOffOption")}</span>
            <span className="block text-xs text-muted-foreground">{t("doc.removeLineWriteOffHint")}</span>
          </button>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t("actions.cancel")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
