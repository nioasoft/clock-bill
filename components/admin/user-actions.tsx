"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { LogOut, MailCheck, Shield, Trash2, type LucideIcon } from "lucide-react";
import { useRouter } from "@/src/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { messageForError } from "@/lib/api-error";

type Action = "verify_email" | "delete_sessions" | "toggle_role" | "delete_user";

interface UserActionsProps {
  user: { id: string; email: string; emailVerified: boolean; role: string };
  onChange: (patch: { role?: string; emailVerified?: boolean; sessionsCleared?: boolean }) => void;
}

interface ActionRow {
  action: Action;
  title: string;
  description: string;
  button: string;
  busy: string;
  Icon: LucideIcon;
}

/** Every action here affects someone else's account, so each one is confirmed. */
export function UserActions({ user, onChange }: UserActionsProps) {
  const t = useTranslations("Admin.detail");
  const tRoot = useTranslations();
  const router = useRouter();
  const [confirming, setConfirming] = useState<ActionRow | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const isAdmin = user.role === "admin";
  const simple = (action: Action, key: "verifyEmail" | "deleteSessions" | "deleteUser", Icon: LucideIcon): ActionRow => ({
    action,
    Icon,
    title: t(`actions.${key}.title`),
    description: t(`actions.${key}.description`),
    button: t(`actions.${key}.button`),
    busy: t(`actions.${key}.loading`),
  });
  const rows: ActionRow[] = [
    ...(user.emailVerified ? [] : [simple("verify_email", "verifyEmail", MailCheck)]),
    simple("delete_sessions", "deleteSessions", LogOut),
    {
      action: "toggle_role",
      Icon: Shield,
      title: t("actions.toggleRole.title"),
      description: t(isAdmin ? "actions.toggleRole.demoteDescription" : "actions.toggleRole.promoteDescription"),
      button: t(isAdmin ? "actions.toggleRole.demoteButton" : "actions.toggleRole.promoteButton"),
      busy: t("actions.toggleRole.loading"),
    },
    simple("delete_user", "deleteUser", Trash2),
  ];

  const run = async (action: Action) => {
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch(`/api/admin/users/${user.id}/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await response.json();
      if (!data.success) {
        setResult({ ok: false, message: data.error_code ? messageForError(data, tRoot) : data.message || t("actionError") });
        return;
      }
      if (action === "delete_user") {
        router.push("/admin/users");
        return;
      }
      setResult({ ok: true, message: data.message });
      if (action === "toggle_role") onChange({ role: data.newRole, sessionsCleared: true });
      if (action === "verify_email") onChange({ emailVerified: true });
      if (action === "delete_sessions") onChange({ sessionsCleared: true });
    } catch (error: unknown) {
      console.error("Admin action failed:", error);
      setResult({ ok: false, message: t("actionError") });
    } finally {
      setBusy(false);
      setOpen(false);
    }
  };

  const destructive = confirming?.action === "delete_user";

  return (
    <div className="space-y-4">
      {result && (
        <p
          role={result.ok ? "status" : "alert"}
          className={`rounded-[var(--radius)] p-3 text-sm ${result.ok ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"}`}
        >
          {result.message}
        </p>
      )}

      <ul className="divide-y divide-border rounded-[var(--radius-card)] border border-border bg-card px-4">
        {rows.map((row) => (
          <li key={row.action} className="flex items-center justify-between gap-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">{row.title}</p>
              <p className="text-xs text-muted-foreground">{row.description}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              className={`shrink-0 ${row.action === "delete_user" ? "text-destructive" : ""}`}
              onClick={() => {
                setConfirming(row);
                setOpen(true);
              }}
              disabled={busy}
            >
              <row.Icon className="h-4 w-4" aria-hidden="true" />
              {row.button}
            </Button>
          </li>
        ))}
      </ul>

      {/* The row stays set while closing, so the text doesn't vanish mid-animation. */}
      <Dialog open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
        <DialogContent showCloseButton={false}>
          {confirming && (
            <>
              <DialogHeader>
                <DialogTitle>{confirming.title}</DialogTitle>
                <DialogDescription>
                  {confirming.description}
                  <span className="mt-1 block break-all text-foreground">{t("confirm.about", { email: user.email })}</span>
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
                  {t("confirm.cancel")}
                </Button>
                <Button type="button" variant={destructive ? "destructive" : "default"} onClick={() => void run(confirming.action)} disabled={busy}>
                  {busy ? confirming.busy : destructive ? t("actions.deleteUser.confirmButton") : confirming.button}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
