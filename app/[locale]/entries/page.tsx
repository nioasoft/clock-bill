"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Link } from "@/src/i18n/navigation";
import { useTimer } from "@/contexts/timer-context";
import { AppLayout } from "@/components/app-layout";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { SimpleSelect } from "@/components/ui/simple-select";
import { MonthField } from "@/components/ui/month-field";
import { Clock, FileUp, Lock, Pencil, RotateCcw, SlidersHorizontal, Trash2 } from "lucide-react";
import { showSuccessToast, showErrorToast } from "@/lib/toast";
import { messageForError } from "@/lib/api-error";
import { readRecentWorkContext, writeRecentWorkContext } from "@/lib/recent-work-context";
import { validateRequired, validateDate, validateNumber } from "@/lib/validation";
import { dateInputValue } from "@/lib/date-input";
import { useValidationMessage } from "@/lib/validation-messages";
import { applyPercentDiscount, calcHourlyAmount, calcItemAmount } from "@/lib/money";
import { formatCurrency } from "@/lib/currency";
import { useKeyboardShortcut } from "@/hooks/use-keyboard-shortcut";
import { useClients, useProjects } from "@/hooks/use-clients";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { HourglassSVG } from "@/components/ui/thematic-elements";
import { DailyReconciliation, type UnloggedTask } from "@/components/daily-reconciliation";
import { LoadError } from "@/components/load-error";
import { RatesStatus } from "@/components/rates-status";
import { useClientRates } from "@/hooks/use-client-rates";
import { useUserFormats } from "@/hooks/use-user-formats";
import { ContinueEntryButton } from "./continue-entry-button";
import { EntriesPager, EntriesTotalsRow } from "./entries-list-summary";
import {
  ADHOC,
  SNAPSHOT_RATE,
  catalogRateId,
  emptyEntryForm,
  resolveRateSelection,
  type RateSnapshot,
} from "./entry-form-helpers";
import { useEntriesList } from "./use-entries-list";
import { WorkTemplatePicker, type WorkTemplate } from "@/components/work-template-picker";

interface Project {
  id: string;
  name: string;
  clientId: string;
  clientName: string;
}

interface Client {
  id: string;
  name: string;
  currency?: string;
}

// Stable empty defaults — a fresh `[]` per render would change identity and
// re-trigger the rates effect (which depends on `projects`).
const EMPTY_PROJECTS: Project[] = [];
const EMPTY_CLIENTS: Client[] = [];

interface TaskOption {
  id: string;
  name: string;
  done: boolean;
}

interface TimeEntry {
  id: string;
  projectId: string;
  projectName: string;
  clientId: string;
  clientName: string;
  description: string;
  startTime: string | null;
  endTime: string | null;
  duration: number;
  date: string;
  tags: string[];
  notes: string | null;
  isBillable: boolean;
  createdAt: string;
  pausedAt: string | null;
  totalPausedTime: number | null;
  taskId: string | null;
  taskName: string | null;
  billingKind?: "hourly" | "item";
  rate?: number | null;
  rateLabel?: string | null;
  unit?: string | null;
  quantity?: number | null;
  itemRef?: number | null;
  discountPercent?: number | null;
  currency?: string;
  chargeDocumentId?: string | null;
  chargeDocNumber?: number | null;
  chargeDocStatus?: "pending" | "partial" | "paid" | "canceled" | null;
  writtenOffAt?: string | null;
}

