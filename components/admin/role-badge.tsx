import { useTranslations } from "next-intl";
import { Shield } from "lucide-react";

export function RoleBadge({ role }: { role: string }) {
  const t = useTranslations("Admin.users");
  if (role !== "admin") return <span className="text-xs text-muted-foreground">{t("roleUser")}</span>;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
      <Shield className="h-3 w-3" aria-hidden="true" />
      {t("roleAdmin")}
    </span>
  );
}
