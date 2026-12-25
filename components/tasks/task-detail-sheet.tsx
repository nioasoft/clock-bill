"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { messageForError } from "@/lib/api-error";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useTimer } from "@/contexts/timer-context";
import { showSuccessToast, showErrorToast } from "@/lib/toast";
import { type TaskRecord } from "@/lib/tasks-types";
import { allowedTransitions } from "@/lib/tasks-transitions";
import type { TaskStatus } from "@/lib/tasks-types";
import { TaskFormDialog } from "./task-form-dialog";

interface TaskDetailSheetProps {
  task: TaskRecord;
  moveTask: (taskId: string, toStatus: TaskStatus) => Promise<void>;
  onClose: () => void;
  onChanged: () => void;
}

const rowLabelClass = "text-xs font-medium text-muted-foreground";

export function TaskDetailSheet({ task, moveTask, onClose, onChanged }: TaskDetailSheetProps) {
  const tPriority = useTranslations("Tasks.priority");
  const tTransitions = useTranslations("Tasks.transitions");
  const t = useTranslations("Tasks.detail");
  const tToasts = useTranslations("Tasks.toasts");
  const tRoot = useTranslations();
  const locale = useLocale();
  const { runningTimerForTask } = useTimer();
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [moving, setMoving] = useState(false);

  const handleMove = async (toStatus: TaskStatus) => {
    setMoving(true);
    try {
      await moveTask(task.id, toStatus);
      // moveTask updates the board itself; just close the sheet. (For the
      // running-timer case it opens the stop modal and commits after stop.)
      onClose();
    } finally {
      setMoving(false);
    }
  };

  const isTimerRunning = Boolean(runningTimerForTask(task.id));

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const res = await fetch(`/api/tasks/${task.id}`, { method: "DELETE" });
      const data = await res.json();
      if (data.success) {
        showSuccessToast(tToasts("deleted"));
        onChanged();
      } else {
        showErrorToast(data.error_code ? messageForError(data, tRoot) : tToasts("deleteError"));
      }
    } catch (error) {
      console.error("Error deleting task:", error);
      showErrorToast(tToasts("deleteError"));
    } finally {
      setDeleting(false);
    }
  };

  // While editing, render the edit form instead of the detail view.
  if (editing) {
    return (
      <TaskFormDialog
        mode="edit"
        task={task}
        onClose={() => setEditing(false)}
        onSaved={onChanged}
      />
    );
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent variant="sheet">
        <DialogHeader>
          <DialogTitle><bdi>{task.title}</bdi></DialogTitle>
          <DialogDescription>
            <bdi>{task.clientName}</bdi> · <bdi>{task.projectName}</bdi>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {isTimerRunning && (
            <div className="rounded-[var(--radius)] bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">
              {t("timerRunningForTask")}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {allowedTransitions(task.status).map((tr) => (
              <Button
                key={tr.to}
                variant={tr.primary ? "default" : "outline"}
                className="flex-1"
                onClick={() => handleMove(tr.to)}
                disabled={moving}
              >
                {tTransitions(tr.labelKey)}
              </Button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className={rowLabelClass}>{t("rateLabel")}</p>
              <p className="mt-1 text-sm text-foreground">
                {task.rateLabel ?? <span className="text-destructive">{t("missingRate")}</span>}
              </p>
            </div>
            <div>
              <p className={rowLabelClass}>{t("priorityLabel")}</p>
              <p className="mt-1 text-sm text-foreground">{tPriority(task.priority)}</p>
            </div>
            <div>
              <p className={rowLabelClass}>{t("dueDateLabel")}</p>
              <p className="mt-1 text-sm text-foreground">{task.dueDate ? formatDate(task.dueDate, undefined, locale) : "—"}</p>
            </div>
            <div>
              <p className={rowLabelClass}>{t("tagsLabel")}</p>
              {task.tags.length > 0 ? (
                <div className="mt-1 flex flex-wrap gap-2">
                  {task.tags.map((t) => (
                    <span
                      key={t}
                      className="rounded-[var(--radius)] border border-border px-1.5 py-0.5 text-xs text-foreground"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-1 text-sm text-foreground">—</p>
              )}
            </div>
          </div>

          <div>
            <p className={rowLabelClass}>{t("notesLabel")}</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">
              {task.notes?.trim() ? task.notes : "—"}
            </p>
          </div>

          {confirmingDelete ? (
            <div className="rounded-[var(--radius)] border border-destructive/30 bg-destructive/10 p-4">
              <p className="text-sm text-foreground">{t("deleteConfirm")}</p>
              <div className="mt-3 flex justify-end gap-2">
                <Button
                  variant="ghost"
                  onClick={() => setConfirmingDelete(false)}
                  disabled={deleting}
                >
                  {t("cancel")}
                </Button>
                <Button
                  variant="destructive"
                  onClick={handleDelete}
                  disabled={deleting}
                >
                  {deleting ? t("deleting") : t("deleteShort")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex justify-between gap-3 border-t border-border pt-4">
              <Button
                variant="ghost"
                className="text-destructive hover:text-destructive"
                onClick={() => setConfirmingDelete(true)}
              >
                {t("delete")}
              </Button>
              <Button
                variant="outline"
                onClick={() => setEditing(true)}
              >
                {t("edit")}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
