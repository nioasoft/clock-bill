"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRouter } from "@/src/i18n/navigation";
import { useNotifications } from "@/hooks/use-notifications";
import { useKeyboardShortcut } from "@/hooks/use-keyboard-shortcut";
import { useProjects } from "@/hooks/use-clients";
import { useClientRates, type RatesStatus } from "@/hooks/use-client-rates";
import { isPublicPath, isSignInPath } from "@/hooks/public-routes";
import { useQueryClient } from "@tanstack/react-query";
import React from "react";
import { showSuccessToast, showErrorToast } from "@/lib/toast";
import { ToastAction, type ToastActionElement } from "@/components/ui/toast";
import { haptic } from "@/lib/haptics";
import type { ClientRate } from "@/lib/schemas/rates";
import { messageForError } from "@/lib/api-error";
import { keepOrDefaultRateId, writeRecentWorkContext } from "@/lib/recent-work-context";

interface RunningTimer {
  id: string;
  projectId: string;
  taskId: string | null;
  description: string | null;
  notes: string | null;
  startTime: string;
  pausedAt: string | null;
  elapsedMinutes: number;
  elapsedSeconds: number;
}

interface Project {
  id: string;
  name: string;
  clientId: string;
  clientName: string;
}

// Stable empty default for the projects query so an unloaded list keeps a
// constant identity (see usage — effects depend on `projects`).
const EMPTY_PROJECTS: Project[] = [];

interface TaskOption {
  id: string;
  name: string;
}

/** Body of POST /api/timer/start. */
export interface StartTimerInput {
  projectId: string;
  taskId: string | null;
  description: string | null;
  rate: number | null;
  rateLabel: string | null;
}

interface StopTimerOptions {
  /** The caller sets the task status itself, so don't offer "mark done". */
  managed?: boolean;
  /** Called when the user closes the stop dialog without stopping. */
  onCancel?: () => void;
}

interface TimerContextValue {
  /** All currently running timers (multiple allowed), newest first. */
  runningTimers: RunningTimer[];
  /** The running timer's entry id for a given task, or null. */
  runningTimerForTask: (taskId: string) => string | null;
  /** Live "M:SS" elapsed label per timer id. */
  elapsedTimes: Record<string, string>;
  timerLoading: boolean;
  projects: Project[];
  startingTimer: boolean;
  stoppingTimer: boolean;
  /** Id of the timer currently being paused/resumed (so only its card spins). */
  pausingTimerId: string | null;
  resumingTimerId: string | null;
  showTimerModal: boolean;
  showStopTimerModal: boolean;
  /** Which timer the stop modal is acting on. */
  stopTimerTargetId: string | null;
  selectedProject: string;
  selectedTask: string;
  timerTasks: TaskOption[];
  /** Hourly rates of the selected project's client (for the "תעריף" dropdown). */
  timerRates: ClientRate[];
  timerRatesStatus: RatesStatus;
  retryTimerRates: () => void;
  selectedRateId: string;
  setSelectedRateId: (id: string) => void;
  timerDescription: string;
  stopTimerDescription: string;
  stopTimerNotes: string;
  stopTimerHours: string;
  stopTimerMinutes: string;
  setShowTimerModal: (show: boolean) => void;
  setShowStopTimerModal: (show: boolean) => void;
  setSelectedProject: (id: string) => void;
  setSelectedTask: (id: string) => void;
  setTimerDescription: (desc: string) => void;
  setStopTimerDescription: (desc: string) => void;
  setStopTimerNotes: (notes: string) => void;
  setStopTimerHours: (hours: string) => void;
  setStopTimerMinutes: (minutes: string) => void;
  handleStartTimer: () => Promise<void>;
  /** Start a timer with explicit values. Resolves true when it started. */
  startTimerWith: (input: StartTimerInput) => Promise<boolean>;
  handleStopTimer: (entryId: string, opts?: StopTimerOptions) => void;
  stopTimerCanComplete: boolean;
  stopTimerMarkDone: boolean;
  setStopTimerMarkDone: (value: boolean) => void;
  confirmStopTimer: () => Promise<void>;
  cancelStopTimer: () => void;
  handlePauseTimer: (entryId: string) => Promise<void>;
  handleResumeTimer: (entryId: string) => Promise<void>;
  /** Save notes on a still-running timer (latest overwrites previous). */
  handleUpdateTimerNotes: (entryId: string, notes: string) => Promise<boolean>;
  refreshTimer: () => Promise<void>;
  /** Subscribe to "a timer was stopped" events; the callback receives the id of
   *  the stopped entry. Returns an unsubscribe fn. */
  onTimerStopped: (cb: (entryId?: string) => void) => () => void;
  /** Subscribe to "a timer was started" events; returns an unsubscribe fn. */
  onTimerStarted: (cb: () => void) => () => void;
}

