"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { Link } from "@/src/i18n/navigation";
import { AppLayout } from "@/components/app-layout";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { ChevronLeft, FolderOpen } from "lucide-react";
import { validateRequired, validateDateRange } from "@/lib/validation";
import { useValidationMessage } from "@/lib/validation-messages";
import { messageForError } from "@/lib/api-error";
import { fieldClass } from "@/lib/form-styles";
import { ROUNDING_MODES, type RoundingMode } from "@/lib/rounding";
import { useTranslations } from "next-intl";
import { SimpleSelect } from "@/components/ui/simple-select";
import { useClients, projectsQueryKey } from "@/hooks/use-clients";
import { ProjectStatusBadge } from "@/components/projects/status-badge";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { LoadError } from "@/components/load-error";
import { useUserFormats } from "@/hooks/use-user-formats";
import { showErrorToast } from "@/lib/toast";

interface Client {
  id: string;
  name: string;
  isActive: boolean;
}

interface Project {
  id: string;
  name: string;
  clientId: string;
  clientName: string;
  status: string;
  startDate: string | null;
  endDate: string | null;
  fixedMonthlyEnabled: boolean;
  fixedMonthlyFee: number | null;
  fixedMonthlyStartDate: string | null;
  fixedMonthlyEndDate: string | null;
  notes: string | null;
  createdAt: string;
}

export default function ProjectsPage() {
  return (
    <Suspense>
      <ProjectsPageContent />
    </Suspense>
  );
}

