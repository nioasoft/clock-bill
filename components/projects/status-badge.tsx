import { useTranslations } from "next-intl";

const STYLES: Record<string, string> = {
  active: "bg-success/10 text-success",
  paused: "bg-warning/10 text-warning",
  completed: "bg-muted text-foreground",
  archived: "bg-muted text-muted-foreground",
};

/** A project's status, the same everywhere it is shown. */
export function ProjectStatusBadge({ status }: { status: string }) {
  const t = useTranslations("Projects.status");
  const known = status in STYLES ? status : "archived";
  return (
    <span className={`inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${STYLES[known]}`}>{t(known)}</span>
  );
}
