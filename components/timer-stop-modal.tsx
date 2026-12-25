"use client";

import { useTranslations } from "next-intl";
import { useTimer } from "@/contexts/timer-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function TimerStopModal() {
  const t = useTranslations("Timer");
  const {
    projects,
    runningTimers,
    showStopTimerModal,
    elapsedTimes,
    stopTimerTargetId,
    stopTimerDescription,
    setStopTimerDescription,
    stopTimerNotes,
    setStopTimerNotes,
    stopTimerHours,
    setStopTimerHours,
    stopTimerMinutes,
    setStopTimerMinutes,
    stoppingTimer,
    confirmStopTimer,
    cancelStopTimer,
    stopTimerCanComplete,
    stopTimerMarkDone,
    setStopTimerMarkDone,
  } = useTimer();

  // Several timers can run at once: say which one this is.
  const timer = runningTimers.find((item) => item.id === stopTimerTargetId);
  const project = projects.find((item) => item.id === timer?.projectId);
  const elapsedTime = (stopTimerTargetId && elapsedTimes[stopTimerTargetId]) || "0:00";

  return (
    <Dialog open={showStopTimerModal} onOpenChange={(open) => { if (!open && !stoppingTimer) cancelStopTimer(); }}>
      <DialogContent variant="sheet" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="font-display">{t("stop.title")}</DialogTitle>
        </DialogHeader>

        {/* noValidate: "90 minutes" is a fine correction, not an error. */}
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!stoppingTimer) void confirmStopTimer();
          }}
        >
          <div className="flex items-center justify-between gap-4 rounded-[var(--radius-card)] border border-border bg-background px-4 py-3">
            <div className="min-w-0">
              {project ? (
                <>
                  <p dir="auto" className="truncate text-start text-sm font-semibold text-foreground">{project.name}</p>
                  <p dir="auto" className="truncate text-start text-xs text-muted-foreground">{project.clientName}</p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{t("stop.elapsedLabel")}</p>
              )}
            </div>
            <p
              role="timer"
              aria-label={`${t("stop.elapsedLabel")} ${elapsedTime}`}
              className="shrink-0 font-mono text-2xl font-bold tabular-nums text-accent"
            >
              {elapsedTime}
            </p>
          </div>

          <div>
            <Label htmlFor="stop-description">{t("stop.descriptionLabel")}</Label>
            <Input
              id="stop-description"
              dir="auto"
              value={stopTimerDescription}
              onChange={(e) => setStopTimerDescription(e.target.value)}
              placeholder={t("stop.descriptionPlaceholder")}
              disabled={stoppingTimer}
            />
          </div>

          <div>
            <Label htmlFor="stop-notes">{t("stop.notesLabel")}</Label>
            <Textarea
              id="stop-notes"
              dir="auto"
              rows={2}
              value={stopTimerNotes}
              onChange={(e) => setStopTimerNotes(e.target.value)}
              placeholder={t("stop.notesPlaceholder")}
              disabled={stoppingTimer}
            />
          </div>

          <div role="group" aria-labelledby="stop-duration-label">
            <p id="stop-duration-label" className="mb-1 text-sm font-medium text-foreground">
              {t("stop.adjustDuration")}
            </p>
            <div className="flex items-center gap-5">
              {([
                { id: "stop-hours", label: t("stop.hours"), value: stopTimerHours, set: setStopTimerHours, max: undefined },
                { id: "stop-minutes", label: t("stop.minutes"), value: stopTimerMinutes, set: setStopTimerMinutes, max: 59 },
              ]).map((field) => (
                <div key={field.id} className="flex items-center gap-2">
                  <Input
                    id={field.id}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={field.max}
                    value={field.value}
                    onChange={(e) => field.set(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    className="w-20 text-center font-mono tabular-nums"
                    disabled={stoppingTimer}
                  />
                  <label htmlFor={field.id} className="text-sm text-muted-foreground">{field.label}</label>
                </div>
              ))}
            </div>
          </div>

          {stopTimerCanComplete && (
            <label className="flex min-h-11 cursor-pointer select-none items-center gap-2">
              <input
                type="checkbox"
                checked={stopTimerMarkDone}
                onChange={(e) => setStopTimerMarkDone(e.target.checked)}
                disabled={stoppingTimer}
                className="h-4 w-4 rounded border-border accent-primary"
              />
              <span className="text-sm text-foreground">{t("stop.markDone")}</span>
            </label>
          )}

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={cancelStopTimer} disabled={stoppingTimer}>
              {t("stop.cancel")}
            </Button>
            <Button type="submit" disabled={stoppingTimer}>
              {stoppingTimer ? t("stop.saving") : t("stop.saveButton")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