function ProjectsPageContent() {
  const t = useTranslations("Projects");
  const tRoot = useTranslations();
  const tRounding = useTranslations("Rounding");
  const formats = useUserFormats();
  const resolveValidation = useValidationMessage();
  const searchParams = useSearchParams();
  // Shared clients list (cache-deduped); only active clients in the picker.
  const { data: allClients = [] } = useClients<Client>();
  const clients = useMemo(() => allClients.filter((c) => c.isActive), [allClients]);
  const queryClient = useQueryClient();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"active" | "archived">("active");
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({
    clientId: "",
    name: "",
    status: "active",
    startDate: "",
    endDate: "",
    fixedMonthlyEnabled: false,
    fixedMonthlyFee: "",
    fixedMonthlyStartDate: "",
    fixedMonthlyEndDate: "",
    billingRounding: "" as "" | RoundingMode,
    notes: "",
  });
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Field validation errors
  const [fieldErrors, setFieldErrors] = useState<{
    clientId?: string;
    name?: string;
    startDate?: string;
    endDate?: string;
    fixedMonthlyFee?: string;
    fixedMonthlyStartDate?: string;
    fixedMonthlyEndDate?: string;
  }>({});

  // Auto-open create form via URL params
  useEffect(() => {
    if (searchParams.get("create") === "true") {
      setShowForm(true);
      const clientId = searchParams.get("clientId");
      if (clientId) {
        setFormData((prev) => ({ ...prev, clientId }));
      }
    }
  }, [searchParams]);

  // Only the newest request may write: a slow response for the previous tab must
  // not replace the current one's list.
  const requestRef = useRef(0);
  const fetchProjects = useCallback(async () => {
    const request = ++requestRef.current;
    setProjectsLoading(true);
    setProjectsError(false);
    try {
      const response = await fetch(`/api/projects?status=${statusFilter}`);
      const data = await response.json();
      if (request !== requestRef.current) return;
      if (!data.success) throw new Error("projects request failed");
      setProjects(data.projects || []);
    } catch (error) {
      if (request !== requestRef.current) return;
      console.error("Error fetching projects:", error);
      setProjectsError(true);
    } finally {
      if (request === requestRef.current) setProjectsLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void fetchProjects();
  }, [fetchProjects]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setFieldErrors({});

    // Validate form fields
    const errors: typeof fieldErrors = {};

    // Client is required
    if (!formData.clientId) {
      errors.clientId = t("errors.clientRequired");
    }

    // Name is required
    const nameValidation = validateRequired(formData.name, "projectName");
    if (!nameValidation.isValid) {
      errors.name = resolveValidation(nameValidation.code);
    }

    // Validate date fields (optional but must be valid if provided)
    if (formData.startDate || formData.endDate) {
      const dateRangeValidation = validateDateRange(formData.startDate, formData.endDate, false);
      if (!dateRangeValidation.isValid) {
        errors.startDate = resolveValidation(dateRangeValidation.code);
        errors.endDate = resolveValidation(dateRangeValidation.code);
      }
    }

    if (formData.fixedMonthlyEnabled) {
      const fee = parseFloat(formData.fixedMonthlyFee);
      if (!formData.fixedMonthlyFee || Number.isNaN(fee) || fee <= 0) {
        errors.fixedMonthlyFee = t("errors.monthlyFeePositive");
      }

      if (formData.fixedMonthlyStartDate && formData.fixedMonthlyEndDate) {
        const fixedDateValidation = validateDateRange(
          formData.fixedMonthlyStartDate,
          formData.fixedMonthlyEndDate,
          false
        );
        if (!fixedDateValidation.isValid) {
          errors.fixedMonthlyStartDate = resolveValidation(fixedDateValidation.code);
          errors.fixedMonthlyEndDate = resolveValidation(fixedDateValidation.code);
        }
      }
    }

    // If there are errors, display them and don't submit
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);

    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          clientId: formData.clientId,
          name: formData.name,
          status: formData.status,
          startDate: formData.startDate || undefined,
          endDate: formData.endDate || undefined,
          fixedMonthlyEnabled: formData.fixedMonthlyEnabled,
          fixedMonthlyFee: formData.fixedMonthlyEnabled ? parseFloat(formData.fixedMonthlyFee) : undefined,
          fixedMonthlyStartDate: formData.fixedMonthlyEnabled ? (formData.fixedMonthlyStartDate || undefined) : undefined,
          fixedMonthlyEndDate: formData.fixedMonthlyEnabled ? (formData.fixedMonthlyEndDate || undefined) : undefined,
          billingRounding: formData.billingRounding === "" ? null : formData.billingRounding,
          notes: formData.notes || undefined,
        }),
      });

      const data = await response.json();

      if (data.success) {
        // Add the new project to the list
        setProjects([data.project, ...projects]);
        // Refresh the shared projects list (timer start modal, entries picker).
        void queryClient.invalidateQueries({ queryKey: projectsQueryKey });
        // Reset form and close
        setFormData({
          clientId: "",
          name: "",
          status: "active",
          startDate: "",
          endDate: "",
          fixedMonthlyEnabled: false,
          fixedMonthlyFee: "",
          fixedMonthlyStartDate: "",
          fixedMonthlyEndDate: "",
          billingRounding: "" as "" | RoundingMode,
          notes: "",
        });
        setShowForm(false);
      } else {
        setFormError(data.error_code ? messageForError(data, tRoot) : t("errors.createFailed"));
      }
    } catch (error) {
      console.error("Error saving project:", error);
      setFormError(t("errors.createFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestore = async (projectId: string) => {

    try {
      const response = await fetch(`/api/projects/${projectId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          status: "active",
        }),
      });

      const data = await response.json();

      if (data.success) {
        // Remove the restored project from the list
        setProjects(projects.filter((p) => p.id !== projectId));
        // Status changed → refresh the shared projects list (pickers).
        void queryClient.invalidateQueries({ queryKey: projectsQueryKey });
      } else {
        showErrorToast(data.error_code ? messageForError(data, tRoot) : t("errors.restoreFailed"));
      }
    } catch (error) {
      console.error("Error restoring project:", error);
      showErrorToast(t("errors.restoreFailed"));
    }
  };

  return (
    <AppLayout>
      <PageContainer>
        <PageHeader title={t("pageTitle")} inlineAction>
          {statusFilter === "active" && (
            <Button
              onClick={() => setShowForm(!showForm)}
            >
              {showForm ? t("cancel") : t("newProject")}
            </Button>
          )}
        </PageHeader>

        <Tabs
          className="mb-4"
          active={statusFilter}
          onChange={(key) => setStatusFilter(key as "active" | "archived")}
          tabs={[
            { key: "active", label: t("filter.active") },
            { key: "archived", label: t("filter.archived") },
          ]}
        />
        {/* Add Project Form */}
        {showForm && (
          <div className="mb-8 mx-auto max-w-2xl rounded-[var(--radius-card)] border border-border bg-card p-6 motion-safe:animate-scale-in">
            <div className="mb-5">
              <h2 className="font-display text-lg font-semibold text-foreground">{t("form.title")}</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">{t("form.subtitle")}</p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-6">
              {formError && (
                <div className="rounded-[var(--radius)] border border-destructive/30 bg-destructive/10 p-3.5 text-sm text-destructive">
                  {formError}
                </div>
              )}

              {/* Section — details */}
              <fieldset className="space-y-4">
                <legend className="mb-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  {t("form.detailsLegend")}
                </legend>
                <div className="grid grid-cols-2 gap-x-3 gap-y-4">
                  <div className="col-span-2">
                    <label htmlFor="clientId" className="mb-1.5 block text-sm font-medium text-foreground">
                      {t("form.clientLabel")} <span className="text-primary">*</span>
                    </label>
                    <SimpleSelect
                      id="clientId"
                      value={formData.clientId}
                      onChange={(v) => {
                        setFormData({ ...formData, clientId: v });
                        setFieldErrors({ ...fieldErrors, clientId: undefined });
                      }}
                      placeholder={t("form.clientPlaceholder")}
                      disabled={submitting}
                      options={clients.map((client) => ({
                        value: client.id,
                        label: client.name,
                      }))}
                    />
                    {fieldErrors.clientId && <p className="mt-1.5 text-xs text-destructive">{fieldErrors.clientId}</p>}
                    {clients.length === 0 && (
                      <Link
                        href="/clients?create=true"
                        className="mt-1.5 inline-block text-xs text-primary hover:text-primary/90"
                      >
                        {t("form.createClientLink")}
                      </Link>
                    )}
                  </div>

                  <div>
                    <label htmlFor="name" className="mb-1.5 block text-sm font-medium text-foreground">
                      {t("form.nameLabel")} <span className="text-primary">*</span>
                    </label>
                    <input
                      type="text"
                      id="name"
                      required
                      value={formData.name}
                      onChange={(e) => {
                        setFormData({ ...formData, name: e.target.value });
                        setFieldErrors({ ...fieldErrors, name: undefined });
                      }}
                      className={fieldClass(!!fieldErrors.name)}
                      disabled={submitting}
                      placeholder={t("form.namePlaceholder")}
                    />
                    {fieldErrors.name && <p className="mt-1.5 text-xs text-destructive">{fieldErrors.name}</p>}
                  </div>

                  <div>
                    <label htmlFor="status" className="mb-1.5 block text-sm font-medium text-foreground">
                      {t("form.statusLabel")}
                    </label>
                    <SimpleSelect
                      id="status"
                      value={formData.status}
                      onChange={(v) => setFormData({ ...formData, status: v })}
                      disabled={submitting}
                      options={[
                        { value: "active", label: t("status.active") },
                        { value: "paused", label: t("status.paused") },
                        { value: "completed", label: t("status.completed") },
                      ]}
                    />
                  </div>

                  <div className="col-span-2 grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="startDate" className="mb-1.5 block text-sm font-medium text-foreground">
                        {t("form.startDateLabel")}
                      </label>
                      <input
                        type="date"
                        id="startDate"
                        value={formData.startDate}
                        onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                        className={fieldClass(!!fieldErrors.startDate)}
                        disabled={submitting}
                      />
                      {fieldErrors.startDate && (
                        <p className="mt-1.5 text-xs text-destructive">{fieldErrors.startDate}</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="endDate" className="mb-1.5 block text-sm font-medium text-foreground">
                        {t("form.endDateLabel")}
                      </label>
                      <input
                        type="date"
                        id="endDate"
                        value={formData.endDate}
                        onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                        className={fieldClass(!!fieldErrors.endDate)}
                        disabled={submitting}
                      />
                      {fieldErrors.endDate && (
                        <p className="mt-1.5 text-xs text-destructive">{fieldErrors.endDate}</p>
                      )}
                    </div>
                  </div>
                </div>
              </fieldset>

              {/* Section — fixed monthly billing */}
              <fieldset className="space-y-4">
                <legend className="mb-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  {t("form.fixedBillingLegend")}
                </legend>
                <label className="flex cursor-pointer items-center justify-between gap-4 rounded-[var(--radius)] border border-border bg-background px-4 py-3">
                  <div>
                    <div className="text-sm font-medium text-foreground">{t("form.fixedMonthlyLabel")}</div>
                    <div className="text-xs text-muted-foreground">{t("form.fixedMonthlyHint")}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={formData.fixedMonthlyEnabled}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        fixedMonthlyEnabled: e.target.checked,
                        ...(e.target.checked ? {} : {
                          fixedMonthlyFee: "",
                          fixedMonthlyStartDate: "",
                          fixedMonthlyEndDate: "",
                        }),
                      })
                    }
                    className="h-4 w-4 shrink-0 rounded border-border accent-primary"
                    disabled={submitting}
                  />
                </label>

                {formData.fixedMonthlyEnabled && (
                  <div className="grid grid-cols-2 gap-x-3 gap-y-4 rounded-[var(--radius)] border border-border bg-background/50 p-4">
                    <div className="col-span-2">
                      <label htmlFor="fixedMonthlyFee" className="mb-1.5 block text-sm font-medium text-foreground">
                        {t("form.monthlyFeeLabel")} <span className="text-primary">*</span>
                      </label>
                      <input
                        type="number"
                        id="fixedMonthlyFee"
                        min="0"
                        step="0.01"
                        value={formData.fixedMonthlyFee}
                        onChange={(e) => {
                          setFormData({ ...formData, fixedMonthlyFee: e.target.value });
                          setFieldErrors({ ...fieldErrors, fixedMonthlyFee: undefined });
                        }}
                        className={`${fieldClass(!!fieldErrors.fixedMonthlyFee)} font-mono`}
                        disabled={submitting}
                        placeholder="0.00"
                      />
                      {fieldErrors.fixedMonthlyFee && <p className="mt-1.5 text-xs text-destructive">{fieldErrors.fixedMonthlyFee}</p>}
                    </div>

                    <div>
                      <label htmlFor="fixedMonthlyStartDate" className="mb-1.5 block text-sm font-medium text-foreground">
                        {t("form.validFromLabel")}
                      </label>
                      <input
                        type="date"
                        id="fixedMonthlyStartDate"
                        value={formData.fixedMonthlyStartDate}
                        onChange={(e) => setFormData({ ...formData, fixedMonthlyStartDate: e.target.value })}
                        className={fieldClass(!!fieldErrors.fixedMonthlyStartDate)}
                        disabled={submitting}
                      />
                      {fieldErrors.fixedMonthlyStartDate && <p className="mt-1.5 text-xs text-destructive">{fieldErrors.fixedMonthlyStartDate}</p>}
                    </div>

                    <div>
                      <label htmlFor="fixedMonthlyEndDate" className="mb-1.5 block text-sm font-medium text-foreground">
                        {t("form.validToLabel")}
                      </label>
                      <input
                        type="date"
                        id="fixedMonthlyEndDate"
                        value={formData.fixedMonthlyEndDate}
                        onChange={(e) => setFormData({ ...formData, fixedMonthlyEndDate: e.target.value })}
                        className={fieldClass(!!fieldErrors.fixedMonthlyEndDate)}
                        disabled={submitting}
                      />
                      {fieldErrors.fixedMonthlyEndDate && <p className="mt-1.5 text-xs text-destructive">{fieldErrors.fixedMonthlyEndDate}</p>}
                    </div>
                  </div>
                )}
              </fieldset>

              {/* Section — billing rounding */}
              <fieldset className="space-y-2">
                <legend className="mb-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  {t("form.roundingLegend")}
                </legend>
                <SimpleSelect
                  id="billingRounding"
                  value={formData.billingRounding}
                  onChange={(v) => setFormData({ ...formData, billingRounding: v as "" | RoundingMode })}
                  disabled={submitting}
                  options={[
                    { value: "", label: t("form.roundingInherit") },
                    ...ROUNDING_MODES.map((m) => ({ value: m, label: tRounding(m) })),
                  ]}
                />
                <p className="text-xs text-muted-foreground">{t("form.roundingHint")}</p>
              </fieldset>

              {/* Section — notes */}
              <fieldset className="space-y-4">
                <legend className="mb-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  {t("form.notesLegend")}
                </legend>
                <textarea
                  id="notes"
                  rows={3}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className={`${fieldClass(false)} resize-y`}
                  disabled={submitting}
                  placeholder={t("form.notesPlaceholder")}
                />
              </fieldset>

              <div className="flex justify-end gap-3 border-t border-border pt-5">
                <Button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setFormData({
                      clientId: "",
                      name: "",
                      status: "active",
                      startDate: "",
                      endDate: "",
                      fixedMonthlyEnabled: false,
                      fixedMonthlyFee: "",
                      fixedMonthlyStartDate: "",
                      fixedMonthlyEndDate: "",
                      billingRounding: "" as "" | RoundingMode,
                      notes: "",
                    });
                  }}
                  variant="outline"
                  disabled={submitting}
                >
                  {t("cancel")}
                </Button>
                <Button
                  type="submit"
                  disabled={submitting}
                >
                  {submitting ? t("form.saving") : t("form.saveProject")}
                </Button>
              </div>
            </form>
          </div>
        )}

        {/* Projects List */}
        <div className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-card">
          {projectsLoading ? (
          <div className="p-8 text-center text-muted-foreground" role="status" aria-live="polite">{t("loading")}</div>
          ) : projectsError ? (
            <LoadError message={t("list.error")} onRetry={() => void fetchProjects()} />
          ) : projects.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              message={statusFilter === "archived" ? t("empty.archivedMessage") : t("empty.activeMessage")}
              description={
                statusFilter === "archived"
                  ? t("empty.archivedDescription")
                  : clients.length === 0
                  ? t("empty.noClientsDescription")
                  : t("empty.activeDescription")
              }
              actionLabel={statusFilter === "archived" ? undefined : t("empty.createAction")}
              onAction={statusFilter === "archived" ? undefined : () => setShowForm(true)}
            />
          ) : (
            <ul className="divide-y divide-border">
              {projects.map((project) => (
                <li key={project.id} className="flex items-center gap-2 transition-colors hover:bg-card-elevated">
                  <Link
                    href={`/projects/${project.id}`}
                    className="flex min-h-16 min-w-0 flex-1 items-center gap-4 px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span className="min-w-0 flex-1">
                      <span dir="auto" className="block truncate font-semibold text-foreground">{project.name}</span>
                      <span dir="auto" className="mt-0.5 block truncate text-sm text-muted-foreground">{project.clientName}</span>
                    </span>
                    {(project.startDate || project.endDate) && (
                      <bdi className="hidden shrink-0 text-sm tabular-nums text-muted-foreground sm:block">
                        {project.startDate ? formats.date(project.startDate) : "-"}
                        {" - "}
                        {project.endDate ? formats.date(project.endDate) : t("noEndDate")}
                      </bdi>
                    )}
                    <ProjectStatusBadge status={project.status} />
                    <ChevronLeft className="h-4 w-4 shrink-0 text-muted-foreground ltr:rotate-180" aria-hidden="true" />
                  </Link>
                  {statusFilter === "archived" && (
                    <Button onClick={() => void handleRestore(project.id)} variant="ghost" size="sm" className="me-2 text-success hover:text-success">
                      {t("restore")}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </PageContainer>
    </AppLayout>
  );
}
