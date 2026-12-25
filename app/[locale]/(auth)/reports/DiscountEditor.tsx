"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { SimpleSelect } from "@/components/ui/simple-select";
import { parseDecimalInput } from "./numberInput";

type DiscountType = "percent" | "amount";

interface DiscountEditorProps {
  type: DiscountType | null;
  value: number | null;
  /** Persist the discount; resolves false when the save failed. */
  onSave: (discount: { type: DiscountType; value: number } | null) => Promise<boolean>;
}

/** Document-level discount. Saves on blur, and only a valid, changed value. */
export function DiscountEditor({ type, value, onSave }: DiscountEditorProps) {
  const t = useTranslations("Reports");
  const saved = value ?? 0;
  // null = not being edited, show the saved value.
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);

  const changeType = (next: string) => {
    setDraft(null);
    setInvalid(false);
    if (next !== "percent" && next !== "amount") void onSave(null);
    // An amount such as 500 is not a valid percentage: start over from 0.
    else void onSave({ type: next, value: next === "percent" && saved > 100 ? 0 : saved });
  };

  const commit = async () => {
    if (draft === null || !type) return;
    const parsed = parseDecimalInput(draft);
    if (parsed === null || (type === "percent" && parsed > 100)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    // Keep the typed text when saving fails, so it can be retried.
    if (parsed === saved || (await onSave({ type, value: parsed }))) {
      setDraft((current) => (current === draft ? null : current));
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-muted-foreground">{t("doc.discountLabel")}</span>
      <SimpleSelect
        value={type ?? ""}
        onChange={changeType}
        aria-label={t("doc.discountType")}
        options={[
          { value: "", label: t("doc.discountNone") },
          { value: "percent", label: t("doc.discountPercent") },
          { value: "amount", label: t("doc.discountAmount") },
        ]}
      />
      {type && (
        <Input
          inputMode="decimal"
          value={draft ?? String(saved)}
          aria-label={t("doc.discountValue")}
          aria-describedby={invalid ? "doc-discount-error" : undefined}
          hasError={invalid}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void commit()}
          className="w-24"
        />
      )}
      {type && invalid && (
        <p id="doc-discount-error" role="alert" className="w-full text-sm text-destructive">
          {t("doc.discountInvalid")}
        </p>
      )}
    </div>
  );
}
