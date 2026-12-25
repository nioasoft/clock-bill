"use client";

import { useTranslations } from "next-intl";
import type { DocumentLanguage } from "@/lib/document-language";
import { SegmentedChoice } from "./SegmentedChoice";

interface DocumentLanguageToggleProps {
  value: DocumentLanguage;
  onChange: (language: DocumentLanguage) => void;
}

/** Language of the printed document. Applies to this print only. */
export function DocumentLanguageToggle({ value, onChange }: DocumentLanguageToggleProps) {
  const t = useTranslations("Reports");
  return (
    <SegmentedChoice
      label={t("documentLanguageToggle")}
      value={value}
      onChange={onChange}
      options={[
        { value: "he", label: t("documentLanguageHe") },
        { value: "en", label: t("documentLanguageEn") },
      ]}
    />
  );
}