const noop = () => {};
const asyncNoop = async () => {};

const defaultTimerValue: TimerContextValue = {
  runningTimers: [],
  runningTimerForTask: () => null,
  elapsedTimes: {},
  timerLoading: true,
  projects: [],
  startingTimer: false,
  stoppingTimer: false,
  pausingTimerId: null,
  resumingTimerId: null,
  showTimerModal: false,
  showStopTimerModal: false,
  stopTimerTargetId: null,
  selectedProject: "",
  selectedTask: "",
  timerTasks: [],
  timerRates: [],
  timerRatesStatus: "idle",
  retryTimerRates: noop,
  selectedRateId: "",
  setSelectedRateId: noop,
  timerDescription: "",
  stopTimerDescription: "",
  stopTimerNotes: "",
  stopTimerHours: "",
  stopTimerMinutes: "",
  setShowTimerModal: noop,
  setShowStopTimerModal: noop,
  setSelectedProject: noop,
  setSelectedTask: noop,
  setTimerDescription: noop,
  setStopTimerDescription: noop,
  setStopTimerNotes: noop,
  setStopTimerHours: noop,
  setStopTimerMinutes: noop,
  handleStartTimer: asyncNoop,
  startTimerWith: async () => false,
  handleStopTimer: noop,
  stopTimerCanComplete: false,
  stopTimerMarkDone: true,
  setStopTimerMarkDone: noop,
  confirmStopTimer: asyncNoop,
  cancelStopTimer: noop,
  handlePauseTimer: asyncNoop,
  handleResumeTimer: asyncNoop,
  handleUpdateTimerNotes: async () => false,
  refreshTimer: asyncNoop,
  onTimerStopped: () => () => {},
  onTimerStarted: () => () => {},
};

const TimerContext = createContext<TimerContextValue>(defaultTimerValue);

export function useTimer(): TimerContextValue {
  return useContext(TimerContext);
}

interface TimerProviderProps {
  children: ReactNode;
}

/** Live elapsed for a single timer, accounting for ticking since the last API sync. */
function liveElapsed(
  timer: RunningTimer,
  lastApiUpdate: number
): { minutes: number; seconds: number } {
  if (timer.pausedAt) {
    return { minutes: timer.elapsedMinutes, seconds: timer.elapsedSeconds };
  }
  const base = timer.elapsedMinutes * 60 + timer.elapsedSeconds;
  const since = Math.max(0, Math.floor((Date.now() - lastApiUpdate) / 1000));
  const total = base + since;
  return { minutes: Math.floor(total / 60), seconds: total % 60 };
}

function formatElapsed(minutes: number, seconds: number): string {
  const ss = seconds.toString().padStart(2, "0");
  if (minutes < 60) return `${minutes}:${ss}`;
  // Past an hour, show H:MM:SS so long timers read as hours, not 372 minutes.
  const hours = Math.floor(minutes / 60);
  const mm = (minutes % 60).toString().padStart(2, "0");
  return `${hours}:${mm}:${ss}`;
}

