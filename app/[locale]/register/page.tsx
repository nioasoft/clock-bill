import { getTranslations, setRequestLocale } from "next-intl/server";
import { LogIn } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { Link } from "@/src/i18n/navigation";
import { signupsOpen } from "@/lib/signups";
import { RegisterForm } from "./register-form";

export default async function RegisterPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  if (signupsOpen()) return <RegisterForm />;

  const t = await getTranslations("Auth");
  return (
    <AuthShell title={t("register.closed.title")}>
      <div className="space-y-5 text-center">
        <p className="text-pretty text-sm leading-relaxed text-muted-foreground">{t("register.closed.body")}</p>
        <Button asChild className="w-full">
          <Link href="/login">
            <LogIn className="h-4 w-4" aria-hidden="true" />
            {t("login.submit")}
          </Link>
        </Button>
      </div>
    </AuthShell>
  );
}
