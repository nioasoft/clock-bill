"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/src/i18n/navigation";
import { CheckCircle2 } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { useAuthErrorMessage } from "@/lib/auth/error-messages";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldMessage } from "@/components/ui/field-message";

export default function ForgotPasswordPage() {
  const t = useTranslations("Auth");
  const resolveAuthError = useAuthErrorMessage();
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess(false);
    setLoading(true);

    try {
      const { error: authError } = await authClient.requestPasswordReset({
        email,
        redirectTo: "/reset-password",
      });

      if (authError) {
        setError(resolveAuthError(authError, t("forgot.errors.requestFailed")));
      } else {
        setSuccess(true);
      }
    } catch {
      setError(t("common.networkError"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell title={t("forgot.title")} subtitle={t("forgot.subtitle")}>
          {success ? (
            <div className="space-y-6">
              <div className="rounded-[var(--radius)] bg-accent/5 border border-accent/20 p-6" role="status">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
                  <p className="text-sm text-foreground">
                    {t("forgot.successMessage")}
                  </p>
                </div>
              </div>
              <div className="text-center">
                <Button asChild variant="outline" className="w-full">
                  <Link href="/login">{t("common.backToLogin")}</Link>
                </Button>
              </div>
            </div>
          ) : (
            <form method="post" onSubmit={handleSubmit} className="space-y-6">
              <div>
                <Label htmlFor="email">
                  {t("common.emailLabel")}
                </Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  dir="ltr"
                  className="rtl:text-right"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("common.emailPlaceholder")}
                />
              </div>

              {error && <FieldMessage variant="error" className="rounded-[var(--radius)] border border-destructive/20 bg-destructive/10 p-4">{error}</FieldMessage>}

              <Button
                type="submit"
                disabled={loading}
                aria-busy={loading}
                className="w-full"
              >
                {loading ? t("common.sending") : t("forgot.submit")}
              </Button>

              <div className="text-center">
                <p className="text-sm text-muted-foreground">
                  {t("forgot.rememberedPassword")}{" "}
                  <Link
                    href="/login"
                    className="inline-flex min-h-11 items-center font-medium text-primary hover:text-primary/80"
                  >
                    {t("common.signInHere")}
                  </Link>
                </p>
              </div>
            </form>
          )}
    </AuthShell>
  );
}
