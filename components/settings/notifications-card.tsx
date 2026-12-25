"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, BellOff, CheckCircle2, Clock, XCircle } from "lucide-react";
import { notificationPayload } from "@/components/settings/notification-payload";
import { SettingToggle } from "@/components/settings/setting-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cacheSavedProfile, type Profile } from "@/hooks/use-profile";
import { messageForError } from "@/lib/api-error";
import { subscribeToPush, unsubscribeFromPush } from "@/lib/push-client";

type Permission = NotificationPermission | "unsupported";

const STATUS = {
  granted: { Icon: CheckCircle2, tone: "text-success", label: "statusGranted" },
  denied: { Icon: XCircle, tone: "text-destructive", label: "statusDenied" },
  default: { Icon: Clock, tone: "text-warning", label: "statusDefault" },
  unsupported: { Icon: BellOff, tone: "text-muted-foreground", label: "statusUnsupported" },
} as const;

const CARD = "rounded-[var(--radius-card)] border border-border bg-card p-5 sm:p-6";

function PermissionCard({ permission, onChange }: { permission: Permission; onChange: (next: Permission) => void }) {
  const t = useTranslations("Settings");
  const locale = useLocale();
  const { Icon, tone, label } = STATUS[permission];

  const enable = async () => {
    const next = await Notification.requestPermission();
    onChange(next);
    // Web Push reaches this browser even when the app is closed.
    if (next === "granted") await subscribeToPush();
  };

  const sendTest = () => {
    new Notification(t("toasts.testNotificationTitle"), {
      body: t("toasts.testNotificationBody"),
      dir: locale === "en" ? "ltr" : "rtl",
      lang: locale,
    });
  };

  return (
    <div className={CARD}>
      <h2 className="font-display text-lg font-bold text-foreground">{t("notifications.permissionTitle")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("notifications.permissionDescription")}</p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="flex items-center gap-2 text-sm font-medium text-foreground">
          <Icon className={`h-5 w-5 shrink-0 ${tone}`} aria-hidden="true" />
          {t(`notifications.${label}`)}
        </p>
        {permission === "default" && (
          <Button type="button" onClick={() => void enable()}>
            <Bell className="h-4 w-4" aria-hidden="true" />
            {t("notifications.enablePermission")}
          </Button>
        )}
        {permission === "granted" && (
          <Button type="button" variant="outline" onClick={sendTest}>{t("notifications.testButton")}</Button>
        )}
      </div>
      {/* The browser won't ask again after a block, so say where to undo it. */}
      {permission === "denied" && (
        <p className="mt-2 text-sm text-muted-foreground">{t("notifications.deniedHelp")}</p>
      )}
    </div>
  );
}

