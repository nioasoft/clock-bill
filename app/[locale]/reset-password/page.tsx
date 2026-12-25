"use client";

import { useState, Suspense } from "react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Link } from "@/src/i18n/navigation";
import { CheckCircle2 } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { useAuthErrorMessage } from "@/lib/auth/error-messages";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { FieldMessage } from "@/components/ui/field-message";
import { PasswordStrengthIndicator } from "@/components/password-strength-indicator";

function ResetPasswordForm() {
  const t = useTranslations("Auth");
  const resolveAuthError = useAuthErrorMessage();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    // Validate passwords match
    if (password !== confirmPassword) {
      setError(t("reset.errors.passwordsMismatch"));
      return;
    }

    // Validate password length
    if (password.length < 8) {
      setError(t("reset.errors.passwordTooShort"));
      return;
    }

    setLoading(true);

    try {
      const { error: authError } = await authClient.resetPassword({
        newPassword: password,
        token: token ?? "",
      });

      if (authError) {
        setError(resolveAuthError(authError, t("reset.errors.resetFailed")));
      } else {
        setSuccess(true);
      }
    } catch {
      setError(t("common.networkError"));
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="space-y-6">
        <div className="rounded-[var(--radius)] bg-accent/5 border border-accent/20 p-6" role="status">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
            <p className="text-sm text-foreground">
              {t("reset.successMessage")}
            </p>
          </div>
        </div>
        <div className="text-center">
          <Button asChild variant="outline" className="w-full">
            <Link href="/login">{t("reset.goToLogin")}</Link>
          </Button>
        </div>
      </div>
    );
  }

  // A dead link: say so and offer a new one instead of a form that can't be sent.
  if (!token) {
    return (
      <div className="space-y-5 text-center">
        <FieldMessage variant="error" className="mt-0">{t("reset.errors.invalidToken")}</FieldMessage>
        <Button asChild className="w-full">
          <Link href="/forgot-password">{t("forgot.submit")}</Link>
        </Button>
        <Link href="/login" className="inline-flex min-h-11 items-center text-sm font-medium text-primary hover:text-primary/80">
          {t("common.backToLogin")}
        </Link>
      </div>
    );
  }

  return (
    <form method="post" onSubmit={handleSubmit} className="space-y-6">
      <div className="space-y-4">
        <div>
          <Label htmlFor="password">
            {t("reset.newPasswordLabel")}
          </Label>
          <PasswordInput
            id="password"
            name="password"
            autoComplete="new-password"
            required
            aria-describedby={password ? "reset-password-strength" : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t("common.minCharsPlaceholder")}
          />
          <PasswordStrengthIndicator id="reset-password-strength" password={password} />
        </div>

        <div>
          <Label htmlFor="confirmPassword">
            {t("common.confirmPasswordLabel")}
          </Label>
          <PasswordInput
            id="confirmPassword"
            name="confirmPassword"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder={t("reset.confirmPasswordPlaceholder")}
          />
        </div>
      </div>

      {error && <FieldMessage variant="error" className="rounded-[var(--radius)] border border-destructive/20 bg-destructive/10 p-4">{error}</FieldMessage>}

      <Button
        type="submit"
        disabled={loading}
        aria-busy={loading}
        className="w-full"
      >
        {loading ? t("reset.submitting") : t("reset.submit")}
      </Button>

      <div className="text-center">
        <p className="text-sm text-muted-foreground">
          <Link
            href="/login"
            className="inline-flex min-h-11 items-center font-medium text-primary hover:text-primary/80"
          >
            {t("common.backToLogin")}
          </Link>
        </p>
      </div>
    </form>
  );
}

export default function ResetPasswordPage() {
  const t = useTranslations("Auth");
  return (
    <AuthShell title={t("reset.title")} subtitle={t("reset.subtitle")}>
          <Suspense fallback={<div className="text-center">{t("common.loading")}</div>}>
            <ResetPasswordForm />
          </Suspense>
    </AuthShell>
  );
}
