"use client";

import { useCallback, useEffect, useState } from "react";
import type { ClientRate } from "@/lib/schemas/rates";

export type RatesStatus = "idle" | "loading" | "ready" | "error";

const NO_RATES: ClientRate[] = [];

interface Loaded {
  key: string;
  status: "ready" | "error";
  rates: ClientRate[];
}

/**
 * A client's rates as visible on one project (general + project-scoped). The
 * status belongs to the CURRENT client/project pair, so a caller can block
 * submit without a frame in which the previous client's rates look ready.
 */
export function useClientRates(clientId: string | undefined, projectId: string) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = clientId && projectId ? `${clientId}:${projectId}:${attempt}` : "";

  useEffect(() => {
    if (!key || !clientId) return;
    let cancelled = false;
    const finish = (status: Loaded["status"], rates: ClientRate[]) => {
      if (!cancelled) setLoaded({ key, status, rates });
    };
    (async () => {
      try {
        const res = await fetch(
          `/api/clients/${clientId}/rates?projectId=${encodeURIComponent(projectId)}`
        );
        const data = await res.json();
        if (!data.success) throw new Error("rates request failed");
        finish("ready", (data.rates ?? []) as ClientRate[]);
      } catch (error) {
        console.error("Error loading client rates:", error);
        finish("error", NO_RATES);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [key, clientId, projectId]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const current = key !== "" && loaded?.key === key ? loaded : null;
  const status: RatesStatus = !key ? "idle" : current?.status ?? "loading";
  return { rates: current?.rates ?? NO_RATES, status, retry };
}
