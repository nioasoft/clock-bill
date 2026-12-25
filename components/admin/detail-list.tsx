import type { ReactNode } from "react";

export interface DetailRow {
  key: string;
  title: ReactNode;
  /** The muted second line. */
  meta?: ReactNode;
  /** A status or a figure at the end of the row. */
  aside?: ReactNode;
}

/** Two-line rows that read the same on a phone and on a wide screen. */
export function DetailList({ rows, empty }: { rows: DetailRow[]; empty: string }) {
  if (rows.length === 0) {
    return <p className="rounded-[var(--radius-card)] border border-border bg-card p-8 text-center text-muted-foreground">{empty}</p>;
  }
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-[var(--radius-card)] border border-border bg-card">
      {rows.map((row) => (
        <li key={row.key} className="flex items-center justify-between gap-4 px-4 py-3">
          <div className="min-w-0">
            <p dir="auto" className="truncate text-start text-sm font-medium text-foreground">{row.title}</p>
            {row.meta && <p className="mt-0.5 truncate text-xs tabular-nums text-muted-foreground">{row.meta}</p>}
          </div>
          {row.aside && <div className="shrink-0">{row.aside}</div>}
        </li>
      ))}
    </ul>
  );
}
