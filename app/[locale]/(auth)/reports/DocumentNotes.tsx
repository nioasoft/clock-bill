"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface DocumentNotesProps {
  /** What is saved on the document. */
  notes: string | null;
  draft: string;
  editable: boolean;
  saving: boolean;
  onChange: (draft: string) => void;
  onSave: () => void;
}

export function DocumentNotes({ notes, draft, editable, saving, onChange, onSave }: DocumentNotesProps) {
  const t = useTranslations("Reports");
  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium text-foreground" htmlFor="doc-notes">
        {t("doc.notesLabel")}
      </label>
      {editable ? (
        <div className="space-y-2">
          <Textarea
            id="doc-notes"
            value={draft}
            onChange={(e) => onChange(e.target.value)}
            rows={3}
            placeholder={t("doc.notesPlaceholder")}
          />
          <Button
            variant="outline"
            onClick={onSave}
            disabled={saving || draft === (notes ?? "")}
          >
            {saving ? t("actions.saving") : t("doc.saveNotes")}
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground">{notes ? <bdi>{notes}</bdi> : "—"}</p>
      )}
    </div>
  );
}
