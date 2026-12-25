"use client";

import { useQuery } from "@tanstack/react-query";

export const sessionQueryKey = ["session"] as const;

export interface SessionUser {
  id: string;
  email: string;
  role?: string;
  name?: string | null;
}

/** The server answered 401: signed out, as opposed to a failed request. */
export class SignedOutError extends Error {}

async function fetchSession(): Promise<SessionUser> {
  const res = await fetch("/api/auth/session", { cache: "no-store" });
  if (res.status === 401) throw new SignedOutError("signed out");
  const data = await res.json();
  if (!res.ok || !data?.success || !data.user) throw new Error("Failed to load session");
  return data.user as SessionUser;
}

/**
 * Current user, cached across navigation so the app shell renders at once. Being
 * signed out is an error state (never cached data), so signing in refetches.
 */
export function useSession() {
  return useQuery({
    queryKey: sessionQueryKey,
    queryFn: fetchSession,
    retry: (count, error) => !(error instanceof SignedOutError) && count < 1,
  });
}
