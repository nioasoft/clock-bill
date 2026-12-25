"use client";

import { useTranslations } from "next-intl";
import { usePlan } from "@/hooks/use-plan";
import { getTrialPillView } from "@/lib/trial-view";
import { Button } from "@/components/ui/button";

interface TrialCardProps {
  onUpgrade: () => void;
}

/**
 * Dashboard card shown while the user has an active trial or immediately after
 * the trial ends while they're on the free tier. Returns null otherwise.
 */
export function TrialCard({ onUpgrade }: TrialCardProps) {
  const t = useTranslations("Trial");
  const { data } = usePlan();

  if (!data) return null;

  const { plan } = data;
  const view = getTrialPillView(plan.trial);

  const isTrialEnded =
    plan.trial !== null && plan.trial.active === false && plan.tier === "free";

  // Show only when trial is active OR trial just ended on free tier
  if (!view && !isTrialEnded) return null;

  const isActive = view !== null;
  const cardClasses = isActive
    ? "bg-primary/[0.06] border-primary/25"
    : "bg-warning/10 border-warning/30";

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-[var(--radius-card)] border px-4 py-3 ${cardClasses}`}
    >
      <div className="min-w-0">
      <h2 className="text-sm font-semibold text-foreground">
        {isActive ? t("cardHeading") : t("endedHeading")}
      </h2>
      <p className="text-sm text-muted-foreground">
        {isActive
          ? t("cardBody", { days: view!.daysLeft })
          : t("endedBody", { limit: 1 })}
      </p>
      </div>
      <Button onClick={onUpgrade}>{t("cardCta")}</Button>
    </div>
  );
}
