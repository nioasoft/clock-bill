import type { LucideIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

export interface StatItem {
  label: string;
  value: number;
  Icon: LucideIcon;
  /** What changed today, shown only when something did. */
  delta?: string | false;
}

/** Figures side by side in one card, instead of a sparse card for each. */
export function StatStrip({ items, columns }: { items: StatItem[]; columns: string }) {
  return (
    // The 1px gaps over the border color draw the dividers at every breakpoint.
    <dl className={`grid gap-px overflow-hidden rounded-[var(--radius-card)] border border-border bg-border ${columns}`}>
      {items.map(({ label, value, Icon, delta }) => (
        <div key={label} className="bg-card px-4 py-3">
          <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {label}
          </dt>
          <dd className="mt-1 flex flex-wrap items-baseline gap-x-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-foreground">{value.toLocaleString("en-US")}</span>
            {delta && <bdi className="text-xs font-medium text-success">{delta}</bdi>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function StatStripSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-6">
      <Skeleton className="h-20 w-full rounded-[var(--radius-card)]" />
      <Skeleton className="h-64 w-full rounded-[var(--radius-card)]" />
    </div>
  );
}
