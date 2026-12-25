"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { LogOut, Monitor, Smartphone } from "lucide-react";
import { useRouter } from "@/src/i18n/navigation";
import { LoadError } from "@/components/load-error";
import { LogoutAllDialog } from "@/components/settings/logout-all-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useUserFormats } from "@/hooks/use-user-formats";
import { messageForError } from "@/lib/api-error";
import { clearDeviceSession } from "@/lib/push-client";

interface Session {
  id: string;
  created_at: string;
  expires_at: string;
  is_current: boolean;
  device: string | null;
}

/** Every sign-in stays listed until it expires, so show a few and fold the rest. */
const VISIBLE_SESSIONS = 4;

/** This device first, then the most recent sign-ins. */
const byRelevance = (a: Session, b: Session) =>
  Number(b.is_current) - Number(a.is_current) || b.created_at.localeCompare(a.created_at);

export function SessionsCard() {
  const t = useTranslations("Settings");
  const tRoot = useTranslations();
  const router = useRouter();
  const formats = useUserFormats();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const data = await (await fetch("/api/sessions")).json();
      if (data.success) setSessions([...(data.sessions ?? [])].sort(byRelevance));
      else setLoadError(data.error_code ? messageForError(data, tRoot) : t("toasts.loadSessionsError"));
    } catch (error: unknown) {
      console.error("Failed to load sessions:", error);
      setLoadError(t("toasts.networkError"));
    }
  }, [t, tRoot]);

  useEffect(() => {
    void load();
  }, [load]);

  const signOutEverywhere = async () => {
    setSigningOut(true);
    setActionError("");
    try {
      const data = await (await fetch("/api/sessions", { method: "DELETE" })).json();
      if (!data.success) {
        setActionError(data.error_code ? messageForError(data, tRoot) : t("toasts.logoutAllError"));
        return;
      }
      // The request above keeps this device signed in; the dialog promised it too.
      const own = await (await fetch("/api/auth/logout", { method: "POST" })).json();
      if (!own.success) {
        setActionError(t("toasts.logoutAllError"));
        void load();
        return;
      }
      clearDeviceSession();
      router.push("/login");
      router.refresh();
    } catch (error: unknown) {
      console.error("Failed to sign out everywhere:", error);
      setActionError(t("toasts.networkError"));
    } finally {
      setSigningOut(false);
      setConfirming(false);
    }
  };

  const visible = showAll ? sessions : sessions?.slice(0, VISIBLE_SESSIONS);
  const hidden = (sessions?.length ?? 0) - (visible?.length ?? 0);

  return (
    <section
      id="settings-security"
      className="scroll-mt-36 rounded-[var(--radius-card)] border border-border bg-card p-5 target:ring-2 target:ring-ring sm:p-6 lg:scroll-mt-24"
    >
      <h2 className="font-display text-lg font-bold text-foreground">{t("security.sessionsTitle")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("security.sessionsDescription")}</p>

      <div className="mt-4">
        {loadError ? (
          <LoadError message={loadError} onRetry={() => void load()} />
        ) : !visible ? (
          <div role="status" aria-label={t("security.loadingSessions")} className="space-y-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : visible.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">{t("security.emptySessions")}</p>
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((session) => {
              const Icon = /iPhone|iPad|Android/.test(session.device ?? "") ? Smartphone : Monitor;
              return (
                <li key={session.id} className="flex items-center gap-3 py-2.5">
                  <Icon className={`h-5 w-5 shrink-0 ${session.is_current ? "text-primary" : "text-muted-foreground"}`} aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                      <bdi>{session.device ?? t("security.deviceLabel", { id: session.id.slice(0, 8) })}</bdi>
                      {session.is_current && (
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                          {t("security.current")}
                        </span>
                      )}
                    </p>
                    <p className="text-xs tabular-nums text-muted-foreground">
                      {t("security.sessionMeta", {
                        created: formats.dateTime(session.created_at),
                        expires: formats.dateTime(session.expires_at),
                      })}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {sessions && sessions.length > 1 && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <Button
            type="button"
            variant="ghost"
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => setConfirming(true)}
            disabled={signingOut}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            {signingOut ? t("security.loggingOut") : t("security.logoutAll")}
          </Button>
          {sessions.length > VISIBLE_SESSIONS && (
            <Button type="button" variant="ghost" aria-expanded={showAll} onClick={() => setShowAll((open) => !open)}>
              {showAll ? t("security.showLess") : t("security.showMore", { count: hidden })}
            </Button>
          )}
        </div>
      )}
      {actionError && <p role="alert" className="mt-3 text-sm text-destructive">{actionError}</p>}

      <LogoutAllDialog
        open={confirming}
        busy={signingOut}
        onClose={() => setConfirming(false)}
        onConfirm={() => void signOutEverywhere()}
      />
    </section>
  );
}
