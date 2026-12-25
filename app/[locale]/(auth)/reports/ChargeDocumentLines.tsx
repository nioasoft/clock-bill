"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { lineQtyRate } from "@/lib/charge-documents";
import { formatCurrency } from "@/lib/currency";
import { formatDate } from "@/lib/format";
import type { DocumentLine } from "./chargeDocumentTypes";

export interface LineDraft {
  description: string;
  notes: string;
}

interface ChargeDocumentLinesProps {
  lines: DocumentLine[];
  currency: string;
  editable: boolean;
  /** Resolves false when saving failed (the error was already shown). */
  onSave: (lineId: string, draft: LineDraft) => Promise<boolean>;
  onRemove: (line: DocumentLine) => void;
}

/** The charged lines: a table, or cards on phones so every amount stays in view. */
export function ChargeDocumentLines({ lines, currency, editable, onSave, onRemove }: ChargeDocumentLinesProps) {
  const t = useTranslations("Reports");
  const locale = useLocale();
  const [editingId, setEditingId] = useState<string | null>(null);
  const hasDiscount = lines.some((line) => (line.discount_percent ?? 0) > 0);
  const money = (amount: number) => formatCurrency(amount, currency, locale);

  const day = (line: DocumentLine) =>
    line.date
      ? formatDate(line.date, undefined, locale)
      : line.period_month
        ? line.period_month.split("-").reverse().join("/")
        : "—";
  const ref = (line: DocumentLine) =>
    line.billing_kind === "item" && line.item_ref != null ? t("units.ref", { ref: line.item_ref }) : null;
  const discount = (line: DocumentLine) =>
    line.discount_percent ? `−${Number(line.discount_percent.toFixed(2))}%` : "";
  const quantity = (line: DocumentLine) => {
    const measure = lineQtyRate(line);
    if (!measure) return null;
    const amount = Number(measure.qty.toFixed(2));
    return (
      <span className="tabular-nums">
        <bdi>{measure.isHourly ? t("units.hoursMeasure", { hours: amount }) : [amount, measure.unit].filter(Boolean).join(" ")}</bdi>
        {" × "}
        <bdi>{money(measure.rate)}</bdi>
      </span>
    );
  };

  const editor = (line: DocumentLine) => (
    <LineEditor
      line={line}
      onCancel={() => setEditingId(null)}
      onSave={async (draft) => {
        if (await onSave(line.id, draft)) setEditingId(null);
      }}
    />
  );
  const rowActions = (line: DocumentLine) => (
    <div className="flex justify-end">
      <Button variant="ghost" size="icon" aria-label={`${t("actions.edit")}: ${line.label}`} title={t("actions.edit")} onClick={() => setEditingId(line.id)}>
        <Pencil className="h-4 w-4" aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="icon" aria-label={`${t("doc.removeLineAction")}: ${line.label}`} title={t("doc.removeLineAction")} onClick={() => onRemove(line)}>
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );

  if (lines.length === 0) {
    return (
      <p className="rounded-[var(--radius-card)] border border-border px-3 py-6 text-center text-sm text-muted-foreground">
        {t("doc.noLines")}
      </p>
    );
  }

  const headClass = "px-3 py-2 text-start font-medium";
  return (
    <div className="overflow-hidden rounded-[var(--radius-card)] border border-border">
      <ul className="divide-y divide-border md:hidden">
        {lines.map((line) => (
          <li key={line.id} className="px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 text-sm font-medium text-foreground"><bdi>{line.description || line.label}</bdi></p>
              <p className="shrink-0 font-mono text-sm font-semibold tabular-nums text-foreground"><bdi>{money(line.amount)}</bdi></p>
            </div>
            {editingId === line.id ? (
              <div className="mt-3">{editor(line)}</div>
            ) : (
              <div className="flex items-end justify-between gap-2">
                <div className="mt-0.5 min-w-0 text-xs leading-relaxed text-muted-foreground">
                  {line.notes && <p><bdi>{line.notes}</bdi></p>}
                  <p>
                    <bdi>{day(line)}</bdi>
                    {line.description && <> · <bdi>{line.label}</bdi></>}
                    {ref(line) && <> · {ref(line)}</>}
                  </p>
                  <p>
                    {quantity(line)}
                    {discount(line) && <span className="ms-2 text-success"><bdi>{discount(line)}</bdi></span>}
                  </p>
                </div>
                {editable && <div className="-me-3 -mb-2 shrink-0">{rowActions(line)}</div>}
              </div>
            )}
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-card-elevated text-muted-foreground">
              <th className={headClass}>{t("doc.colDate")}</th>
              <th className={headClass}>{t("doc.colItem")}</th>
              <th className={headClass}>{t("doc.colDetails")}</th>
              <th className={headClass}>{t("doc.colQtyRate")}</th>
              {hasDiscount && <th className={headClass}>{t("doc.discount")}</th>}
              <th className={headClass}>{t("doc.colAmount")}</th>
              {editable && <th className="w-24"><span className="sr-only">{t("doc.colActions")}</span></th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {lines.map((line) => (
              <tr key={line.id} className="align-top">
                <td className="whitespace-nowrap px-3 py-3 tabular-nums text-muted-foreground">{day(line)}</td>
                <td className="px-3 py-3 text-foreground">
                  <bdi>{line.label}</bdi>
                  {ref(line) && <div className="text-xs text-muted-foreground">{ref(line)}</div>}
                </td>
                {editingId === line.id ? (
                  <td className="px-3 py-3" colSpan={hasDiscount ? 5 : 4}>{editor(line)}</td>
                ) : (
                  <>
                    <td className="px-3 py-3">
                      <div className="text-foreground"><bdi>{line.description || "—"}</bdi></div>
                      {line.notes && <div className="text-xs text-muted-foreground"><bdi>{line.notes}</bdi></div>}
                    </td>
                    <td className="px-3 py-3 text-muted-foreground">{quantity(line) ?? "—"}</td>
                    {hasDiscount && (
                      <td className="whitespace-nowrap px-3 py-3 font-mono tabular-nums text-success"><bdi>{discount(line)}</bdi></td>
                    )}
                    <td className="whitespace-nowrap px-3 py-3 font-mono tabular-nums text-foreground"><bdi>{money(line.amount)}</bdi></td>
                    {editable && <td className="px-1 py-1">{rowActions(line)}</td>}
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface LineEditorProps {
  line: DocumentLine;
  onCancel: () => void;
  onSave: (draft: LineDraft) => Promise<void>;
}

function LineEditor({ line, onCancel, onSave }: LineEditorProps) {
  const t = useTranslations("Reports");
  const [draft, setDraft] = useState<LineDraft>({ description: line.description ?? "", notes: line.notes ?? "" });
  const [saving, setSaving] = useState(false);

  return (
    <form
      className="space-y-2"
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        await onSave(draft);
        setSaving(false);
      }}
    >
      <Input
        dir="auto"
        autoFocus
        aria-label={t("doc.lineDescriptionAria")}
        value={draft.description}
        onChange={(e) => setDraft((current) => ({ ...current, description: e.target.value }))}
        placeholder={t("doc.descriptionPlaceholder")}
      />
      <Input
        dir="auto"
        aria-label={t("doc.lineNoteAria")}
        value={draft.notes}
        onChange={(e) => setDraft((current) => ({ ...current, notes: e.target.value }))}
        placeholder={t("doc.notePlaceholder")}
      />
      <div className="flex gap-2">
        <Button type="submit" disabled={saving} aria-busy={saving}>{saving ? t("actions.saving") : t("actions.save")}</Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>{t("actions.cancel")}</Button>
      </div>
    </form>
  );
}
