"use client";

import { useLocale, useTranslations } from "next-intl";
import type { DailyCount } from "@/lib/admin-view";

/** One column a day. Dates run left to right, in both languages. */
export function RegistrationsChart({ data }: { data: DailyCount[] }) {
  const t = useTranslations("Admin.dashboard");
  const locale = useLocale() === "en" ? "en-US" : "he-IL";
  const max = Math.max(...data.map((d) => d.count), 1);
  const total = data.reduce((sum, d) => sum + d.count, 0);
  const label = (day: string) =>
    new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <section className="rounded-[var(--radius-card)] border border-border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-semibold text-foreground">{t("registrationsTrend")}</h2>
        <p className="text-sm text-muted-foreground">{t("registrationsTotal", { count: total })}</p>
      </div>
      {/* With no sign-ups the total above says it all; don't draw an empty chart. */}
      {total > 0 && (
      <div dir="ltr" className="mt-4">
        <ul className="flex h-40 items-end gap-0.5 border-b border-border sm:gap-1">
          {data.map((d) => {
            const tooltip = t("registrationsTooltip", { date: label(d.day), count: d.count });
            return (
              <li key={d.day} title={tooltip} className="group relative flex h-full min-w-0 flex-1 flex-col justify-end hover:bg-muted/50">
                <span className="sr-only">{tooltip}</span>
                {d.count > 0 && (
                  <>
                    <span aria-hidden="true" className="mb-1 text-center font-mono text-xs tabular-nums text-muted-foreground group-hover:text-foreground">
                      {d.count}
                    </span>
                    <span
                      aria-hidden="true"
                      className="mx-auto block w-full max-w-6 shrink-0 rounded-t-sm bg-primary"
                      // Leaves room above the tallest column for its number.
                      style={{ height: `${(d.count / max) * 82}%` }}
                    />
                  </>
                )}
              </li>
            );
          })}
        </ul>
        <div aria-hidden="true" className="mt-2 flex justify-between text-xs tabular-nums text-muted-foreground">
          {[0, Math.floor((data.length - 1) / 2), data.length - 1].map((i) => (
            <bdi key={i}>{data[i] && label(data[i].day)}</bdi>
          ))}
        </div>
      </div>
      )}
    </section>
  );
}
