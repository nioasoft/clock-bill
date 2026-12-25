"use client";

import { Play } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTimer } from "@/contexts/timer-context";

interface ContinuableEntry {
  projectId: string;
  taskId: string | null;
  description: string;
  startTime: string | null;
  endTime: string | null;
  billingKind?: "hourly" | "item";
  rate?: number | null;
  rateLabel?: string | null;
}

/** Start a timer with a past hourly entry's project, task, description and rate. */
export function ContinueEntryButton({ entry }: { entry: ContinuableEntry }) {
  const t = useTranslations("Entries.entry");
  const { startTimerWith, startingTimer } = useTimer();
  const running = entry.startTime !== null && entry.endTime === null;
  if (entry.billingKind === "item" || running) return null;
  return (
    <button
      type="button"
      onClick={() =>
        void startTimerWith({
          projectId: entry.projectId,
          taskId: entry.taskId,
          description: entry.description,
          rate: entry.rate ?? null,
          rateLabel: entry.rateLabel ?? null,
        })
      }
      disabled={startingTimer}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius)] text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
      aria-label={t("continue")}
      title={t("continue")}
    >
      <Play className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
    </button>
  );
}
