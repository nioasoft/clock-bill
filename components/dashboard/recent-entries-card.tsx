"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/src/i18n/navigation";
import { useUserFormats } from "@/hooks/use-user-formats";

export interface RecentEntry {
  id: string;
  description: string;
  date: string;
  duration: number;
  formattedDuration: string | null;
  formattedAmount: string | null;
  projectId: string;
  projectName: string;
  clientName: string;
}

/** Dashboard section: the last few entries, with whose work each one was. */
export function RecentEntriesCard({ entries }: { entries: RecentEntry[] }) {
  const t = useTranslations("Dashboard.recentEntries");
  const formats = useUserFormats();

  return (
    <section aria-labelledby="recent-entries-title" className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2 sm:px-5">
        <h2 id="recent-entries-title" className="text-base font-semibold text-foreground">{t("title")}</h2>
        <Link href="/entries" className="inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline">
          {t("viewAll")}
        </Link>
      </div>
      <ul className="divide-y divide-border">
        {entries.map((entry) => (
          <li key={entry.id} className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
            <div className="min-w-0">
              <p dir="auto" className="truncate text-sm font-medium text-foreground">{entry.description}</p>
              <p className="mt-0.5 flex min-w-0 gap-1.5 text-xs text-muted-foreground">
                <span className="shrink-0 tabular-nums">{formats.date(entry.date)}</span>
                <span aria-hidden="true">·</span>
                <span dir="auto" className="truncate">{entry.clientName}</span>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <Link href={`/projects/${entry.projectId}`} dir="auto" className="hidden truncate hover:text-foreground hover:underline sm:inline">
                  {entry.projectName}
                </Link>
              </p>
            </div>
            <div className="shrink-0 text-end font-mono tabular-nums">
              <p className="text-sm font-semibold text-foreground"><bdi>{entry.formattedAmount ?? entry.formattedDuration}</bdi></p>
              {entry.formattedAmount && entry.formattedDuration && (
                <p className="mt-0.5 text-xs text-muted-foreground">{entry.formattedDuration}</p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
