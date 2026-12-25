"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ImageIcon, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { messageForError } from "@/lib/api-error";

/** What differs between the logo and the signature; the flow is the same. */
const KINDS = {
  logo: { suffix: "Logo", urlField: "logoUrl", Icon: ImageIcon, frame: "w-16 rounded-full" },
  signature: { suffix: "Signature", urlField: "signatureUrl", Icon: PenLine, frame: "w-28 rounded-[var(--radius)]" },
} as const;

interface ImageUploadCardProps {
  kind: keyof typeof KINDS;
  url: string | null;
  onChange: (url: string | null) => void;
}

/** Upload, replace or remove one image that is printed on documents. Saves at once. */
export function ImageUploadCard({ kind, url, onChange }: ImageUploadCardProps) {
  const t = useTranslations("Settings");
  const tRoot = useTranslations();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const { suffix, urlField, Icon, frame } = KINDS[kind];

  const send = async (file: File | null) => {
    setBusy(true);
    setResult(null);
    const failed = t(file ? `toasts.upload${suffix}Error` : `toasts.remove${suffix}Error`);
    try {
      const body = file ? new FormData() : undefined;
      if (file) body?.append(kind, file);
      const response = await fetch(`/api/profile/${kind}`, { method: file ? "POST" : "DELETE", body });
      const data = await response.json();
      if (!data.success) {
        setResult({ ok: false, message: data.error_code ? messageForError(data, tRoot) : failed });
        return;
      }
      onChange(file ? data[urlField] : null);
      setResult({ ok: true, message: t(file ? `toasts.${kind}Uploaded` : `toasts.${kind}Removed`) });
    } catch (error: unknown) {
      console.error(`Failed to save the ${kind}:`, error);
      setResult({ ok: false, message: t("toasts.networkError") });
    } finally {
      setBusy(false);
      // Clear it, so choosing the same file again still fires a change.
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <section
      id={`settings-${kind}`}
      className="scroll-mt-36 rounded-[var(--radius-card)] border border-border bg-card p-5 target:ring-2 target:ring-ring sm:p-6 lg:scroll-mt-24"
    >
      {/* Stacked on mobile — side-by-side leaves the text a few words wide. */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-5">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold text-foreground">{t(`profile.${kind}Title`)}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t(`profile.${kind}Description`)}</p>
          <p className="mt-2 text-xs text-muted-foreground">{t(`profile.${kind}Formats`)}</p>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <div className={`flex h-16 items-center justify-center overflow-hidden border-2 border-dashed border-border bg-muted ${frame}`}>
            {url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt={t(`profile.${kind}Alt`)} className="h-full w-full object-contain" />
            ) : (
              <Icon className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp"
              aria-label={t(`profile.upload${suffix}`)}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void send(file);
              }}
              className="hidden"
            />
            <Button type="button" variant="outline" onClick={() => inputRef.current?.click()} disabled={busy}>
              {busy ? t("profile.uploading") : t(url ? `profile.replace${suffix}` : `profile.upload${suffix}`)}
            </Button>
            {url && (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => {
                  if (confirm(t(`toasts.remove${suffix}Confirm`))) void send(null);
                }}
                disabled={busy}
              >
                {t(`profile.remove${suffix}`)}
              </Button>
            )}
          </div>
        </div>
      </div>
      {result && (
        <p role={result.ok ? "status" : "alert"} className={`mt-3 text-sm ${result.ok ? "text-success" : "text-destructive"}`}>
          {result.message}
        </p>
      )}
    </section>
  );
}