/** Browser permission and which alerts to send. Mount once the profile is loaded. */
export function NotificationsCard({ profile, ready }: { profile: Profile | null; ready: boolean }) {
  const t = useTranslations("Settings");
  const tRoot = useTranslations();
  const queryClient = useQueryClient();
  const [permission, setPermission] = useState<Permission>("unsupported");
  const [longTimerEnabled, setLongTimerEnabled] = useState(profile?.longTimerEnabled ?? true);
  const [longTimerThreshold, setLongTimerThreshold] = useState(String(profile?.longTimerThreshold ?? 120));
  const [dailyReminderEnabled, setDailyReminderEnabled] = useState(profile?.dailyReminderEnabled ?? false);
  const [dailyReminderTime, setDailyReminderTime] = useState(profile?.dailyReminderTime ?? "09:00");
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if ("Notification" in window) setPermission(Notification.permission);
  }, []);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setResult(null);
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          notificationPayload({ longTimerEnabled, longTimerThreshold, dailyReminderEnabled, dailyReminderTime })
        ),
      });
      const data = await response.json();
      if (!data.success) {
        setResult({ ok: false, message: data.error_code ? messageForError(data, tRoot) : t("toasts.saveSettingsError") });
        return;
      }
      cacheSavedProfile(queryClient, data.profile as Profile);
      // A cleared field was not sent: show the value that is still saved.
      setLongTimerThreshold(String(data.profile.longTimerThreshold ?? 120));
      setDailyReminderTime(data.profile.dailyReminderTime ?? "09:00");
      // Push follows the toggles: dropped when both are off, registered otherwise.
      if (!longTimerEnabled && !dailyReminderEnabled) await unsubscribeFromPush();
      else if (permission === "granted") await subscribeToPush();
      setResult({ ok: true, message: t("toasts.notificationSettingsSaved") });
    } catch (error: unknown) {
      console.error("Failed to save notification settings:", error);
      setResult({ ok: false, message: t("toasts.networkError") });
    } finally {
      setSaving(false);
    }
  };

  const minutes = parseInt(longTimerThreshold, 10) || 0;

  return (
    <div id="settings-notifications" className="scroll-mt-36 space-y-6 lg:scroll-mt-24">
      <PermissionCard permission={permission} onChange={setPermission} />

      <form onSubmit={save} noValidate inert={!ready} aria-busy={!ready} className={`${CARD} aria-busy:opacity-60`}>
        <h2 className="font-display text-lg font-bold text-foreground">{t("notifications.alertsTitle")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("notifications.alertsDescription")}</p>

        <div className="mt-3 divide-y divide-border">
          <section className="space-y-3 py-4">
            <SettingToggle
              id="longTimerEnabled"
              label={t("notifications.longTimerTitle")}
              hint={t("notifications.longTimerToggleHint")}
              checked={longTimerEnabled}
              onChange={setLongTimerEnabled}
            />
            {longTimerEnabled && (
              <div>
                <label htmlFor="longTimerThreshold" className="mb-1 block text-sm font-medium text-muted-foreground">
                  {t("notifications.thresholdLabel")}
                </label>
                <Input
                  id="longTimerThreshold"
                  type="number"
                  inputMode="numeric"
                  min="30"
                  max="480"
                  step="30"
                  value={longTimerThreshold}
                  onChange={(e) => setLongTimerThreshold(e.target.value)}
                  aria-describedby="longTimerThreshold-hint"
                  className="w-32 tabular-nums"
                />
                <p id="longTimerThreshold-hint" className="mt-1 text-xs text-muted-foreground">
                  {t("notifications.thresholdHint", { minutes, hours: (minutes / 60).toFixed(1) })}
                </p>
              </div>
            )}
          </section>

          <section className="space-y-3 py-4">
            <SettingToggle
              id="dailyReminderEnabled"
              label={t("notifications.dailyReminderTitle")}
              hint={t("notifications.dailyReminderToggleHint")}
              checked={dailyReminderEnabled}
              onChange={setDailyReminderEnabled}
            />
            {dailyReminderEnabled && (
              <div>
                <label htmlFor="dailyReminderTime" className="mb-1 block text-sm font-medium text-muted-foreground">
                  {t("notifications.reminderTimeLabel")}
                </label>
                <Input
                  id="dailyReminderTime"
                  type="time"
                  value={dailyReminderTime}
                  onChange={(e) => setDailyReminderTime(e.target.value)}
                  aria-describedby="dailyReminderTime-hint"
                  className="w-32 tabular-nums"
                />
                <p id="dailyReminderTime-hint" className="mt-1 text-xs text-muted-foreground">
                  {t("notifications.reminderTimeHint", { time: dailyReminderTime })}
                </p>
              </div>
            )}
          </section>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          {result && (
            <p role={result.ok ? "status" : "alert"} className={`text-sm ${result.ok ? "text-success" : "text-destructive"}`}>
              {result.message}
            </p>
          )}
          <Button type="submit" disabled={!ready || saving}>
            {saving ? t("notifications.saving") : t("notifications.saveButton")}
          </Button>
        </div>
      </form>
    </div>
  );
}