export function TimerProvider({ children }: TimerProviderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const isPublicRoute = isPublicPath(pathname);
  const t = useTranslations("Timer.toasts");
  // Root translator so messageForError can resolve errors.* keys locale-aware.
  const tRoot = useTranslations();

  // Auth is derived from API responses (a 401 from /api/timer/running) rather
  // than a separate up-front /api/auth/session fetch — that round-trip used to
  // gate (and delay) the timer load. The timer fetch is now the first call.
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  const [runningTimers, setRunningTimers] = useState<RunningTimer[]>([]);
  const [timerLoading, setTimerLoading] = useState(true);
  // Shared projects list (cache-deduped with the entries page / task dialog).
  // Default to a STABLE empty array (module constant) — a fresh `[]` per render
  // would change identity and spin the rates effect (deps include `projects`).
  const { data: projectsData, refetch: refetchProjects } = useProjects<Project>();
  const projects = projectsData ?? EMPTY_PROJECTS;
  const [showTimerModal, setShowTimerModal] = useState(false);
  const [selectedProject, setSelectedProject] = useState("");
  const [selectedTask, setSelectedTask] = useState("");
  const [timerTasks, setTimerTasks] = useState<TaskOption[]>([]);
  const [selectedRateId, setSelectedRateId] = useState("");
  const [timerDescription, setTimerDescription] = useState("");
  const [startingTimer, setStartingTimer] = useState(false);
  const [stoppingTimer, setStoppingTimer] = useState(false);
  const [pausingTimerId, setPausingTimerId] = useState<string | null>(null);
  const [resumingTimerId, setResumingTimerId] = useState<string | null>(null);
  const [elapsedTimes, setElapsedTimes] = useState<Record<string, string>>({});
  const [lastApiUpdate, setLastApiUpdate] = useState<number>(() => Date.now());
  const [showStopTimerModal, setShowStopTimerModal] = useState(false);
  const [stopTimerTargetId, setStopTimerTargetId] = useState<string | null>(null);
  const [stopTimerDescription, setStopTimerDescription] = useState("");
  const [stopTimerNotes, setStopTimerNotes] = useState("");
  const [stopTimerHours, setStopTimerHours] = useState("");
  const [stopTimerMinutes, setStopTimerMinutes] = useState("");
  const [stopTimerCanComplete, setStopTimerCanComplete] = useState(false);
  const [stopTimerMarkDone, setStopTimerMarkDone] = useState(true);

  // Callback listeners for when a timer stops (e.g. dashboard refreshes stats)
  const onTimerStoppedRef = useRef<Array<(entryId?: string) => void>>([]);
  const onTimerStartedRef = useRef<Array<() => void>>([]);
  const onStopCancelRef = useRef<(() => void) | null>(null);

  // The session and lists are cached across navigation. Reaching a sign-in page
  // ends that user's visit, so nothing cached may greet the next one.
  const queryClient = useQueryClient();
  const isSignInRoute = isSignInPath(pathname);
  useEffect(() => {
    if (isSignInRoute) queryClient.clear();
  }, [isSignInRoute, queryClient]);

  const { checkLongTimer, resetLongTimerNotification } = useNotifications();

  // Fetch all running timers. Self-guards auth: a 401 means "not logged in",
  // handled gracefully. On success we mark the session authenticated so other
  // auth-gated UI (e.g. the keyboard shortcut) enables without a separate fetch.
  const fetchRunningTimer = useCallback(async () => {
    try {
      const response = await fetch("/api/timer/running");
      if (response.status === 401) {
        setIsAuthenticated(false);
        setRunningTimers([]);
        return;
      }
      const data = await response.json();
      setIsAuthenticated(true);
      // A failed sync keeps the timers already on screen.
      if (data.success && Array.isArray(data.timers)) {
        setRunningTimers(data.timers);
        setLastApiUpdate(Date.now());
      }
    } catch (error) {
      console.error("Error fetching running timers:", error);
    } finally {
      setTimerLoading(false);
    }
  }, []);

  // Initial fetch + SPARING re-sync. The timer ticks locally (1s, no network);
  // the server is the source of truth only for recovery-on-load and cross-device
  // drift. So we fetch on load, re-sync whenever the tab becomes visible/focused
  // (covers "user came back" + switching devices), and otherwise only on a slow
  // safety interval WHILE the tab is visible. A backgrounded tab makes zero
  // calls — this keeps API volume flat as the user base grows (was: every 30s,
  // every tab, even hidden → ~960 calls/user/day; now a small fraction of that).
  useEffect(() => {
    if (isPublicRoute) {
      setTimerLoading(false);
      return;
    }

    // Generous: focus/visibility re-sync already covers responsiveness, so the
    // interval is just a drift safety-net for a tab left open and visible.
    const SYNC_INTERVAL_MS = 5 * 60 * 1000;
    let interval: ReturnType<typeof setInterval> | null = null;

    const startInterval = () => {
      if (interval === null) interval = setInterval(fetchRunningTimer, SYNC_INTERVAL_MS);
    };
    const stopInterval = () => {
      if (interval !== null) {
        clearInterval(interval);
        interval = null;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        fetchRunningTimer(); // re-sync the moment the tab is shown again
        startInterval();
      } else {
        stopInterval(); // hidden → stop polling entirely
      }
    };

    fetchRunningTimer();
    if (document.visibilityState === "visible") startInterval();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", fetchRunningTimer);

    return () => {
      stopInterval();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", fetchRunningTimer);
    };
  }, [isPublicRoute, fetchRunningTimer]);

  // Refetch projects when the start modal opens, to catch projects created
  // since the shared list was last loaded. (Initial load is handled by the
  // useProjects query above.)
  useEffect(() => {
    if (isPublicRoute || !showTimerModal) return;
    void refetchProjects();
  }, [isPublicRoute, showTimerModal, refetchProjects]);

  // Fetch tasks when project changes (for timer start modal)
  useEffect(() => {
    if (!selectedProject) {
      setTimerTasks([]);
      setSelectedTask("");
      return;
    }
    const fetchTasks = async () => {
      try {
        // Tasks are now global (Kanban board), filtered by project. The old
        // per-project /api/projects/[id]/tasks endpoint was removed.
        const response = await fetch(`/api/tasks?projectId=${selectedProject}`);
        const data = await response.json();
        if (data.success) {
          // Only show todo/in_progress tasks; task `title` replaces the old `name`.
          setTimerTasks(
            (data.tasks || [])
              .filter((t: { status: string }) => t.status !== "done")
              .map((t: { id: string; title: string }) => ({ id: t.id, name: t.title }))
          );
        }
      } catch (error) {
        console.error("Error fetching tasks for timer:", error);
      }
    };
    fetchTasks();
  }, [selectedProject]);

  // Hourly rates of the selected project's client (for the "תעריף" dropdown).
  // Items are excluded: timers are hourly. A rate already chosen (the remembered
  // one, or the user's pick) stays as long as the client still has it.
  const selectedClientId = projects.find((p) => p.id === selectedProject)?.clientId;
  const {
    rates: clientRates,
    status: timerRatesStatus,
    retry: retryTimerRates,
  } = useClientRates(selectedClientId, selectedProject);
  const timerRates = useMemo(() => clientRates.filter((r) => r.kind === "hourly"), [clientRates]);
  useEffect(() => {
    if (timerRatesStatus !== "ready") return;
    setSelectedRateId((current) => keepOrDefaultRateId(timerRates, current));
  }, [timerRates, timerRatesStatus]);

  // Long timer notification — based on the longest-running (non-paused) timer.
  useEffect(() => {
    const active = runningTimers.filter((t) => !t.pausedAt);
    if (active.length === 0) {
      resetLongTimerNotification();
      return;
    }
    const maxMinutes = Math.max(...active.map((t) => t.elapsedMinutes));
    checkLongTimer(maxMinutes);
  }, [runningTimers, checkLongTimer, resetLongTimerNotification]);

  // Client-side elapsed ticking — one label per running timer.
  useEffect(() => {
    if (runningTimers.length === 0) {
      setElapsedTimes({});
      return;
    }

    const update = () => {
      const next: Record<string, string> = {};
      for (const timer of runningTimers) {
        const { minutes, seconds } = liveElapsed(timer, lastApiUpdate);
        next[timer.id] = formatElapsed(minutes, seconds);
      }
      setElapsedTimes(next);
    };

    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [runningTimers, lastApiUpdate]);

  // Browser tab title — driven by the newest running timer; prefix a count when
  // more than one runs in parallel.
  useEffect(() => {
    if (runningTimers.length === 0) return;

    const primary = runningTimers[0];
    const originalTitle = document.title;
    const pausedLabel = t("pausedTitle");
    const countPrefix = runningTimers.length > 1 ? `(${runningTimers.length}) ` : "";

    const updateTitle = () => {
      const { minutes, seconds } = liveElapsed(primary, lastApiUpdate);
      document.title = `${countPrefix}${formatElapsed(minutes, seconds)} - ${
        primary.pausedAt ? `${pausedLabel} - ` : ""
      }ClockBill`;
    };

    updateTitle();
    const interval = setInterval(updateTitle, 1000);
    return () => {
      clearInterval(interval);
      document.title = originalTitle;
    };
  }, [runningTimers, lastApiUpdate, t]);

  // POST a new timer; shared by the start modal and "continue" on a past entry.
  const startTimerWith = useCallback(async (input: StartTimerInput): Promise<boolean> => {
    setStartingTimer(true);
    try {
      const response = await fetch("/api/timer/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await response.json();
      if (!data.success) {
        showErrorToast(data.error_code ? messageForError(data, tRoot) : t("startError"));
        return false;
      }
      haptic("success");
      showSuccessToast(t("started"));
      await fetchRunningTimer();
      onTimerStartedRef.current.forEach((cb) => cb());
      return true;
    } catch (error) {
      console.error("Error starting timer:", error);
      showErrorToast(t("startError"));
      return false;
    } finally {
      setStartingTimer(false);
    }
  }, [fetchRunningTimer, t, tRoot]);

  const handleStartTimer = useCallback(async () => {
    if (!selectedProject) {
      showErrorToast(t("projectRequired"));
      return;
    }
    // Never start on a rate we haven't resolved yet (the button is disabled too).
    if (timerRatesStatus !== "ready") return;

    const rate = timerRates.find((r) => r.id === selectedRateId);
    const started = await startTimerWith({
      projectId: selectedProject,
      taskId: selectedTask || null,
      // A selected task IS the "what am I working on" — default the
      // description to its title (matches the Kanban move-to-in_progress path).
      description:
        timerDescription ||
        (selectedTask ? timerTasks.find((task) => task.id === selectedTask)?.name ?? null : null),
      rate: rate?.rate ?? null,
      rateLabel: rate?.name ?? null,
    });
    if (!started) return;

    writeRecentWorkContext({
      projectId: selectedProject,
      clientId: selectedClientId ?? "",
      rateId: selectedRateId || undefined,
      billingKind: "hourly",
    });
    setShowTimerModal(false);
    setSelectedProject("");
    setSelectedTask("");
    setSelectedRateId("");
    setTimerDescription("");
  }, [selectedProject, selectedClientId, selectedTask, timerDescription, timerTasks, timerRates, timerRatesStatus, selectedRateId, startTimerWith, t]);

  const handleStopTimer = useCallback(
    (entryId: string, opts?: StopTimerOptions) => {
      const timer = runningTimers.find((t) => t.id === entryId);
      if (!timer) return;

      // Pre-fill from the LIVE elapsed (same source the modal's readout shows),
      // not the frozen `timer.elapsedMinutes` snapshot from the last server sync.
      // The snapshot only refreshes on mount/focus/visibility/5-min interval, so
      // a timer started and stopped within one focused session would otherwise
      // pre-fill its stale start value (often 0) and save a zero-duration entry.
      const { minutes: liveMinutes, seconds: liveSeconds } = liveElapsed(timer, lastApiUpdate);
      // Round to the nearest minute so 47:45 pre-fills 48 (user can still edit).
      const totalMinutes = liveMinutes + (liveSeconds >= 30 ? 1 : 0);
      const hours = Math.floor(totalMinutes / 60);
      const minutes = totalMinutes % 60;

      onStopCancelRef.current = opts?.onCancel ?? null;
      setStopTimerTargetId(entryId);
      setStopTimerDescription(timer.description || "");
      // Carry over notes written while the timer was running, so the stop modal
      // shows them for editing/appending instead of an empty box that would
      // overwrite them on save.
      setStopTimerNotes(timer.notes || "");
      setStopTimerHours(hours.toString());
      setStopTimerMinutes(minutes.toString());
      // Offer "mark task done" only for task-attached timers stopped directly
      // (not via a Kanban move, which already sets the destination status).
      setStopTimerCanComplete(Boolean(timer.taskId) && !opts?.managed);
      setStopTimerMarkDone(true);
      setShowStopTimerModal(true);
    },
    [runningTimers, lastApiUpdate]
  );

  const confirmStopTimer = useCallback(async () => {
    if (!stopTimerTargetId) return;
    const entryId = stopTimerTargetId;

    setStoppingTimer(true);
    try {
      const hours = parseInt(stopTimerHours) || 0;
      const minutes = parseInt(stopTimerMinutes) || 0;
      const totalDuration = hours * 60 + minutes;

      const response = await fetch("/api/timer/stop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entryId,
          description: stopTimerDescription || null,
          // Send the field's exact value (the modal now reflects existing notes),
          // so editing is authoritative: keep, append, or clear all behave as shown.
          notes: stopTimerNotes,
          duration: totalDuration,
          markTaskDone: stopTimerCanComplete && stopTimerMarkDone,
        }),
      });

      const data = await response.json();

      if (data.success) {
        onStopCancelRef.current = null;
        setRunningTimers((prev) => prev.filter((t) => t.id !== entryId));
        setElapsedTimes((prev) => {
          const next = { ...prev };
          delete next[entryId];
          return next;
        });
        setShowStopTimerModal(false);
        setStopTimerTargetId(null);
        haptic("success");
        showSuccessToast(
          t("stopped"),
          React.createElement(
            ToastAction,
            {
              altText: t("viewEntries"),
              onClick: () => router.push("/entries"),
            },
            t("viewEntries")
          ) as unknown as ToastActionElement
        );
        // Notify listeners (e.g. dashboard stats refresh). Pass the stopped
        // entry id so listeners can tell whether it's the one they care about.
        onTimerStoppedRef.current.forEach((cb) => cb(entryId));
      } else {
        showErrorToast(data.error_code ? messageForError(data, tRoot) : t("stopError"));
      }
    } catch (error) {
      console.error("Error stopping timer:", error);
      showErrorToast(t("stopError"));
    } finally {
      setStoppingTimer(false);
    }
  }, [router, stopTimerTargetId, stopTimerDescription, stopTimerNotes, stopTimerHours, stopTimerMinutes, stopTimerCanComplete, stopTimerMarkDone, t, tRoot]);

  const cancelStopTimer = useCallback(() => {
    onStopCancelRef.current?.();
    onStopCancelRef.current = null;
    setShowStopTimerModal(false);
    setStopTimerTargetId(null);
    setStopTimerDescription("");
    setStopTimerNotes("");
    setStopTimerHours("");
    setStopTimerMinutes("");
  }, []);

  const handlePauseTimer = useCallback(
    async (entryId: string) => {
      setPausingTimerId(entryId);
      try {
        const response = await fetch("/api/timer/pause", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entryId }),
        });
        const data = await response.json();

        if (data.success) {
          haptic("light");
          showSuccessToast(t("paused"));
          await fetchRunningTimer();
        } else {
          showErrorToast(data.error_code ? messageForError(data, tRoot) : t("pauseError"));
        }
      } catch (error) {
        console.error("Error pausing timer:", error);
        showErrorToast(t("pauseError"));
      } finally {
        setPausingTimerId(null);
      }
    },
    [fetchRunningTimer, t, tRoot]
  );

  const handleResumeTimer = useCallback(
    async (entryId: string) => {
      setResumingTimerId(entryId);
      try {
        const response = await fetch("/api/timer/resume", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entryId }),
        });
        const data = await response.json();

        if (data.success) {
          haptic("light");
          showSuccessToast(t("resumed"));
          await fetchRunningTimer();
        } else {
          showErrorToast(data.error_code ? messageForError(data, tRoot) : t("resumeError"));
        }
      } catch (error) {
        console.error("Error resuming timer:", error);
        showErrorToast(t("resumeError"));
      } finally {
        setResumingTimerId(null);
      }
    },
    [fetchRunningTimer, t, tRoot]
  );

  // Save notes on a running timer mid-work. Optimistically updates the local
  // timer so the edited text sticks between 30s polls; latest write wins.
  const handleUpdateTimerNotes = useCallback(
    async (entryId: string, notes: string): Promise<boolean> => {
      try {
        const response = await fetch("/api/timer/notes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entryId, notes: notes || null }),
        });
        const data = await response.json();
        if (data.success) {
          setRunningTimers((prev) =>
            prev.map((t) => (t.id === entryId ? { ...t, notes: notes || null } : t))
          );
          showSuccessToast(t("notesSaved"));
          return true;
        }
        showErrorToast(data.error_code ? messageForError(data, tRoot) : t("notesError"));
        return false;
      } catch (error) {
        console.error("Error updating timer notes:", error);
        showErrorToast(t("notesError"));
        return false;
      }
    },
    [t, tRoot]
  );

  // Keyboard shortcut: 't' always opens the start modal. With multiple timers,
  // pausing/resuming a specific one is done from that timer's card.
  const handleTimerShortcut = useCallback(() => {
    setShowTimerModal(true);
  }, []);

  useKeyboardShortcut({
    key: "t",
    callback: handleTimerShortcut,
    disabled: !isAuthenticated,
  });

  const refreshTimer = useCallback(async () => {
    await fetchRunningTimer();
  }, [fetchRunningTimer]);

  const runningTimerForTask = useCallback(
    (taskId: string): string | null =>
      runningTimers.find((t) => t.taskId === taskId)?.id ?? null,
    [runningTimers]
  );

  // Let other screens (e.g. the entries list) react when a timer is stopped,
  // so the freshly-saved record shows up without a manual page refresh.
  const onTimerStopped = useCallback((cb: (entryId?: string) => void) => {
    onTimerStoppedRef.current.push(cb);
    return () => {
      onTimerStoppedRef.current = onTimerStoppedRef.current.filter((c) => c !== cb);
    };
  }, []);

  const onTimerStarted = useCallback((cb: () => void) => {
    onTimerStartedRef.current.push(cb);
    return () => {
      onTimerStartedRef.current = onTimerStartedRef.current.filter((c) => c !== cb);
    };
  }, []);

  const value: TimerContextValue = {
    runningTimers,
    runningTimerForTask,
    elapsedTimes,
    timerLoading,
    projects,
    startingTimer,
    stoppingTimer,
    pausingTimerId,
    resumingTimerId,
    showTimerModal,
    showStopTimerModal,
    stopTimerTargetId,
    selectedProject,
    selectedTask,
    timerTasks,
    timerRates,
    timerRatesStatus,
    retryTimerRates,
    selectedRateId,
    setSelectedRateId,
    timerDescription,
    stopTimerDescription,
    stopTimerNotes,
    stopTimerHours,
    stopTimerMinutes,
    setShowTimerModal,
    setShowStopTimerModal,
    setSelectedProject,
    setSelectedTask,
    setTimerDescription,
    setStopTimerDescription,
    setStopTimerNotes,
    setStopTimerHours,
    setStopTimerMinutes,
    handleStartTimer,
    startTimerWith,
    handleStopTimer,
    stopTimerCanComplete,
    stopTimerMarkDone,
    setStopTimerMarkDone,
    confirmStopTimer,
    cancelStopTimer,
    handlePauseTimer,
    handleResumeTimer,
    handleUpdateTimerNotes,
    refreshTimer,
    onTimerStopped,
    onTimerStarted,
  };

  return (
    <TimerContext.Provider value={value}>{children}</TimerContext.Provider>
  );
}