/** First/last day of a date's month + its YYYY-MM key, as local-date strings. */
function monthRange(d: Date): { start: string; end: string; key: string } {
  const y = d.getFullYear();
  const m = d.getMonth();
  const fmt = (x: Date) =>
    `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  return {
    start: fmt(new Date(y, m, 1)),
    end: fmt(new Date(y, m + 1, 0)),
    key: `${y}-${String(m + 1).padStart(2, "0")}`,
  };
}

/** Un-rounded billed amount for an entry (records log shows actual worked value). */
function entryAmount(entry: TimeEntry): number {
  const base = entry.billingKind === "item"
    ? calcItemAmount(entry.quantity, entry.rate)
    : calcHourlyAmount(entry.duration, entry.rate);
  return applyPercentDiscount(base, entry.discountPercent);
}

interface GroupedProjects {
  [clientId: string]: {
    clientName: string;
    projects: Project[];
  };
}

export default function EntriesPage() {
  const t = useTranslations("Entries");
  const tRoot = useTranslations();
  const locale = useLocale();
  const formats = useUserFormats();
  const resolveValidation = useValidationMessage();
  // Shared, cache-deduped lists (one fetch per app, reused across navigation).
  // Stable empty defaults keep array identity constant while loading.
  const { data: projectsData, isPending: projectsLoading } = useProjects<Project>();
  const { data: clientsData, isPending: clientsLoading } = useClients<Client>();
  const projects = projectsData ?? EMPTY_PROJECTS;
  const clients = clientsData ?? EMPTY_CLIENTS;
  const [showForm, setShowForm] = useState(false);
  const [editingEntry, setEditingEntry] = useState<TimeEntry | null>(null);
  // Two-step form selection: with several clients, pick the client first and
  // see only its projects (mirrors the timer start modal).
  const [formClientId, setFormClientId] = useState("");
  // `appToday()` — NOT toISOString(), which is the UTC day and pre-fills yesterday
  // between local midnight and 03:00. Hardcoding the app timezone (rather than the
  // browser's) keeps this default aligned with the server's month/week boundaries.
  const [formData, setFormData] = useState(emptyEntryForm);
  const formCurrency =
    clients.find((client) => client.id === formClientId)?.currency ??
    editingEntry?.currency ??
    "ILS";
  const [formTasks, setFormTasks] = useState<TaskOption[]>([]);
  const [templateSnapshot, setTemplateSnapshot] = useState<RateSnapshot | null>(null);
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [entryToDelete, setEntryToDelete] = useState<TimeEntry | null>(null);

  // Field validation errors
  const [fieldErrors, setFieldErrors] = useState<{
    projectId?: string;
    date?: string;
    duration?: string;
    description?: string;
    adhocName?: string;
    adhocPrice?: string;
  }>({});
  const [deleting, setDeleting] = useState(false);
  // Default to the current month — the user can widen/change the range.
  const [filters, setFilters] = useState(() => {
    const { start, end } = monthRange(new Date());
    return { clientId: "", projectId: "", startDate: start, endDate: end, billingStatus: "" };
  });
  const [showFilters, setShowFilters] = useState(false);
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [templateTitle, setTemplateTitle] = useState("");

  /** Set the date range to a chosen month (YYYY-MM from <input type="month">). */
  const handleMonthChange = (key: string) => {
    if (!key) return;
    const [y, m] = key.split("-").map(Number);
    const { start, end } = monthRange(new Date(y, m - 1, 1));
    setFilters((prev) => ({ ...prev, startDate: start, endDate: end }));
  };

  // The list always comes back from the server after a change, so the rows, the
  // totals and today's review stay consistent with each other.
  const {
    entries, total, totals, hasMore, status: listStatus, reload, loadMore, loadingMore, loadMoreError,
  } = useEntriesList<TimeEntry>(filters);
  const [reviewKey, setReviewKey] = useState(0);
  const refreshList = useCallback(async () => {
    setReviewKey((key) => key + 1);
    if (!(await reload({ silent: true }))) showErrorToast(t("list.refreshError"));
  }, [reload, t]);

  // Refetch when a timer is stopped elsewhere (e.g. the persistent timer bar),
  // so the just-saved record appears without a manual page refresh.
  const { onTimerStopped } = useTimer();
  useEffect(() => onTimerStopped(() => void refreshList()), [onTimerStopped, refreshList]);

  // Fetch tasks when project changes in form
  useEffect(() => {
    if (!formData.projectId) {
      setFormTasks([]);
      return;
    }
    let cancelled = false;
    const fetchTasks = async () => {
      try {
        // Tasks are now global (Kanban board), filtered by project. The old
        // per-project /api/projects/[id]/tasks endpoint was removed.
        const response = await fetch(`/api/tasks?projectId=${formData.projectId}`);
        const data = await response.json();
        if (data.success && !cancelled) {
          setFormTasks(
            (data.tasks || []).map((task: { id: string; title: string; status: string }) => ({
              id: task.id,
              name: task.title,
              done: task.status === "done",
            }))
          );
        }
      } catch (error) {
        console.error("Error fetching tasks:", error);
      }
    };
    fetchTasks();
    return () => {
      cancelled = true;
    };
  }, [formData.projectId]);

  // Finished tasks are hidden, except the one this entry belongs to.
  const taskOptions = formTasks.filter((task) => !task.done || task.id === formData.taskId);

  // The rates to pick from. An edited entry's project may be missing from the
  // shared (non-archived) list, so fall back to the entry's own client.
  const formRatesClientId =
    projects.find((p) => p.id === formData.projectId)?.clientId ??
    (editingEntry?.projectId === formData.projectId ? editingEntry?.clientId : undefined);
  const { rates: formRates, status: ratesStatus, retry: retryRates } = useClientRates(
    formRatesClientId,
    formData.projectId
  );

  // The price saved on the edited entry / applied template.
  const rateSnapshot = useMemo<RateSnapshot | null>(
    () =>
      editingEntry
        ? {
            billingKind: editingEntry.billingKind ?? "hourly",
            rate: editingEntry.rate ?? null,
            rateLabel: editingEntry.rateLabel ?? null,
            unit: editingEntry.unit ?? null,
          }
        : templateSnapshot,
    [editingEntry, templateSnapshot]
  );
  const rateMode = editingEntry ? "edit" : templateSnapshot ? "template" : "new";

  // Preselect a rate/item once rates load (or the kind/source changes).
  useEffect(() => {
    if (ratesStatus !== "ready") return;
    setFormData((form) => resolveRateSelection(form, formRates, rateSnapshot, rateMode));
  }, [formRates, ratesStatus, formData.billingKind, formData.rateId, rateSnapshot, rateMode]);

  const ratesPending = formData.projectId !== "" && ratesStatus !== "ready";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ratesPending) return; // never save against a price we haven't resolved
    setFormError("");
    setFieldErrors({});

    // Validate form fields
    const errors: typeof fieldErrors = {};

    // Validate project
    const projectValidation = validateRequired(formData.projectId, "project");
    if (!projectValidation.isValid) {
      errors.projectId = resolveValidation(projectValidation.code);
    }

    // Validate date
    const dateValidation = validateDate(formData.date, true);
    if (!dateValidation.isValid) {
      errors.date = resolveValidation(dateValidation.code);
    }

    // Validate duration (hours) or quantity + item selection (item)
    if (formData.billingKind === "item") {
      const q = parseFloat(formData.quantity);
      if (!formData.quantity || isNaN(q) || q <= 0) {
        errors.duration = t("validation.quantityInvalid");
      } else if (!formData.rateId) {
        errors.duration = t("validation.selectItem");
      }
      // Ad-hoc item: name + unit price are required.
      if (formData.rateId === ADHOC) {
        const price = parseFloat(formData.adhocPrice);
        if (!formData.adhocName.trim()) {
          errors.adhocName = t("validation.itemNameRequired");
        }
        if (formData.adhocPrice === "" || isNaN(price) || price < 0) {
          errors.adhocPrice = t("validation.unitPriceRequired");
        }
      }
    } else {
      const durationValidation = validateNumber(formData.duration, true, 1);
      if (!durationValidation.isValid) {
        errors.duration = resolveValidation(durationValidation.code);
      }
    }

    // Validate description
    const descValidation = validateRequired(formData.description, "description");
    if (!descValidation.isValid) {
      errors.description = resolveValidation(descValidation.code);
    }

    // If there are errors, display them and don't submit
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);

    try {
      const isEditing = editingEntry !== null;
      const url = isEditing ? `/api/entries/${editingEntry.id}` : "/api/entries";
      const method = isEditing ? "PUT" : "POST";

      const isItem = formData.billingKind === "item";
      const isAdhoc = isItem && formData.rateId === ADHOC;
      const chosen = formRates.find((r) => r.id === formData.rateId);
      // The saved price of the edited entry / applied template, same kind only
      // (an item's unit price must never become an hourly rate).
      const own = rateSnapshot?.billingKind === formData.billingKind ? rateSnapshot : null;
      // Ad-hoc lines carry typed name+price; catalog lines snapshot the chosen
      // rate. When editing and no catalog rate is chosen (rate deleted/renamed,
      // or it came from the profile default and never had a catalog entry), fall
      // back to the entry's own snapshot so editing other fields never zeroes it.
      const itemRate = isAdhoc ? parseFloat(formData.adhocPrice) || 0 : chosen?.rate ?? own?.rate ?? null;
      const itemLabel = isAdhoc ? formData.adhocName.trim() : chosen?.name ?? own?.rateLabel ?? null;
      // Ad-hoc items carry a typed unit noun ("יום"/"פגישה"); empty → null.
      // Catalog items snapshot the chosen rate's unit.
      const itemUnit = isAdhoc ? (formData.adhocUnit.trim() || null) : chosen?.unit ?? null;
      // Hourly lines snapshot the chosen hourly rate/label so the amount survives
      // create AND edit. Sending null here zeroes the entry's price (regression),
      // so fall back to the entry's own snapshot when nothing is chosen on edit.
      const hourlyRate = chosen?.rate ?? own?.rate ?? null;
      const hourlyLabel = chosen?.name ?? own?.rateLabel ?? null;
      // Empty/invalid discount input → no discount (null); the API enforces 0–100.
      const parsedDiscount = parseFloat(formData.discountPercent);
      const discountPercent =
        Number.isFinite(parsedDiscount) && parsedDiscount > 0 ? parsedDiscount : null;

      const response = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          projectId: formData.projectId,
          taskId: formData.taskId || null,
          date: formData.date,
          billingKind: formData.billingKind,
          duration: isItem ? 0 : parseInt(formData.duration, 10),
          quantity: isItem ? parseFloat(formData.quantity) || 0 : null,
          rate: isItem ? itemRate : hourlyRate,
          rateLabel: isItem ? itemLabel : hourlyLabel,
          unit: isItem ? itemUnit : null,
          description: formData.description,
          notes: formData.notes || undefined,
          isBillable: formData.isBillable,
          discountPercent,
          tags: [],
        }),
      });

      const data = await response.json();

      if (data.success) {
        const selectedProjectRecord = projects.find((project) => project.id === formData.projectId);
        if (!isEditing && selectedProjectRecord) {
          writeRecentWorkContext({
            projectId: formData.projectId,
            clientId: selectedProjectRecord.clientId,
            rateId: formData.rateId || undefined,
            billingKind: formData.billingKind,
          });
        }
        void refreshList();

        // Optionally persist an ad-hoc item to the client for reuse. Best-effort:
        // the entry is already saved, so a failure here only warns — it never
        // rolls back the entry.
        if (isAdhoc && formData.saveItemToClient) {
          const clientId = projects.find((p) => p.id === formData.projectId)?.clientId;
          if (clientId) {
            try {
              const r = await fetch(`/api/clients/${clientId}/rates`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: itemLabel, rate: itemRate, unit: itemUnit }),
              });
              const rd = await r.json();
              if (rd.success) {
                showSuccessToast(rd.created ? t("toast.itemSaved") : t("toast.itemAlreadyExists"));
              } else {
                showErrorToast(t("toast.itemNotSaved"));
              }
            } catch (err) {
              console.error("Error saving item to client:", err);
              showErrorToast(t("toast.itemNotSaved"));
            }
          }
        }

        if (!isEditing && saveAsTemplate && selectedProjectRecord) {
          try {
            const templateResponse = await fetch("/api/work-templates", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                clientId: selectedProjectRecord.clientId,
                projectId: formData.projectId,
                rateId: catalogRateId(formRates, formData.rateId),
                title: templateTitle.trim() || formData.description.trim(),
                description: formData.description.trim(),
                notes: formData.notes || null,
                billingKind: formData.billingKind,
                duration: isItem ? null : parseInt(formData.duration, 10),
                quantity: isItem ? parseFloat(formData.quantity) || 0 : null,
                rate: isItem ? itemRate : hourlyRate,
                rateLabel: isItem ? itemLabel : hourlyLabel,
                unit: isItem ? itemUnit : null,
                isBillable: formData.isBillable,
                discountPercent,
              }),
            });
            if (templateResponse.ok) showSuccessToast(t("templates.saved"));
            else showErrorToast(t("templates.saveError"));
          } catch {
            showErrorToast(t("templates.saveError"));
          }
        }

        // Reset form and close
        setFormData(emptyEntryForm());
        setTemplateSnapshot(null);
        setShowForm(false);
        setEditingEntry(null);
        setFieldErrors({});
        setSaveAsTemplate(false);
        setTemplateTitle("");
      } else {
        setFormError(
          data.error_code
            ? messageForError(data, tRoot)
            : isEditing
              ? t("error.update")
              : t("error.create")
        );
      }
    } catch (error) {
      console.error("Error saving entry:", error);
      setFormError(editingEntry ? t("error.update") : t("error.create"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (entry: TimeEntry) => {
    // Entries claimed by a charge document are locked (edit + delete). The
    // buttons are already disabled; this guards any other call path.
    if (entry.chargeDocumentId) {
      showErrorToast(t("entry.billedLocked", { number: entry.chargeDocNumber ?? 0 }));
      return;
    }
    setEditingEntry(entry);
    setTemplateSnapshot(null);
    setFormClientId(entry.clientId);
    setFormData({
      projectId: entry.projectId,
      taskId: entry.taskId || "",
      date: dateInputValue(entry.date),
      duration: entry.duration.toString(),
      description: entry.description,
      notes: entry.notes || "",
      isBillable: entry.isBillable,
      billingKind: entry.billingKind ?? "hourly",
      rateId: "", // resolved by the preselect effect (matches rateLabel, else ad-hoc)
      quantity: entry.quantity?.toString() ?? "",
      adhocName: "", // filled by the preselect effect when the item isn't in the catalog
      adhocUnit: "", // ditto
      adhocPrice: "",
      saveItemToClient: false,
      discountPercent: entry.discountPercent != null ? String(entry.discountPercent) : "",
    });
    setShowForm(true);
  };

  const handleCancelEdit = () => {
    setEditingEntry(null);
    setFormClientId("");
    setFormData(emptyEntryForm());
    setTemplateSnapshot(null);
    setShowForm(false);
  };

  // Open a fresh manual-entry form directly in the requested mode. Lets the
  // header (and dashboard deep-links) jump straight to "hours" or "item" without
  // making the user open the form and then flip the toggle.
  const openManualEntry = useCallback((kind: "hourly" | "item", task?: UnloggedTask) => {
    const recent = task ? null : readRecentWorkContext();
    const recentProject = recent && projects.find((project) => project.id === recent.projectId);
    setEditingEntry(null);
    setTemplateSnapshot(null);
    setFormError("");
    setFormClientId(task?.clientId ?? recentProject?.clientId ?? "");
    setFormData({
      ...emptyEntryForm(),
      projectId: task?.projectId ?? recentProject?.id ?? "",
      taskId: task?.id ?? "",
      description: task?.title ?? "",
      billingKind: kind,
      rateId: recent?.billingKind === kind ? recent.rateId ?? "" : "",
    });
    setFieldErrors({});
    setSaveAsTemplate(false);
    setTemplateTitle("");
    setShowForm(true);
  }, [projects]);

  const applyWorkTemplate = useCallback((template: WorkTemplate) => {
    const project = projects.find((item) => item.id === template.projectId);
    if (!project) return;
    setEditingEntry(null);
    setTemplateSnapshot({
      billingKind: template.billingKind,
      rate: template.rate,
      rateLabel: template.rateLabel,
      unit: template.unit,
    });
    setFormClientId(project.clientId);
    setFormData((current) => ({
      ...current,
      projectId: template.projectId,
      taskId: "",
      billingKind: template.billingKind,
      rateId: template.rateId ?? "",
      duration: template.duration == null ? "" : String(template.duration),
      quantity: template.quantity == null ? "" : String(template.quantity),
      description: template.description,
      notes: template.notes ?? "",
      isBillable: template.isBillable,
      // Filled from the snapshot when the template's item left the catalog.
      adhocName: "",
      adhocUnit: "",
      adhocPrice: "",
      discountPercent: template.discountPercent != null ? String(template.discountPercent) : "",
    }));
    setFieldErrors({});
  }, [projects]);

  // Keyboard shortcut: 'n' opens a new entry. Escape closes it via the Dialog.
  useKeyboardShortcut({
    key: "n",
    callback: () => openManualEntry("hourly"),
    disabled: showForm,
  });

  // Deep link: /entries?new=item|manual&projectId=… or &clientId=… opens the form
  // in that mode with that project, or the client's first active one, selected.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const mode = params.get("new");
    const requestedClientId = params.get("clientId");
    // "View all entries" on a project page: every period of that project.
    const requestedProjectId = params.get("projectId");
    if (!mode && requestedProjectId) {
      setFilters({ clientId: "", projectId: requestedProjectId, startDate: "", endDate: "", billingStatus: "" });
      window.history.replaceState({}, "", window.location.pathname);
      return;
    }
    if (mode && (requestedClientId || requestedProjectId) && projectsLoading) return;
    if (mode === "item") openManualEntry("item");
    else if (mode === "manual") openManualEntry("hourly");
    if (mode && (requestedClientId || requestedProjectId)) {
      const preferredProject = projects.find((project) =>
        requestedProjectId ? project.id === requestedProjectId : project.clientId === requestedClientId
      );
      setFormClientId(preferredProject?.clientId ?? requestedClientId ?? "");
      if (preferredProject) {
        setFormData((current) => ({ ...current, projectId: preferredProject.id, taskId: "", rateId: "" }));
      }
    }
    if (mode) window.history.replaceState({}, "", window.location.pathname);
  }, [openManualEntry, projects, projectsLoading]);

  const handleDeleteClick = (entry: TimeEntry) => {
    setEntryToDelete(entry);
  };

  const handleDeleteConfirm = async () => {
    if (!entryToDelete) return;

    setDeleting(true);
    try {
      const response = await fetch(`/api/entries/${entryToDelete.id}`, {
        method: "DELETE",
      });

      const data = await response.json();

      if (data.success) {
        void refreshList();
        setEntryToDelete(null);
        // Delete is only reachable from within the edit form — close it on success.
        setShowForm(false);
        setEditingEntry(null);
        showSuccessToast(t("toast.deleted"));
      } else {
        showErrorToast(data.error_code ? messageForError(data, tRoot) : t("error.delete"));
      }
    } catch (error) {
      console.error("Error deleting entry:", error);
      showErrorToast(t("error.delete"));
    } finally {
      setDeleting(false);
    }
  };

  const cancelDelete = () => {
    setEntryToDelete(null);
  };

  const handleFilterChange = (key: string, value: string) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  /** Restore a written-off entry back to the billable pool. */
  const handleRestoreWriteOff = async (entry: TimeEntry) => {
    try {
      const res = await fetch(`/api/entries/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ writtenOff: false }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showErrorToast(json.error_code ? messageForError(json, tRoot) : t("entry.restoreWriteOffError"));
        return;
      }
      showSuccessToast(t("entry.restoreWriteOffSuccess"));
      void refreshList();
    } catch {
      showErrorToast(t("entry.restoreWriteOffError"));
    }
  };

  const clearFilters = () => {
    const { start, end } = monthRange(new Date());
    setFilters({ clientId: "", projectId: "", startDate: start, endDate: end, billingStatus: "" });
  };

  const getFilteredProjects = () => {
    if (!filters.clientId) return projects;
    return projects.filter((p) => p.clientId === filters.clientId);
  };

  const formatDuration = (minutes: number): string => {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return `${hours}:${mins.toString().padStart(2, "0")}`;
  };

  const isEntryRunning = (entry: TimeEntry): boolean => {
    return entry.startTime !== null && entry.endTime === null;
  };

  // Group projects by client
  const groupedProjects = projects.reduce<GroupedProjects>((acc, project) => {
    if (!acc[project.clientId]) {
      acc[project.clientId] = {
        clientName: project.clientName,
        projects: [],
      };
    }
    acc[project.clientId].projects.push(project);
    return acc;
  }, {});

  // Clients that actually have projects (a timer/entry must attach to a project).
  const formClients = Object.entries(groupedProjects).map(([id, group]) => ({
    id,
    name: group.clientName,
  }));
  const formMultiClient = formClients.length > 1;
  const formProjects = formMultiClient
    ? formClientId
      ? projects.filter((p) => p.clientId === formClientId)
      : []
    : projects;

  return (
    <AppLayout>
      <PageContainer>
        <PageHeader title={t("pageTitle")}>
          <Button className="flex-1 sm:flex-initial" onClick={() => openManualEntry("hourly")}>
            {t("addTimeEntry")}
            <kbd className="hidden rounded border border-primary-foreground/25 px-1.5 font-mono text-xs font-normal lg:inline-block">N</kbd>
          </Button>
          <Button className="flex-1 sm:flex-initial" variant="outline" onClick={() => openManualEntry("item")}>
            {t("addBillingItem")}
          </Button>
          {/* Icon only on phones, where the two add buttons share the row. */}
          <Link href="/entries/import" aria-label={t("importCsv")} title={t("importCsv")} className={buttonVariants({ variant: "ghost", className: "px-3" })}>
            <FileUp aria-hidden="true" className="h-4 w-4" />
            <span className="hidden sm:inline">{t("importCsv")}</span>
          </Link>
        </PageHeader>

        <DailyReconciliation
          onLogWork={() => openManualEntry("hourly")}
          onLogTask={(task) => openManualEntry("hourly", task)}
          refreshKey={reviewKey}
        />

        {/* Filters Section */}
        <div className="mb-4 rounded-[var(--radius-card)] border border-border bg-card p-3 sm:px-4">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <div className="flex items-center gap-2">
              <label htmlFor="filterMonth" className="sr-only">{t("filters.month")}</label>
              <MonthField
                id="filterMonth"
                locale={locale}
                ariaLabel={t("filters.month")}
                value={filters.startDate ? filters.startDate.slice(0, 7) : ""}
                onChange={handleMonthChange}
              />
              {(filters.clientId || filters.projectId || filters.billingStatus) && (
                <span className="bg-secondary text-secondary-foreground rounded-full text-xs px-2 py-0.5 font-semibold">
                  {[filters.clientId, filters.projectId, filters.billingStatus].filter(Boolean).length}
                </span>
              )}
            </div>
            {listStatus === "ready" && entries.length > 0 && <EntriesTotalsRow totals={totals} />}
            <Button variant="ghost" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)} className="px-3">
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              {showFilters ? t("filters.hideAdvanced") : t("filters.advanced")}
            </Button>
          </div>

          {showFilters && (
            <div className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3 lg:grid-cols-4">
              <div>
                <label htmlFor="filterClient" className="block text-sm font-medium text-foreground mb-1">
                  {t("filters.client")}
                </label>
                <SimpleSelect
                  id="filterClient"
                  value={filters.clientId}
                  onChange={(v) => {
                    handleFilterChange("clientId", v);
                    handleFilterChange("projectId", ""); // Reset project when client changes
                  }}
                  disabled={clientsLoading}
                  options={[
                    { value: "", label: t("filters.allClients") },
                    ...clients.map((client) => ({
                      value: client.id,
                      label: client.name,
                    })),
                  ]}
                />
              </div>

              <div>
                <label htmlFor="filterProject" className="block text-sm font-medium text-foreground mb-1">
                  {t("filters.project")}
                </label>
                <SimpleSelect
                  id="filterProject"
                  value={filters.projectId}
                  onChange={(v) => handleFilterChange("projectId", v)}
                  disabled={projectsLoading}
                  options={[
                    { value: "", label: t("filters.allProjects") },
                    ...getFilteredProjects().map((project) => ({
                      value: project.id,
                      label: project.name,
                    })),
                  ]}
                />
              </div>

              <div>
                <label htmlFor="filterStartDate" className="block text-sm font-medium text-foreground mb-1">
                  {t("filters.startDate")}
                </label>
                <input
                  type="date"
                  id="filterStartDate"
                  value={filters.startDate}
                  onChange={(e) => handleFilterChange("startDate", e.target.value)}
                  className="block w-full rounded-[var(--radius)] border border-border px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div>
                <label htmlFor="filterEndDate" className="block text-sm font-medium text-foreground mb-1">
                  {t("filters.endDate")}
                </label>
                <input
                  type="date"
                  id="filterEndDate"
                  value={filters.endDate}
                  onChange={(e) => handleFilterChange("endDate", e.target.value)}
                  className="block w-full rounded-[var(--radius)] border border-border px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div>
                <label htmlFor="filterBillingStatus" className="block text-sm font-medium text-foreground mb-1">
                  {t("filters.billingStatus")}
                </label>
                <SimpleSelect
                  id="filterBillingStatus"
                  value={filters.billingStatus}
                  onChange={(v) => handleFilterChange("billingStatus", v)}
                  options={[
                    { value: "", label: t("filters.billingAll") },
                    { value: "billed", label: t("filters.billingBilled") },
                    { value: "unbilled", label: t("filters.billingUnbilled") },
                    { value: "written_off", label: t("filters.billingWrittenOff") },
                    { value: "not_billable", label: t("filters.billingNotBillable") },
                  ]}
                />
              </div>

              <div className="flex items-end justify-end lg:col-span-3">
                <button
                  onClick={clearFilters}
                  className="min-h-11 rounded-[var(--radius)] border border-border px-4 py-2 text-sm text-foreground transition-colors hover:bg-muted"
                >
                  {t("filters.clear")}
                </button>
              </div>
            </div>
          )}

          {/* Active filters — client/project only; the month picker owns the date range */}
          {(filters.clientId || filters.projectId) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {filters.clientId && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 ps-3 pe-1.5 py-1 text-sm text-primary">
                  {clients.find((c) => c.id === filters.clientId)?.name}
                  <button
                    onClick={() => handleFilterChange("clientId", "")}
                    className="flex h-11 w-11 items-center justify-center rounded-full text-primary/70 transition-colors hover:bg-primary/20 hover:text-primary"
                    aria-label={t("filters.removeClientFilter")}
                  >
                    ×
                  </button>
                </span>
              )}
              {filters.projectId && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 ps-3 pe-1.5 py-1 text-sm text-primary">
                  {projects.find((p) => p.id === filters.projectId)?.name}
                  <button
                    onClick={() => handleFilterChange("projectId", "")}
                    className="flex h-11 w-11 items-center justify-center rounded-full text-primary/70 transition-colors hover:bg-primary/20 hover:text-primary"
                    aria-label={t("filters.removeProjectFilter")}
                  >
                    ×
                  </button>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Add/Edit Entry Form — bottom sheet on mobile, centered dialog on desktop */}
        <Dialog
          open={showForm}
          onOpenChange={(open) => {
            if (!open) handleCancelEdit();
          }}
        >
          <DialogContent variant="sheet" showCloseButton={false} className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>
                {editingEntry
                  ? formData.billingKind === "item"
                    ? t("form.editItemTitle")
                    : t("form.editTitle")
                  : formData.billingKind === "item"
                    ? t("form.newItemTitle")
                    : t("form.newTitle")}
              </DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
              {formError && (
                <div className="rounded-md bg-destructive/10 p-4 text-sm text-destructive">
                  {formError}
                </div>
              )}

              {!editingEntry && <WorkTemplatePicker onApply={applyWorkTemplate} />}

              <div className="grid grid-cols-2 gap-x-3 gap-y-4">
                {formMultiClient && (
                  <div className="col-span-2">
                    <label htmlFor="formClientId" className="block text-sm font-medium text-foreground">
                      {t("form.clientLabel")}
                    </label>
                    <SimpleSelect
                      id="formClientId"
                      value={formClientId}
                      onChange={(v) => {
                        setFormClientId(v);
                        // The previous project belongs to another client now.
                        setTemplateSnapshot(null);
                        setFormData({ ...formData, projectId: "", taskId: "", rateId: "" });
                      }}
                      placeholder={t("form.selectClient")}
                      className="mt-1"
                      disabled={submitting || projectsLoading}
                      options={formClients.map((client) => ({
                        value: client.id,
                        label: client.name,
                      }))}
                    />
                  </div>
                )}

                <div className="col-span-2">
                  <label htmlFor="projectId" className="block text-sm font-medium text-foreground">
                    {t("form.projectLabel")}
                  </label>
                  <SimpleSelect
                    id="projectId"
                    value={formData.projectId}
                    onChange={(v) => {
                      // Another project: its own default price applies.
                      setTemplateSnapshot(null);
                      setFormData({ ...formData, projectId: v, taskId: "", rateId: "" });
                    }}
                    placeholder={
                      formMultiClient && !formClientId
                        ? t("form.selectClientFirst")
                        : t("form.selectProject")
                    }
                    className={`mt-1 ${fieldErrors.projectId ? "border-destructive" : ""}`}
                    disabled={submitting || projectsLoading || (formMultiClient && !formClientId)}
                    options={formProjects.map((project) => ({
                      value: project.id,
                      label: project.name,
                    }))}
                  />
                  {fieldErrors.projectId && (
                    <p className="mt-1 text-xs text-destructive">{fieldErrors.projectId}</p>
                  )}
                  {projects.length === 0 && !projectsLoading && (
                    <Link
                      href="/projects?create=true"
                      className="mt-1 inline-block text-xs text-primary hover:text-primary/90"
                    >
                      {t("form.createProject")}
                    </Link>
                  )}
                </div>

                {formData.projectId && taskOptions.length > 0 && (
                  <div className="col-span-2">
                    <label htmlFor="taskId" className="block text-sm font-medium text-foreground">
                      {t("form.taskLabel")}
                    </label>
                    <SimpleSelect
                      id="taskId"
                      value={formData.taskId}
                      onChange={(v) => setFormData({ ...formData, taskId: v })}
                      className="mt-1"
                      disabled={submitting}
                      options={[
                        { value: "", label: t("form.noTask") },
                        ...taskOptions.map((task) => ({
                          value: task.id,
                          label: task.name,
                        })),
                      ]}
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="date" className="block text-sm font-medium text-foreground">
                    {t("form.dateLabel")}
                  </label>
                  <input
                    type="date"
                    id="date"
                    required
                    value={formData.date}
                    onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                    className={`mt-1 block w-full rounded-[var(--radius)] px-3 py-2 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 ${fieldErrors.date ? "border border-destructive" : "border border-border"}`}
                    disabled={submitting}
                  />
                  {fieldErrors.date && (
                    <p className="mt-1 text-xs text-destructive">{fieldErrors.date}</p>
                  )}
                </div>

                {/* Billing type toggle: hours vs item — pairs beside the date field */}
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">{t("form.kindLabel")}</label>
                  <div className="flex w-full rounded-[var(--radius)] border border-border p-0.5">
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, billingKind: "hourly", rateId: "" })}
                      className={`min-h-11 flex-1 rounded px-2 py-2 text-sm ${formData.billingKind === "hourly" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
                      disabled={submitting}
                    >
                      {t("form.kindHours")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, billingKind: "item", rateId: "" })}
                      className={`min-h-11 flex-1 rounded px-2 py-2 text-sm ${formData.billingKind === "item" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
                      disabled={submitting}
                    >
                      {t("form.kindItem")}
                    </button>
                  </div>
                </div>

                {formData.billingKind === "hourly" ? (
                  <>
                    <div>
                      <label htmlFor="duration" className="block text-sm font-medium text-foreground">
                        {t("form.durationLabel")}
                      </label>
                      <input
                        type="number"
                        id="duration"
                        min="1"
                        step="1"
                        value={formData.duration}
                        onChange={(e) => setFormData({ ...formData, duration: e.target.value })}
                        className={`mt-1 block w-full rounded-[var(--radius)] px-3 py-2 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 ${fieldErrors.duration ? "border border-destructive" : "border border-border"}`}
                        disabled={submitting}
                        placeholder={t("form.durationPlaceholder")}
                      />
                      {fieldErrors.duration && (
                        <p className="mt-1 text-xs text-destructive">{fieldErrors.duration}</p>
                      )}
                      <p className="mt-1 text-xs text-muted-foreground">{t("form.durationHelp")}</p>
                    </div>

                    {(formRates.some((r) => r.kind === "hourly") ||
                      (formData.rateId === SNAPSHOT_RATE && rateSnapshot)) && (
                      <div className="col-span-2">
                        <label htmlFor="entryRate" className="block text-sm font-medium text-foreground">
                          {t("form.rateLabel")}
                        </label>
                        <SimpleSelect
                          id="entryRate"
                          value={formData.rateId}
                          onChange={(v) => setFormData({ ...formData, rateId: v })}
                          className="mt-1"
                          disabled={submitting}
                          options={[
                            // The entry's/template's own rate, shown when it
                            // has no catalog match (default-cascade or deleted rate)
                            // so the price stays visible and selectable.
                            ...(formData.rateId === SNAPSHOT_RATE && rateSnapshot
                              ? [{
                                  value: SNAPSHOT_RATE,
                                  label: t("form.hourlyRateOption", {
                                    name: rateSnapshot.rateLabel ?? "—",
                                    rate: rateSnapshot.rate ?? 0,
                                  }),
                                }]
                              : []),
                            ...formRates
                              .filter((r) => r.kind === "hourly")
                              .map((r) => ({
                                value: r.id,
                                label: t("form.hourlyRateOption", { name: r.name, rate: r.rate }),
                              })),
                          ]}
                        />
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="col-span-2">
                      <label htmlFor="entryItem" className="block text-sm font-medium text-foreground">
                        {t("form.itemLabel")}
                      </label>
                      <SimpleSelect
                        id="entryItem"
                        value={formData.rateId}
                        onChange={(v) => setFormData({ ...formData, rateId: v })}
                        className={`mt-1 ${fieldErrors.duration ? "border-destructive" : ""}`}
                        disabled={submitting}
                        options={[
                          { value: ADHOC, label: t("form.adhocOption") },
                          ...formRates
                            .filter((r) => r.kind === "item")
                            .map((r) => ({
                              value: r.id,
                              label: t("form.itemRateOption", { name: r.name, rate: r.rate }),
                            })),
                        ]}
                      />
                    </div>

                    {/* Ad-hoc item: typed name + unit price, optionally saved to the client */}
                    {formData.rateId === ADHOC && (
                      <>
                        <datalist id="unit-suggestions">
                          {tRoot("Units.suggestions").split(",").map((u) => (
                            <option key={u} value={u} />
                          ))}
                        </datalist>
                        <div className="col-span-2">
                          <label htmlFor="adhocName" className="block text-sm font-medium text-foreground">
                            {t("form.adhocNameLabel")}
                          </label>
                          <input
                            type="text"
                            id="adhocName"
                            value={formData.adhocName}
                            onChange={(e) => setFormData({ ...formData, adhocName: e.target.value })}
                            className={`mt-1 block w-full rounded-[var(--radius)] px-3 py-2 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 ${fieldErrors.adhocName ? "border border-destructive" : "border border-border"}`}
                            disabled={submitting}
                            placeholder={t("form.adhocNamePlaceholder")}
                          />
                          {fieldErrors.adhocName && (
                            <p className="mt-1 text-xs text-destructive">{fieldErrors.adhocName}</p>
                          )}
                        </div>

                        <div>
                          <label htmlFor="adhocUnit" className="block text-sm font-medium text-foreground">
                            {t("form.adhocUnitLabel")}
                          </label>
                          <input
                            type="text"
                            id="adhocUnit"
                            list="unit-suggestions"
                            value={formData.adhocUnit}
                            onChange={(e) => setFormData({ ...formData, adhocUnit: e.target.value })}
                            className="mt-1 block w-full rounded-[var(--radius)] border border-border px-3 py-2 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                            disabled={submitting}
                            maxLength={30}
                            placeholder={t("form.adhocUnitPlaceholder")}
                          />
                        </div>

                        <div>
                          <label htmlFor="adhocPrice" className="block text-sm font-medium text-foreground">
                            {t("form.adhocPriceLabel", { currency: formCurrency })}
                          </label>
                          <input
                            type="number"
                            id="adhocPrice"
                            min="0"
                            step="0.01"
                            value={formData.adhocPrice}
                            onChange={(e) => setFormData({ ...formData, adhocPrice: e.target.value })}
                            className={`mt-1 block w-full rounded-[var(--radius)] px-3 py-2 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 ${fieldErrors.adhocPrice ? "border border-destructive" : "border border-border"}`}
                            disabled={submitting}
                            placeholder={t("form.adhocPricePlaceholder")}
                          />
                          {fieldErrors.adhocPrice && (
                            <p className="mt-1 text-xs text-destructive">{fieldErrors.adhocPrice}</p>
                          )}
                        </div>

                        <div className="self-end">
                          <label htmlFor="saveItemToClient" className="flex items-center gap-2 cursor-pointer min-h-[44px]">
                            <input
                              type="checkbox"
                              id="saveItemToClient"
                              checked={formData.saveItemToClient}
                              onChange={(e) => setFormData({ ...formData, saveItemToClient: e.target.checked })}
                              className="h-5 w-5 rounded border-border text-primary focus:ring-primary"
                              disabled={submitting}
                            />
                            <span className="text-sm text-muted-foreground">{t("form.saveItemToClient")}</span>
                          </label>
                        </div>
                      </>
                    )}

                    <div>
                      <label htmlFor="quantity" className="block text-sm font-medium text-foreground">
                        {t("form.quantityLabel")}
                      </label>
                      <input
                        type="number"
                        id="quantity"
                        min="0"
                        step="1"
                        value={formData.quantity}
                        onChange={(e) => setFormData({ ...formData, quantity: e.target.value })}
                        className={`mt-1 block w-full rounded-[var(--radius)] px-3 py-2 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 ${fieldErrors.duration ? "border border-destructive" : "border border-border"}`}
                        disabled={submitting}
                      />
                      {fieldErrors.duration && (
                        <p className="mt-1 text-xs text-destructive">{fieldErrors.duration}</p>
                      )}
                    </div>
                  </>
                )}

                <div>
                  <label htmlFor="discountPercent" className="block text-sm font-medium text-foreground">
                    {t("form.discountLabel")}
                  </label>
                  <input
                    type="number"
                    id="discountPercent"
                    inputMode="decimal"
                    min="0"
                    max="100"
                    step="0.5"
                    value={formData.discountPercent}
                    onChange={(e) => setFormData({ ...formData, discountPercent: e.target.value })}
                    className="mt-1 block w-full rounded-[var(--radius)] border border-border px-3 py-2 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                    disabled={submitting}
                    placeholder={t("form.discountPlaceholder")}
                  />
                </div>

                <div className="flex items-center self-end">
                  <label htmlFor="isBillable" className="flex items-center gap-2 cursor-pointer min-h-[44px]">
                    <input
                      type="checkbox"
                      id="isBillable"
                      checked={formData.isBillable}
                      onChange={(e) => setFormData({ ...formData, isBillable: e.target.checked })}
                      className="h-5 w-5 rounded border-border text-primary focus:ring-primary"
                      disabled={submitting}
                    />
                    <span className="text-sm font-medium text-foreground">{t("form.billable")}</span>
                  </label>
                </div>

                <div className="col-span-2">
                  <label htmlFor="description" className="block text-sm font-medium text-foreground">
                    {formData.billingKind === "item" ? t("form.detailLabel") : t("form.descriptionLabel")}
                  </label>
                  <input
                    type="text"
                    id="description"
                    required
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    className={`mt-1 block w-full rounded-[var(--radius)] px-3 py-2 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 ${fieldErrors.description ? "border border-destructive" : "border border-border"}`}
                    disabled={submitting}
                    placeholder={
                      formData.billingKind === "item"
                        ? t("form.detailPlaceholder")
                        : t("form.descriptionPlaceholder")
                    }
                  />
                  {fieldErrors.description && (
                    <p className="mt-1 text-xs text-destructive">{fieldErrors.description}</p>
                  )}
                </div>

                <div className="col-span-2">
                  <label htmlFor="notes" className="block text-sm font-medium text-foreground">
                    {t("form.notesLabel")}
                  </label>
                  <textarea
                    id="notes"
                    rows={3}
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    className="mt-1 block w-full rounded-[var(--radius)] border border-border px-3 py-2 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                    disabled={submitting}
                    placeholder={t("form.notesPlaceholder")}
                  />
                </div>

                {!editingEntry && (
                  <div className="col-span-2 rounded-[var(--radius)] border border-border bg-surface/50 p-3">
                    <label htmlFor="saveAsTemplate" className="flex min-h-11 cursor-pointer items-center gap-2">
                      <input id="saveAsTemplate" type="checkbox" checked={saveAsTemplate} onChange={(event) => setSaveAsTemplate(event.target.checked)} className="h-5 w-5 rounded border-border accent-primary" />
                      <span className="text-sm text-foreground">{t("templates.saveToggle")}</span>
                    </label>
                    {saveAsTemplate && (
                      <div className="mt-2">
                        <label htmlFor="templateTitle" className="block text-sm font-medium text-foreground">{t("templates.nameLabel")}</label>
                        <input id="templateTitle" value={templateTitle} onChange={(event) => setTemplateTitle(event.target.value)} maxLength={120} placeholder={t("templates.namePlaceholder")} className="mt-1 block min-h-11 w-full rounded-[var(--radius)] border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20" />
                      </div>
                    )}
                  </div>
                )}
              </div>

              <RatesStatus status={ratesStatus} onRetry={retryRates} />

              <div className="flex items-center justify-between gap-2">
                {/* Delete lives inside edit only — a quiet text action, confirmed before it runs */}
                {editingEntry ? (
                  <button
                    type="button"
                    onClick={() => handleDeleteClick(editingEntry)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--radius)] px-2 text-sm text-destructive transition-colors hover:bg-destructive/10 hover:text-destructive/80"
                    disabled={submitting}
                  >
                    <Trash2 className="h-4 w-4" />
                    {t("form.deleteEntry")}
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleCancelEdit}
                    className="min-h-11 rounded-[var(--radius)] border border-border px-4 py-2 text-foreground transition-colors hover:bg-muted"
                    disabled={submitting}
                  >
                    {t("cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || ratesPending}
                    className="min-h-11 rounded-[var(--radius)] bg-primary px-4 py-2 text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
                  >
                    {submitting ? t("form.saving") : editingEntry ? t("form.update") : t("form.save")}
                  </button>
                </div>
              </div>
            </form>
          </DialogContent>
        </Dialog>

        {/* Entries List — cards of their own on phones, one table card above. */}
        <div className={entries.length > 0 ? "md:overflow-hidden md:rounded-[var(--radius-card)] md:border md:border-border md:bg-card" : "rounded-[var(--radius-card)] border border-border bg-card"}>
          {listStatus === "loading" ? (
            <div role="status" className="p-8 text-center text-muted-foreground">{t("list.loading")}</div>
          ) : listStatus === "error" ? (
            <LoadError message={t("list.error")} onRetry={() => void reload()} />
          ) : entries.length === 0 ? (
            <div className="relative">
              <EmptyState
                icon={Clock}
                message={t("empty.message")}
                description={t("empty.description")}
                actionLabel={t("empty.action")}
                onAction={() => openManualEntry("hourly")}
              />
              <div className="absolute top-8 start-1/2 -translate-x-1/2 opacity-10 pointer-events-none">
                <HourglassSVG className="w-32 h-32 text-primary" />
              </div>
            </div>
          ) : (
            <>
              {/* Table, once the window has room for all its columns beside the sidebar */}
              <div className="hidden overflow-x-auto xl:block">
                <table className="min-w-full divide-y divide-border">
                  <thead className="bg-surface">
                    <tr>
                      <th className="whitespace-nowrap px-4 py-2.5 text-start text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {t("table.date")}
                      </th>
                      <th className="whitespace-nowrap px-4 py-2.5 text-start text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {t("table.description")}
                      </th>
                      <th className="whitespace-nowrap px-4 py-2.5 text-start text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {t("table.client")} / {t("table.project")}
                      </th>
                      <th className="whitespace-nowrap px-4 py-2.5 text-start text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {t("table.durationQuantity")}
                      </th>
                      <th className="whitespace-nowrap px-4 py-2.5 text-start text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {t("table.amount")}
                      </th>
                      <th className="whitespace-nowrap px-4 py-2.5 text-start text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {t("table.actions")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {entries.map((entry) => (
                      <tr key={entry.id} className="transition-colors hover:bg-card-elevated">
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="text-sm text-foreground">
                            {formats.date(entry.date)}
                          </div>
                        </td>
                      {/* Zero max width + full width: takes whatever the other columns leave. */}
                      <td className="w-full max-w-0 px-4 py-3">
                        <div className="flex items-center gap-2">
                          {isEntryRunning(entry) && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success">
                              <span className="relative flex h-1.5 w-1.5">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75"></span>
                                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-success"></span>
                              </span>
                              {t("entry.active")}
                            </span>
                          )}
                          <span dir="auto" className="truncate text-sm font-medium text-foreground">
                            {entry.billingKind === "item" && entry.rateLabel ? entry.rateLabel : entry.description}
                          </span>
                          {!entry.isBillable && (
                            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{t("entry.notBillable")}</span>
                          )}
                          {entry.chargeDocumentId && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                              <Lock className="h-3 w-3" />
                              {t("entry.billedBadge", { number: entry.chargeDocNumber ?? 0 })}
                            </span>
                          )}
                          {entry.writtenOffAt && (
                            <span className="shrink-0 rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-semibold text-warning">
                              {t("entry.writtenOffBadge")}
                            </span>
                          )}
                          {entry.isBillable && !entry.chargeDocumentId && !entry.writtenOffAt && (
                            <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                              {t("entry.pendingBillingBadge")}
                            </span>
                          )}
                        </div>
                        {(() => {
                          const sub: string[] = [];
                          if (entry.billingKind === "item" && entry.rateLabel && entry.description) sub.push(entry.description);
                          if (entry.billingKind !== "item" && entry.rateLabel) sub.push(entry.rateLabel);
                          if (entry.notes) sub.push(entry.notes);
                          if (entry.billingKind === "item" && entry.itemRef != null) sub.push(t("entry.reference", { ref: entry.itemRef }));
                          return sub.length ? (
                            <div dir="auto" className="mt-0.5 truncate text-xs text-muted-foreground">{sub.join(" · ")}</div>
                          ) : null;
                        })()}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <Link href={`/clients/${entry.clientId}`} dir="auto" className="block max-w-56 truncate text-sm text-foreground hover:text-primary hover:underline">
                          {entry.clientName}
                        </Link>
                        <Link href={`/projects/${entry.projectId}`} dir="auto" className="mt-0.5 block max-w-56 truncate text-xs text-muted-foreground hover:text-primary hover:underline">
                          {entry.projectName}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                          {entry.billingKind === "item"
                            ? t("entry.quantity", { quantity: entry.quantity ?? 0 })
                            : formatDuration(entry.duration)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                          {formatCurrency(entryAmount(entry), entry.currency || "ILS", locale)}
                        </span>
                        {entry.discountPercent ? (
                          <span className="ms-1.5 inline-flex rounded-full bg-success/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-success">
                            {t("entry.discountBadge", { percent: entry.discountPercent })}
                          </span>
                        ) : null}
                      </td>
                      <td className="w-px whitespace-nowrap px-4 py-2 text-start">
                        <div className="flex items-center gap-1">
                          <ContinueEntryButton entry={entry} />
                          {entry.writtenOffAt && (
                            <button
                              onClick={() => void handleRestoreWriteOff(entry)}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius)] text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
                              aria-label={t("entry.restoreWriteOff")}
                              title={t("entry.restoreWriteOff")}
                            >
                              <RotateCcw className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            onClick={() => handleEdit(entry)}
                            disabled={!!entry.chargeDocumentId}
                            className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius)] text-muted-foreground transition-colors hover:bg-surface hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
                            aria-label={t("entry.editAria")}
                            title={entry.chargeDocumentId ? t("entry.billedLocked", { number: entry.chargeDocNumber ?? 0 }) : t("entry.editTitle")}
                          >
                            {entry.chargeDocumentId ? <Lock className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Card View */}
            <div className="space-y-2 xl:hidden">
              {entries.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-[var(--radius-card)] border border-border bg-card p-3.5"
                >
                  {/* Top row: date + badges (right) · amount + edit (left) */}
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {formats.date(entry.date)}
                      </span>
                      {isEntryRunning(entry) && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success">
                          <span className="relative flex h-1.5 w-1.5">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-75"></span>
                            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-success"></span>
                          </span>
                          {t("entry.active")}
                        </span>
                      )}
                      {!entry.isBillable && (
                        <span className="inline-flex shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                          {t("entry.notBillable")}
                        </span>
                      )}
                      {entry.chargeDocumentId && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                          <Lock className="h-3 w-3" />
                          {t("entry.billedBadge", { number: entry.chargeDocNumber ?? 0 })}
                        </span>
                      )}
                      {entry.writtenOffAt && (
                        <span className="inline-flex shrink-0 rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-semibold text-warning">
                          {t("entry.writtenOffBadge")}
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {entry.discountPercent ? (
                        <span className="inline-flex shrink-0 rounded-full bg-success/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-success">
                          {t("entry.discountBadge", { percent: entry.discountPercent })}
                        </span>
                      ) : null}
                      <span className="font-mono text-base font-bold tabular-nums text-foreground">
                        {formatCurrency(entryAmount(entry), entry.currency || "ILS", locale)}
                      </span>
                      <ContinueEntryButton entry={entry} />
                      {entry.writtenOffAt && (
                        <button
                          onClick={() => void handleRestoreWriteOff(entry)}
                          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius)] text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
                          aria-label={t("entry.restoreWriteOff")}
                          title={t("entry.restoreWriteOff")}
                        >
                          <RotateCcw className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        onClick={() => handleEdit(entry)}
                        disabled={!!entry.chargeDocumentId}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius)] text-muted-foreground transition-colors hover:bg-surface hover:text-foreground active:bg-surface/80 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
                        aria-label={t("entry.editAria")}
                        title={entry.chargeDocumentId ? t("entry.billedLocked", { number: entry.chargeDocNumber ?? 0 }) : t("entry.editTitle")}
                      >
                        {entry.chargeDocumentId ? <Lock className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Project • client */}
                  <div className="mb-1 flex min-w-0 items-center gap-1.5 text-sm font-semibold text-foreground">
                    <Link href={`/projects/${entry.projectId}`} dir="auto" className="max-w-[60%] shrink-0 truncate hover:text-primary hover:underline">{entry.projectName}</Link>
                    <span className="shrink-0 text-muted-foreground">•</span>
                    <Link href={`/clients/${entry.clientId}`} dir="auto" className="truncate font-normal text-muted-foreground hover:text-primary hover:underline">{entry.clientName}</Link>
                  </div>

                  {/* Item name (item lines) shown prominently */}
                  {entry.billingKind === "item" && entry.rateLabel && (
                    <div className="text-sm font-semibold text-foreground">{entry.rateLabel}</div>
                  )}
                  {/* Description (clamped to keep cards short) */}
                  {entry.description && (
                    <div
                      className={`line-clamp-2 ${
                        entry.billingKind === "item" && entry.rateLabel
                          ? "text-xs text-muted-foreground"
                          : "text-sm text-foreground"
                      }`}
                    >
                      {entry.description}
                    </div>
                  )}
                  {entry.notes && (
                    <div className="line-clamp-1 text-xs text-muted-foreground">{entry.notes}</div>
                  )}

                  {/* Bottom: duration / quantity + rate / reference */}
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                      {entry.billingKind === "item"
                        ? t("entry.quantity", { quantity: entry.quantity ?? 0 })
                        : formatDuration(entry.duration)}
                    </span>
                    {entry.billingKind !== "item" && entry.rateLabel && (
                      <span className="truncate text-xs text-muted-foreground">{entry.rateLabel}</span>
                    )}
                    {entry.billingKind === "item" && entry.itemRef != null && (
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">{t("entry.reference", { ref: entry.itemRef })}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <EntriesPager
              shown={entries.length}
              total={total}
              hasMore={hasMore}
              loading={loadingMore}
              error={loadMoreError}
              onLoadMore={() => void loadMore()}
            />
          </>
        )}
        </div>
      </PageContainer>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!entryToDelete} onOpenChange={(open) => { if (!open) cancelDelete(); }}>
        <DialogContent showCloseButton={false} className="border-destructive/20">
          <DialogHeader>
            <DialogTitle>{t("deleteDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("deleteDialog.body", { description: entryToDelete?.description ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <button
              onClick={cancelDelete}
              disabled={deleting}
              className="rounded-[var(--radius-card)] border border-border px-4 py-2 text-foreground hover:bg-muted disabled:opacity-50"
            >
              {t("cancel")}
            </button>
            <button
              onClick={handleDeleteConfirm}
              disabled={deleting}
              className="rounded-[var(--radius-card)] bg-destructive px-4 py-2 text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50"
            >
              {deleting ? t("deleteDialog.deleting") : t("deleteDialog.confirm")}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
