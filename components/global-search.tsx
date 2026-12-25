"use client";

import { useState, useEffect, useId, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Search, Users, FolderKanban, Clock, X, Play, Plus, FileText } from "lucide-react";
import { useRouter } from "@/src/i18n/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useTimer } from "@/contexts/timer-context";
import { moveActiveIndex } from "./search-navigation";

interface SearchResult {
  id: string;
  type: "client" | "project" | "entry";
  name: string;
  clientName?: string; // For projects and entries
  projectName?: string; // For entries
  date?: string; // For entries
  duration?: number; // For entries
  url: string;
}

const RESULT_STYLE = {
  client: { icon: Users, surface: "bg-primary-light", text: "text-primary" },
  project: { icon: FolderKanban, surface: "bg-secondary-light", text: "text-secondary" },
  entry: { icon: Clock, surface: "bg-accent/10", text: "text-accent" },
} as const;

/** Second line of a result: client, project, date and duration when present. */
function ResultDetails({ result, intlLocale }: { result: SearchResult; intlLocale: string }) {
  if (result.type === "client") return null;
  const parts = [
    result.clientName,
    result.projectName,
    result.date && new Date(result.date).toLocaleDateString(intlLocale),
    result.duration &&
      `${Math.floor(result.duration / 60)}:${(result.duration % 60).toString().padStart(2, "0")}`,
  ].filter((part): part is string => Boolean(part));
  if (parts.length === 0) return null;
  return (
    <p className="truncate text-xs text-muted-foreground">
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 && " • "}
          <bdi>{part}</bdi>
        </span>
      ))}
    </p>
  );
}

