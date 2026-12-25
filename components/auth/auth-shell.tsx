"use client";

import { useTranslations } from "next-intl";
import { BrandMark } from "@/components/brand-mark";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { PublicAccessibilityLink } from "@/components/public-accessibility-link";
import { Link } from "@/src/i18n/navigation";

interface AuthShellProps {
  title: string;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
}

/** Shared frame of the sign-in, sign-up and password screens. */
export function AuthShell({ title, subtitle, children }: AuthShellProps) {
  const t = useTranslations("Auth.common");
  const legalLink = "inline-flex min-h-11 items-center hover:text-foreground";
  return (
    <main id="main-content" tabIndex={-1} className="flex min-h-screen items-center justify-center bg-background px-4 py-16 sm:py-12">
      <LocaleSwitcher isCollapsed className="fixed top-4 end-4 z-50" />
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <Link href="/" className="mb-5 inline-flex min-h-11 items-center gap-3 rounded-[var(--radius)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary">
              <BrandMark className="h-6 w-6 text-primary-foreground" />
            </span>
            <span className="font-display text-2xl font-bold text-foreground">{t("appName")}</span>
          </Link>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">{title}</h1>
          {subtitle && <p className="mt-2 text-pretty text-sm text-muted-foreground">{subtitle}</p>}
        </div>

        <div className="rounded-[var(--radius-card)] border border-border bg-card p-5 sm:p-8">{children}</div>

        <p className="flex flex-wrap items-center justify-center gap-x-4 text-xs text-muted-foreground">
          <Link href="/privacy" className={legalLink}>{t("privacyPolicy")}</Link>
          <Link href="/terms" className={legalLink}>{t("termsOfService")}</Link>
          <PublicAccessibilityLink className={legalLink} />
        </p>
      </div>
    </main>
  );
}

/** "or with email" between the Google button and the form. */
export function AuthDivider({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      <span className="h-px flex-1 bg-border" aria-hidden="true" />
      {children}
      <span className="h-px flex-1 bg-border" aria-hidden="true" />
    </div>
  );
}
