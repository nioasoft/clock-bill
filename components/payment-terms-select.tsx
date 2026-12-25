"use client";

import { useTranslations } from "next-intl";
import { SimpleSelect } from "@/components/ui/simple-select";
import { PAYMENT_TERMS, type PaymentTerms } from "@/lib/payment-terms";

interface PaymentTermsSelectProps {
  id: string;
  /** "" = nothing chosen (see `emptyLabel`). */
  value: PaymentTerms | "";
  emptyLabel: string;
  disabled?: boolean;
  onChange: (value: PaymentTerms | "") => void;
}

export function PaymentTermsSelect({ id, value, emptyLabel, disabled, onChange }: PaymentTermsSelectProps) {
  const t = useTranslations("PaymentTerms");
  return (
    <SimpleSelect
      id={id}
      value={value}
      onChange={(next) => onChange(next as PaymentTerms | "")}
      disabled={disabled}
      options={[{ value: "", label: emptyLabel }, ...PAYMENT_TERMS.map((terms) => ({ value: terms, label: t(terms) }))]}
    />
  );
}