export function GlobalSearch() {
  const t = useTranslations("Timer");
  const intlLocale = useLocale() === "en" ? "en-US" : "he-IL";
  const router = useRouter();
  const { setShowTimerModal } = useTimer();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  // Keyboard highlight over the quick actions followed by the results.
  const [activeIndex, setActiveIndex] = useState(0);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [shortcut, setShortcut] = useState("⌘K");
  useEffect(() => {
    if (!/mac|iphone|ipad/i.test(navigator.platform)) setShortcut("Ctrl K");
  }, []);

  // Handle keyboard shortcut (Cmd+K / Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && (event.key === "k" || event.code === "KeyK")) {
        event.preventDefault();
        setIsOpen((prev) => !prev);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Search API call. Results are cleared as soon as the text changes, and an
  // older request is aborted, so Enter can never open a match for old text.
  useEffect(() => {
    setResults([]);
    setFailed(false);
    setActiveIndex(0);
    const text = query.trim();
    if (text.length < 2) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const controller = new AbortController();
    const debounceTimer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(text)}`, { signal: controller.signal });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok || !data.success) throw new Error("search failed");
        setResults(data.results || []);
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Search error:", error);
        setFailed(true);
      }
      setLoading(false);
    }, 300);
    return () => {
      clearTimeout(debounceTimer);
      controller.abort();
    };
  }, [query]);

  const handleResultClick = (result: SearchResult) => {
    router.push(result.url);
    setIsOpen(false);
    setQuery("");
    setResults([]);
  };

  const handleClose = () => {
    setIsOpen(false);
    setQuery("");
    setResults([]);
  };

  const runAction = (action: "timer" | "manual" | "item" | "task" | "client" | "billing") => {
    handleClose();
    if (action === "timer") setShowTimerModal(true);
    else if (action === "manual") router.push("/entries?new=manual");
    else if (action === "item") router.push("/entries?new=item");
    else if (action === "task") router.push("/tasks?create=true");
    else if (action === "client") router.push("/clients?create=true");
    else router.push("/reports?tab=billable");
  };

  const actions = [
    { id: "timer" as const, label: t("search.actions.startTimer"), icon: Play },
    { id: "manual" as const, label: t("search.actions.logTime"), icon: Clock },
    { id: "item" as const, label: t("search.actions.addItem"), icon: Plus },
    { id: "task" as const, label: t("search.actions.newTask"), icon: FolderKanban },
    { id: "client" as const, label: t("search.actions.newClient"), icon: Users },
    { id: "billing" as const, label: t("search.actions.openBilling"), icon: FileText },
  ].filter((action) => query.trim().length < 2 || action.label.toLocaleLowerCase(intlLocale).includes(query.trim().toLocaleLowerCase(intlLocale)));

  const groups = [
    { type: "client" as const, label: t("search.groupClients") },
    { type: "project" as const, label: t("search.groupProjects") },
    { type: "entry" as const, label: t("search.groupEntries") },
  ]
    .map((group) => ({ ...group, items: results.filter((r) => r.type === group.type) }))
    .filter((group) => group.items.length > 0);
  // Same order as on screen, so the arrow keys follow what the user sees.
  const orderedResults = groups.flatMap((group) => group.items);
  const optionCount = actions.length + orderedResults.length;

  const optionProps = (index: number) => ({
    id: `${listId}-${index}`,
    type: "button" as const,
    role: "option",
    "aria-selected": index === activeIndex,
  });

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = moveActiveIndex(activeIndex, event.key === "ArrowDown" ? 1 : -1, optionCount);
      setActiveIndex(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (activeIndex < actions.length) {
        const action = actions[activeIndex];
        if (action) runAction(action.id);
      } else {
        const result = orderedResults[activeIndex - actions.length];
        if (result) handleResultClick(result);
      }
    }
  };

  return (
    <DialogPrimitive.Root open={isOpen} onOpenChange={(open) => { if (!open) handleClose(); else setIsOpen(true); }}>
      {/* Search Trigger Button */}
      <DialogPrimitive.Trigger asChild>
        <button
          className="flex min-h-11 w-full touch-manipulation items-center gap-2 rounded-[var(--radius)] px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Search className="h-4 w-4" />
          <span>{t("search.trigger")}</span>
          <kbd className="ms-auto hidden sm:inline-block px-2 py-0.5 text-xs font-semibold text-muted-foreground bg-muted border border-border rounded">
            {shortcut}
          </kbd>
        </button>
      </DialogPrimitive.Trigger>

      {/* Search Overlay */}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] sm:px-4 sm:pt-32"
          // The content fills the screen, so a tap around the box lands on it and not on the overlay.
          onClick={(event) => {
            if (event.target === event.currentTarget) handleClose();
          }}
          // The content mounts after `isOpen` flips, so an effect on it finds no
          // input yet; focus here, once Radix has it on the page.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus();
          }}
        >
          {/* Radix requires a Title/Description for screen readers; hidden visually. */}
          <DialogPrimitive.Title className="sr-only">{t("search.dialogTitle")}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            {t("search.dialogDescription")}
          </DialogPrimitive.Description>
          {/* Search Modal */}
          <div
            className="relative w-full max-w-2xl bg-card rounded-[var(--radius-card)] overflow-hidden motion-safe:animate-scale-in border border-border/50"
          >
            {/* Search Input */}
            <div className="flex items-center gap-3 px-4 py-4 border-b border-border/50">
              <Search className="h-5 w-5 text-muted-foreground flex-shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleInputKeyDown}
                role="combobox"
                aria-expanded={optionCount > 0}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={optionCount > 0 ? `${listId}-${activeIndex}` : undefined}
                placeholder={t("search.placeholder")}
                className="min-h-11 flex-1 bg-transparent text-lg text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
                aria-label={t("search.inputAriaLabel")}
              />
              {query && (
                <button
                  onClick={() => setQuery("")}
                  className="inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-[var(--radius)] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={t("search.clear")}
                >
                  <X className="h-5 w-5" />
                </button>
              )}
              <kbd className="hidden sm:inline-block px-2 py-1 text-xs font-semibold text-muted-foreground bg-muted border border-border rounded">
                ESC
              </kbd>
            </div>

            {/* Search Results */}
            <div id={listId} role="listbox" aria-label={t("search.dialogTitle")} className="max-h-[60vh] overflow-y-auto">
              {actions.length > 0 && (
                <div role="group" aria-label={t("search.actions.title")} className="border-b border-border/60 px-4 py-3">
                  <p aria-hidden="true" className="mb-2 text-xs font-semibold text-muted-foreground">{t("search.actions.title")}</p>
                  <div className="grid gap-1 sm:grid-cols-2">
                    {actions.map((action, index) => {
                      const Icon = action.icon;
                      return (
                        <button key={action.id} {...optionProps(index)} onClick={() => runAction(action.id)} className={`flex ${index === activeIndex ? "bg-surface ring-1 ring-inset ring-primary/40" : ""} min-h-11 items-center gap-3 rounded-[var(--radius)] px-3 py-2 text-start text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}>
                          <Icon className="h-4 w-4 text-primary" aria-hidden="true" />
                          {action.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {query.trim().length < 2 ? (
                <p className="px-4 py-4 text-center text-sm text-muted-foreground">{t("search.startTypingHint")}</p>
              ) : loading ? (
                <div className="px-4 py-8 text-center text-muted-foreground">
                  <div className="inline-block animate-spin rounded-full h-8 w-8 border-3 border-border border-t-primary" />
                  <p className="mt-3">{t("search.searching")}</p>
                </div>
              ) : failed ? (
                <div role="alert" className="px-4 py-8 text-center">
                  <p className="text-lg font-medium text-destructive">{t("search.error")}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{t("search.errorHint")}</p>
                </div>
              ) : results.length === 0 ? (
                <div className="px-4 py-8 text-center text-muted-foreground">
                  <p className="text-lg font-medium">{t("search.noResults")}</p>
                  <p className="text-sm mt-1">{t("search.noResultsHint")}</p>
                </div>
              ) : (
                <div className="py-2">
                  {groups.map((group) => (
                    <div key={group.type} role="group" aria-label={group.label} className="px-4 py-2">
                      <p aria-hidden="true" className="mb-2 text-xs font-semibold text-muted-foreground">
                        {group.label}
                      </p>
                      {group.items.map((result) => {
                        const index = actions.length + orderedResults.indexOf(result);
                        const Icon = RESULT_STYLE[result.type].icon;
                        return (
                          <button
                            key={result.id}
                            {...optionProps(index)}
                            onClick={() => handleResultClick(result)}
                            className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-start transition-colors hover:bg-surface ${index === activeIndex ? "bg-surface ring-1 ring-inset ring-primary/40" : ""}`}
                          >
                            <div className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg ${RESULT_STYLE[result.type].surface}`}>
                              <Icon className={`h-5 w-5 ${RESULT_STYLE[result.type].text}`} aria-hidden="true" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-foreground"><bdi>{result.name}</bdi></p>
                              <ResultDetails result={result} intlLocale={intlLocale} />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="hidden border-t border-border bg-surface/50 px-4 py-3 sm:block">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 bg-card border border-border rounded">
                      ↑↓
                    </kbd>
                    {t("search.hintNavigate")}
                  </span>
                  <span className="flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 bg-card border border-border rounded">
                      ↵
                    </kbd>
                    {t("search.hintSelect")}
                  </span>
                  <span className="flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 bg-card border border-border rounded">
                      ESC
                    </kbd>
                    {t("search.hintClose")}
                  </span>
                </div>
                {results.length > 0 && (
                  <span>{t("search.resultCount", { count: results.length })}</span>
                )}
              </div>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
