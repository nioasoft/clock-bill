"use client";

import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/src/i18n/navigation";

const SCREENS = [
  { key: "overview", href: "/admin" },
  { key: "users", href: "/admin/users" },
  { key: "stats", href: "/admin/stats" },
] as const;

/** Moves between the admin screens. Looks like the app's Tabs, but these are pages. */
export function AdminNav() {
  const t = useTranslations("Admin.nav");
  const pathname = usePathname();
  return (
    <nav
      aria-label={t("label")}
      className="mb-6 flex w-fit max-w-full gap-1 overflow-x-auto rounded-[var(--radius)] border border-border bg-surface p-1"
    >
      {SCREENS.map(({ key, href }) => {
        const active = pathname === href;
        return (
          <Link
            key={key}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex min-h-11 touch-manipulation items-center whitespace-nowrap rounded-[calc(var(--radius)-2px)] px-4 py-2 text-sm font-semibold transition-[background-color,color] ${
              active
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            {t(key)}
          </Link>
        );
      })}
    </nav>
  );
}
