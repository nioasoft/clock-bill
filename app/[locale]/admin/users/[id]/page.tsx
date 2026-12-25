"use client";

import { use, useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft } from "lucide-react";
import { Link } from "@/src/i18n/navigation";
import { DetailList } from "@/components/admin/detail-list";
import { RoleBadge } from "@/components/admin/role-badge";
import { UserActions } from "@/components/admin/user-actions";
import { AppLayout } from "@/components/app-layout";
import { LoadError } from "@/components/load-error";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { ProjectStatusBadge } from "@/components/projects/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs } from "@/components/ui/tabs";
import { useUserFormats } from "@/hooks/use-user-formats";
import { minutesToClock } from "@/lib/admin-view";

interface UserDetailResponse {
  user: { id: string; email: string; emailVerified: boolean; role: string; createdAt: string };
  profile: {
    business_name: string | null;
    phone: string | null;
    address: string | null;
    tax_id: string | null;
    website: string | null;
    default_currency: string | null;
    preferred_pdf_template: string | null;
    logo_url: string | null;
  } | null;
  clients: { id: string; name: string; contact_name: string | null; email: string | null; is_active: boolean }[];
  projects: { id: string; name: string; client_id: string; status: string }[];
  recentEntries: { id: string; description: string | null; date: string; duration: number | null; project_id: string }[];
  sessions: { id: string; createdAt: string; expiresAt: string; isExpired: boolean }[];
}

const TAB_IDS = ["profile", "clients", "projects", "entries", "sessions", "actions"] as const;
type TabId = (typeof TAB_IDS)[number];

function StatePill({ on, label }: { on: boolean; label: string }) {
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${on ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}>
      {label}
    </span>
  );
}

export default function AdminUserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: userId } = use(params);
  const t = useTranslations("Admin.detail");
  const formats = useUserFormats();
  const [activeTab, setActiveTab] = useState<TabId>("profile");
  const [detail, setDetail] = useState<UserDetailResponse | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const response = await fetch(`/api/admin/users/${userId}`);
      if (response.status === 404) {
        setNotFound(true);
        return;
      }
      const data = await response.json();
      if (data.success) setDetail(data);
      else setLoadError(true);
    } catch (error: unknown) {
      console.error("Error fetching user detail:", error);
      setLoadError(true);
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const backLink = (
    <Link
      href="/admin/users"
      className="mb-2 inline-flex min-h-11 touch-manipulation items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
      {t("backToUsers")}
    </Link>
  );

  if (!detail) {
    return (
      <AppLayout>
        <PageContainer>
          {backLink}
          {loadError ? (
            <LoadError message={t("loadError")} onRetry={() => void load()} />
          ) : notFound ? (
            <p role="status" className="rounded-[var(--radius-card)] border border-border bg-card p-8 text-center text-muted-foreground">{t("notFound")}</p>
          ) : (
            <div role="status" aria-busy="true" aria-label={t("tabs.profile")} className="space-y-4">
              <Skeleton className="h-9 w-64" />
              <Skeleton className="h-64 w-full rounded-[var(--radius-card)]" />
            </div>
          )}
        </PageContainer>
      </AppLayout>
    );
  }

  const { user, profile, clients, projects, recentEntries, sessions } = detail;
  const clientName = new Map(clients.map((client) => [client.id, client.name]));
  const projectName = new Map(projects.map((project) => [project.id, project.name]));
  const counts: Partial<Record<TabId, number>> = { clients: clients.length, projects: projects.length, sessions: sessions.length };

  const facts: [string, string | null | undefined][] = [
    [t("profile.businessName"), profile?.business_name],
    [t("profile.registrationDate"), formats.date(user.createdAt)],
    [t("profile.emailVerified"), user.emailVerified ? t("yes") : t("no")],
    [t("profile.phone"), profile?.phone],
    [t("profile.address"), profile?.address],
    [t("profile.taxId"), profile?.tax_id],
    [t("profile.website"), profile?.website],
    [t("profile.currency"), profile?.default_currency || "ILS"],
    [t("profile.pdfTemplate"), profile?.preferred_pdf_template || "modern"],
    [t("profile.logo"), profile?.logo_url ? t("profile.logoUploaded") : t("profile.logoNotUploaded")],
  ];

  return (
    <AppLayout>
      <PageContainer>
        {backLink}
        <PageHeader title={user.email} inlineAction>
          {user.role === "admin" && <RoleBadge role={user.role} />}
        </PageHeader>

        <div className="mb-6">
          <Tabs
            ariaLabel={user.email}
            active={activeTab}
            onChange={(key) => setActiveTab(key as TabId)}
            tabs={TAB_IDS.map((id) => ({ key: id, label: t(`tabs.${id}`), count: counts[id], id: `user-tab-${id}`, panelId: "user-panel" }))}
          />
        </div>

        <div id="user-panel" role="tabpanel" aria-labelledby={`user-tab-${activeTab}`}>
          {activeTab === "profile" && (
            <dl className="grid gap-x-8 gap-y-4 rounded-[var(--radius-card)] border border-border bg-card p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-3">
              {facts.map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="mt-0.5 break-words text-sm text-foreground"><bdi>{value || "—"}</bdi></dd>
                </div>
              ))}
            </dl>
          )}

          {activeTab === "clients" && (
            <DetailList
              empty={t("clients.empty")}
              rows={clients.map((client) => ({
                key: client.id,
                title: client.name,
                meta: [client.contact_name, client.email].filter(Boolean).join(" · "),
                aside: <StatePill on={client.is_active} label={t(client.is_active ? "clients.active" : "clients.inactive")} />,
              }))}
            />
          )}

          {activeTab === "projects" && (
            <DetailList
              empty={t("projects.empty")}
              rows={projects.map((project) => ({
                key: project.id,
                title: project.name,
                meta: clientName.get(project.client_id),
                aside: <ProjectStatusBadge status={project.status} />,
              }))}
            />
          )}

          {activeTab === "entries" && (
            <DetailList
              empty={t("entries.empty")}
              rows={recentEntries.map((entry) => ({
                key: entry.id,
                title: entry.description || projectName.get(entry.project_id) || "—",
                meta: [formats.date(entry.date), projectName.get(entry.project_id)].filter(Boolean).join(" · "),
                aside: <span className="font-mono text-sm tabular-nums">{minutesToClock(entry.duration ?? 0)}</span>,
              }))}
            />
          )}

          {activeTab === "sessions" && (
            <DetailList
              empty={t("sessions.empty")}
              rows={sessions.map((session) => ({
                key: session.id,
                title: `${t("sessions.colCreated")} ${formats.dateTime(session.createdAt)}`,
                meta: `${t("sessions.colExpires")} ${formats.dateTime(session.expiresAt)}`,
                aside: <StatePill on={!session.isExpired} label={t(session.isExpired ? "sessions.expired" : "sessions.active")} />,
              }))}
            />
          )}

          {activeTab === "actions" && (
            <UserActions
              user={user}
              onChange={({ sessionsCleared, ...patch }) =>
                setDetail((prev) => prev && {
                  ...prev,
                  user: { ...prev.user, ...patch },
                  sessions: sessionsCleared ? [] : prev.sessions,
                })
              }
            />
          )}
        </div>
      </PageContainer>
    </AppLayout>
  );
}
