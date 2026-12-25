"use client";

import { useTranslations } from "next-intl";
import { STATUS_META, type ChargeDocStatus } from "./statusMeta";

const lifecycleStatuses: ChargeDocStatus[] = ["pending", "partial", "paid"];

/** Pending → partially paid → paid. Text labels keep the state understandable without color. */
export function DocumentLifecycle({ status }: { status: ChargeDocStatus }) {
  const t = useTranslations("Reports");
  const currentLifecycleIndex = lifecycleStatuses.indexOf(status);
  return (
    <ol
      aria-label={t("payments.title")}
      className="grid grid-cols-3 overflow-hidden rounded-[var(--radius-card)] border border-border bg-card"
    >
      {lifecycleStatuses.map((lifecycleStatus, index) => {
        const meta = STATUS_META[lifecycleStatus];
        const reached = index <= currentLifecycleIndex;
        const current = index === currentLifecycleIndex;
        return (
          <li
            key={lifecycleStatus}
            aria-current={current ? "step" : undefined}
            className={`flex min-h-14 items-center justify-center gap-2 border-e border-border px-2 py-3 text-center text-sm last:border-e-0 ${
              current ? meta.surface : reached ? "bg-muted/30 text-foreground" : "text-muted-foreground"
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${reached ? meta.dot : "bg-muted"}`}
            />
            <span className={current ? "font-semibold text-foreground" : undefined}>
              {t(meta.labelKey)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
