"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/lib/format";
import type { ReportFilters } from "./reportsUrl";
import type { Client, Project, ReportPreset } from "./reportTypes";

interface Lists {
  clients: Client[];
  projects: Project[];
}

type Scope = { [K in "clientId" | "projectId" | "startDate" | "endDate"]: string | null };

/** "Client · project" and the dates of a preset, on two short lines. */
function ScopeSummary({ scope, clients, projects }: { scope: Scope } & Lists) {
  const t = useTranslations("Reports");
  const locale = useLocale();
  const client = scope.clientId && clients.find((item) => item.id === scope.clientId)?.name;
  const project = scope.projectId && projects.find((item) => item.id === scope.projectId)?.name;
  const day = (value: string | null) => (value ? formatDate(value, undefined, locale) : t("preset.notSelected"));
  return (
    <div className="text-sm text-muted-foreground">
      <p>
        <bdi>{client || t(scope.clientId ? "preset.notSelected" : "filters.allClients")}</bdi>
        {" · "}
        <bdi>{project || t("filters.allProjects")}</bdi>
      </p>
      <p className="tabular-nums">{t("summary.periodRange", { start: day(scope.startDate), end: day(scope.endDate) })}</p>
    </div>
  );
}

interface SavePresetDialogProps extends Lists {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: ReportFilters;
  /** Resolves true when saved. */
  onSave: (name: string) => Promise<boolean>;
}

export function SavePresetDialog({ open, onOpenChange, filters, clients, projects, onSave }: SavePresetDialogProps) {
  const t = useTranslations("Reports");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const changeOpen = (next: boolean) => {
    if (!next) setName("");
    onOpenChange(next);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    const saved = await onSave(name.trim());
    setSaving(false);
    if (saved) changeOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent variant="sheet">
        <DialogHeader>
          <DialogTitle>{t("preset.saveTitle")}</DialogTitle>
          <DialogDescription>{t("preset.saveDescription")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <Label htmlFor="report-preset-name">{t("preset.nameLabel")}</Label>
            <Input
              id="report-preset-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("preset.namePlaceholder")}
              autoFocus
            />
          </div>
          <ScopeSummary scope={filters} clients={clients} projects={projects} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => changeOpen(false)} disabled={saving}>{t("actions.cancel")}</Button>
            <Button type="submit" disabled={!name.trim() || saving} aria-busy={saving}>
              {saving ? t("actions.saving") : t("actions.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface LoadPresetDialogProps extends Lists {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  presets: ReportPreset[];
  onLoad: (preset: ReportPreset) => void;
  onDelete: (presetId: string) => Promise<void>;
}

export function LoadPresetDialog({ open, onOpenChange, presets, clients, projects, onLoad, onDelete }: LoadPresetDialogProps) {
  const t = useTranslations("Reports");
  // Deleting takes a second tap: there is no undo.
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const remove = async (id: string) => {
    setDeleting(true);
    await onDelete(id);
    setDeleting(false);
    setConfirmingId(null);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setConfirmingId(null);
        onOpenChange(next);
      }}
    >
      <DialogContent variant="sheet">
        <DialogHeader>
          <DialogTitle>{t("preset.loadTitle")}</DialogTitle>
          <DialogDescription>{t("preset.loadDescription")}</DialogDescription>
        </DialogHeader>
        {presets.length === 0 ? (
          <div className="py-6 text-center text-muted-foreground">
            <p>{t("preset.noneSaved")}</p>
            <p className="mt-1 text-sm">{t("preset.noneSavedHint")}</p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {presets.map((preset) => (
              <li key={preset.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-semibold text-foreground"><bdi>{preset.name}</bdi></p>
                  <ScopeSummary scope={preset} clients={clients} projects={projects} />
                </div>
                {confirmingId === preset.id ? (
                  <div className="flex gap-2">
                    <Button variant="ghost" onClick={() => setConfirmingId(null)} disabled={deleting}>{t("actions.cancel")}</Button>
                    <Button variant="destructive" onClick={() => void remove(preset.id)} disabled={deleting} aria-busy={deleting}>
                      {t("preset.deleteAction")}
                    </Button>
                  </div>
                ) : (
                  <div className="flex gap-1">
                    <Button variant="outline" onClick={() => onLoad(preset)}>{t("preset.loadAction")}</Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t("preset.deleteNamed", { name: preset.name })}
                      onClick={() => setConfirmingId(preset.id)}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
