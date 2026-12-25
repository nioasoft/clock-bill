"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { PaymentTermsSelect } from "@/components/payment-terms-select";
import { SettingToggle } from "@/components/settings/setting-toggle";
import { isPaymentTerms, type PaymentTerms } from "@/lib/payment-terms";

interface PaymentsCardProps {
  initialTerms: string | null;
  initialReminders: boolean;
  onSave: (fields: { paymentTerms: PaymentTerms | null; paymentRemindersEnabled: boolean }) => void;
  /** The settings page's shared save button and result. */
  saveRow: ReactNode;
}

/** Default payment terms, and automatic reminders to clients. Mount once the profile is loaded. */
export function PaymentsCard({ initialTerms, initialReminders, onSave, saveRow }: PaymentsCardProps) {
  const t = useTranslations("Settings.payments");
  const [terms, setTerms] = useState<PaymentTerms | "">(isPaymentTerms(initialTerms) ? initialTerms : "");
  const [reminders, setReminders] = useState(initialReminders);

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ paymentTerms: terms || null, paymentRemindersEnabled: reminders });
      }}
    >
      <div className="sm:max-w-sm">
        <label htmlFor="paymentTerms" className="mb-1 block text-sm font-medium text-muted-foreground">
          {t("termsLabel")}
        </label>
        <PaymentTermsSelect id="paymentTerms" value={terms} emptyLabel={t("termsNone")} onChange={setTerms} />
        <p className="mt-1 text-xs text-muted-foreground">{t("termsHint")}</p>
      </div>
      <SettingToggle
        id="paymentRemindersEnabled"
        label={t("remindersLabel")}
        hint={t("remindersHint")}
        checked={reminders}
        onChange={setReminders}
      />
      {saveRow}
    </form>
  );
}
