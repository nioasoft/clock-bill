"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { mergeEntryPages } from "./entry-form-helpers";

export interface EntryFilters {
  clientId: string;
  projectId: string;
  startDate: string;
  endDate: string;
  billingStatus: string;
}

/** Totals of the whole filter (not just the loaded rows), amounts per currency. */
export interface EntriesTotals {
  minutes: number;
  amounts: Record<string, number>;
}

interface EntriesPayload<T> {
  entries: T[];
  total: number;
  hasMore: boolean;
  totals: EntriesTotals | null;
}

const PAGE_SIZE = 500;
const MAX_LIMIT = 1000; // the API's own cap

async function requestEntries<T>(filters: EntryFilters, limit: number, offset: number): Promise<EntriesPayload<T>> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  const response = await fetch(`/api/entries?${params.toString()}`);
  const data = await response.json();
  if (!data.success) throw new Error("entries request failed");
  const entries: T[] = data.entries ?? [];
  return {
    entries,
    total: data.pagination?.total ?? entries.length,
    hasMore: Boolean(data.pagination?.hasMore),
    totals: data.totals ?? null,
  };
}

/**
 * The entries of the current filter, page by page. Only the newest request may
 * write, so a slow response for earlier filters can't replace the current list.
 */
export function useEntriesList<T extends { id: string }>(filters: EntryFilters) {
  const [page, setPage] = useState<EntriesPayload<T>>({ entries: [], total: 0, hasMore: false, totals: null });
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const requestRef = useRef(0);
  const loadedRef = useRef(0);

  const show = useCallback((next: EntriesPayload<T>) => {
    loadedRef.current = next.entries.length;
    setPage(next);
    setStatus("ready");
  }, []);

  /** Reload from the top. `silent` keeps the rows on screen. False when it failed. */
  const reload = useCallback(
    async (opts?: { silent?: boolean }): Promise<boolean> => {
      const request = ++requestRef.current;
      setLoadingMore(false);
      setLoadMoreError(false);
      if (!opts?.silent) setStatus("loading");
      const limit = opts?.silent ? Math.min(MAX_LIMIT, Math.max(PAGE_SIZE, loadedRef.current)) : PAGE_SIZE;
      try {
        const next = await requestEntries<T>(filters, limit, 0);
        if (request === requestRef.current) show(next);
        return true;
      } catch (error) {
        if (request !== requestRef.current) return true; // superseded
        console.error("Error fetching entries:", error);
        // A silent failure keeps the rows, unless the list never finished loading.
        setStatus((current) => (opts?.silent && current === "ready" ? current : "error"));
        return false;
      }
    },
    [filters, show]
  );

  const loadMore = useCallback(async () => {
    const request = ++requestRef.current;
    setLoadingMore(true);
    setLoadMoreError(false);
    try {
      const next = await requestEntries<T>(filters, PAGE_SIZE, page.entries.length);
      if (request !== requestRef.current) return;
      show({ ...next, totals: next.totals ?? page.totals, entries: mergeEntryPages(page.entries, next.entries) });
    } catch (error) {
      if (request !== requestRef.current) return;
      console.error("Error fetching more entries:", error);
      setLoadMoreError(true);
    } finally {
      if (request === requestRef.current) setLoadingMore(false);
    }
  }, [filters, page, show]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { ...page, status, reload, loadMore, loadingMore, loadMoreError };
}
