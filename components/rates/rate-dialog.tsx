"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/simple-select";
import { useClients, useProjects } from "@/hooks/use-clients";
import { useWriteRate } from "@/hooks/use-rates";
import { CURRENCY_SYMBOLS } from "@/lib/currency";
import type { CatalogRate, RateKind } from "@/lib/schemas/rates";
import { showSuccessToast } from "@/lib/toast";

/** What the dialog opens on: an existing rate, or a new one with some fields filled in. */
export interface RateDraft {
  rate?: CatalogRate;
  clientId?: string;
  projectId?: string;
  kind?: RateKind;
  /** Start a new rate from this one ("copy to another client"). */
  copyOf?: CatalogRate;
}

interface RateDialogProps {
  draft: RateDraft;
  /** The client is given by the page around it: no client picker. */
  fixedClient?: boolean;
  onClose: () => void;
}

const KINDS: RateKind[] = ["item", "hourly"];

/** Add or edit a single item / hourly rate. Mount it with a fresh `key` per draft. */
export function RateDialog({ draft, fixedClient = false, onClose }: RateDialogProps) {
  const t = useTranslations("Items");
  const tUnits = useTranslations("Units");
  const id = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const editing = draft.rate;
  const source = editing ?? draft.copyOf;

  const [clientId, setClientId] = useState(editing?.clientId ?? draft.clientId ?? "");
  const [kind, setKind] = useState<RateKind>(source?.kind ?? draft.kind ?? "item");
  const [name, setName] = useState(source?.name ?? "");
  const [price, setPrice] = useState(source ? String(source.rate) : "");
  const [unit, setUnit] = useState(source?.unit ?? "");
  // A project belongs to one client, so a copy starts on all projects.
  const [projectId, setProjectId] = useState(editing?.projectId ?? draft.projectId ?? "");
  const [isDefault, setIsDefault] = useState(editing?.isDefault ?? false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");

  const { data: clients } = useClients<{ id: string; name: string; currency: string; isActive: boolean }>();
  const { data: projects } = useProjects<{ id: string; name: string; clientId: string }>();
  const write = useWriteRate();
  const busy = write.isPending;

  // Back to the name for the next one, once the field is enabled again.
  const [addedCount, setAddedCount] = useState(0);
  useEffect(() => {
    if (addedCount > 0 && !busy) nameRef.current?.focus();
  }, [addedCount, busy]);

  const currency = editing?.currency ?? clients?.find((c) => c.id === clientId)?.currency ?? "ILS";
  const clientProjects = (projects ?? []).filter((p) => p.clientId === clientId);
  const scopeOptions = [
    { value: "", label: t("allProjects") },
    ...clientProjects.map((p) => ({ value: p.id, label: p.name })),
    // A completed project may be missing from the list; keep its name visible.
    ...(editing?.projectId && !clientProjects.some((p) => p.id === editing.projectId)
      ? [{ value: editing.projectId, label: editing.projectName ?? "—" }]
      : []),
  ];

  const save = async (addAnother: boolean) => {
    const rate = Number(price);
    if (!clientId) return setError(t("clientRequired"));
    if (!name.trim()) return setError(t("nameRequired"));
    if (price.trim() === "" || !Number.isFinite(rate) || rate < 0) return setError(t("priceRequired"));
    setError("");
    const fields = {
      name: name.trim(),
      rate,
      unit: kind === "item" ? unit.trim() || null : null,
      projectId: projectId || null,
      isDefault: kind === "hourly" && isDefault && !projectId,
    };
    try {
      await write.mutateAsync(
        editing ? { type: "update", id: editing.id, fields } : { type: "add", clientId, kind, fields }
      );
    } catch (e: unknown) {
      return setError(e instanceof Error ? e.message : t("saveError"));
    }
    showSuccessToast(t("saved", { name: fields.name }));
    if (!addAnother) return onClose();
    setName("");
    setPrice("");
    setIsDefault(false);
    setAddedCount((n) => n + 1);
  };

  const remove = async () => {
    if (!editing) return;
    setError("");
    try {
      await write.mutateAsync({ type: "remove", id: editing.id });
    } catch (e: unknown) {
      return setError(e instanceof Error ? e.message : t("saveError"));
    }
    showSuccessToast(t("removed", { name: editing.name }));
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent variant="sheet">
        <DialogHeader className="text-start">
          <DialogTitle>{editing ? t("editTitle") : draft.copyOf ? t("copyTitle") : t("addTitle")}</DialogTitle>
          <DialogDescription>{editing ? t("editHint") : t("addHint")}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void save(false);
          }}
        >
          {!editing && (
            <div className="flex rounded-[var(--radius)] border border-border bg-surface p-1" role="group" aria-label={t("kindLabel")}>
              {KINDS.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={kind === value}
                  onClick={() => setKind(value)}
                  className={`min-h-11 flex-1 rounded-[calc(var(--radius)-2px)] px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    kind === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t(`kind.${value}`)}
                </button>
              ))}
            </div>
          )}

          {editing ? (
            !fixedClient && <p className="text-sm text-muted-foreground">{t("client")}: <bdi className="text-foreground">{editing.clientName}</bdi></p>
          ) : (
            !fixedClient && (
              <div>
                <Label htmlFor={`${id}-client`}>{t("client")}</Label>
                <SimpleSelect
                  id={`${id}-client`}
                  value={clientId}
                  onChange={(value) => { setClientId(value); setProjectId(""); }}
                  disabled={busy}
                  placeholder={t("clientPlaceholder")}
                  options={(clients ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: c.name }))}
                />
              </div>
            )
          )}

          <div>
            <Label htmlFor={`${id}-name`}>{t("name")}</Label>
            <Input
              ref={nameRef}
              id={`${id}-name`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={kind === "item" ? t("itemPlaceholder") : t("hourlyPlaceholder")}
              maxLength={100}
              disabled={busy}
              autoComplete="off"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor={`${id}-price`}>{t("price", { currency: CURRENCY_SYMBOLS[currency] ?? currency })}</Label>
              <Input
                id={`${id}-price`}
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0.00"
                className="font-mono"
                disabled={busy}
              />
            </div>
            {kind === "item" ? (
              <div>
                <Label htmlFor={`${id}-unit`}>{t("unit")}</Label>
                <Input
                  id={`${id}-unit`}
                  list={`${id}-units`}
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder={t("unitPlaceholder")}
                  maxLength={30}
                  disabled={busy}
                  autoComplete="off"
                />
                <datalist id={`${id}-units`}>
                  {tUnits("suggestions").split(",").map((value) => <option key={value} value={value} />)}
                </datalist>
              </div>
            ) : (
              <p className="self-end pb-3 text-sm text-muted-foreground">{t("perHour")}</p>
            )}
          </div>

          {scopeOptions.length > 1 && (
            <div>
              <Label htmlFor={`${id}-project`}>{t("scope")}</Label>
              <SimpleSelect id={`${id}-project`} value={projectId} onChange={setProjectId} disabled={busy} options={scopeOptions} />
            </div>
          )}

          {kind === "hourly" && !projectId && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-foreground">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                // One hourly rate always is the default; pick another to move it.
                disabled={busy || editing?.isDefault}
                className="h-4 w-4 accent-primary"
              />
              {t("defaultLabel")}
            </label>
          )}

          {error && <p role="alert" className="rounded-[var(--radius)] bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

          {confirmDelete ? (
            <div role="alert" className="space-y-3 rounded-[var(--radius)] border border-destructive/30 p-3">
              <p className="text-sm text-foreground">{t("deleteConfirm", { name: editing?.name ?? "" })}</p>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirmDelete(false)}>{t("cancel")}</Button>
                <Button type="button" variant="destructive" disabled={busy} onClick={() => void remove()}>{t("delete")}</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="submit" className="flex-1 sm:flex-initial" disabled={busy}>{busy ? t("saving") : t("save")}</Button>
              {editing ? (
                <Button type="button" variant="ghost" className="ms-auto text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={busy} onClick={() => setConfirmDelete(true)}>
                  {t("delete")}
                </Button>
              ) : (
                <Button type="button" variant="outline" className="flex-1 sm:flex-initial" disabled={busy} onClick={() => void save(true)}>{t("saveAndAdd")}</Button>
              )}
            </div>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
