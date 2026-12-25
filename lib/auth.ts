/**
 * Authentication utilities backed by Better Auth.
 *
 * `getUser()` / `getSessionUserId()` read the Better Auth session; the latter
 * also feeds the DB layer's RLS tenant binding. The legacy custom scrypt/JWT/
 * cookie-session helpers (hashPassword, verifyJWT, COOKIE_OPTIONS, …) were
 * removed once Better Auth became the sole auth path — they had no callers.
 *
 * Both are wrapped in React `cache()` so they resolve the session AT MOST ONCE
 * per request: a route that calls getUser() and then makes N query() calls (each
 * of which resolves the tenant id via getSessionUserId()) no longer re-runs the
 * session lookup N times — the first call memoizes for the rest of the request.
 */
import { cache } from "react";
import { withConnRetry } from "@/lib/db-retry";
import { createLogger } from "@/lib/logger";

const logger = createLogger("auth:session");

/**
 * User object returned by getUser
 */
export interface User {
  id: string;
  email: string;
  emailVerified?: boolean;
  role: string;
  name?: string | null;
}

/**
 * Get the current authenticated user from the Better Auth session.
 * Returns null if not authenticated; THROWS if the session could not be checked
 * (e.g. DB outage), so an outage is a 500 and not a silent logout.
 *
 * This is the single source of identity for every API route's tenant-isolation
 * filter (`WHERE user_id = $`). Keep the returned shape stable.
 */
async function resolveUser(disableCookieCache: boolean): Promise<User | null> {
  try {
    const { headers } = await import("next/headers");
    const { auth } = await import("./auth/better-auth");

    const requestHeaders = await headers();
    const session = await withConnRetry(() =>
      auth.api.getSession({
        headers: requestHeaders,
        query: disableCookieCache ? { disableCookieCache: true } : undefined,
      })
    );

    if (!session?.user) {
      return null;
    }

    const sessionUser = session.user as {
      id: string;
      email: string;
      emailVerified?: boolean;
      role?: string | null;
      name?: string | null;
    };

    return {
      id: sessionUser.id,
      email: sessionUser.email,
      emailVerified: sessionUser.emailVerified,
      role: sessionUser.role ?? "user",
      name: sessionUser.name ?? null,
    };
  } catch (error) {
    // Next's own control-flow errors (dynamic rendering bailout) carry a digest.
    if (!(error as { digest?: unknown } | null)?.digest) logger.error("Session lookup failed", error);
    throw error;
  }
}

export const getUser = cache(async (): Promise<User | null> => resolveUser(false));

/**
 * Resolve the session from the database instead of the signed cookie cache.
 * Sensitive authorization checks use this so revoked sessions and role changes
 * take effect immediately rather than after the five-minute cache window.
 */
export const getFreshUser = cache(async (): Promise<User | null> => resolveUser(true));

// Short-lived per-token cache so the many query() calls in one request don't
// each re-resolve the session. Better Auth's cookieCache makes getSession cheap,
// and this avoids redundant work within a request.
const sessionIdCache = new Map<string, { id: string; exp: number }>();

/**
 * Resolve just the current user's id from the Better Auth session, for RLS
 * binding inside the DB layer. Returns null when unauthenticated. Cached briefly
 * by session token. Returns null outside a request context; throws when a session
 * cookie exists but could not be checked.
 */
export const getSessionUserId = cache(async (): Promise<string | null> => {
  let token: string | null;
  let requestHeaders: Headers;
  try {
    const { cookies, headers } = await import("next/headers");
    const cookieStore = await cookies();
    requestHeaders = await headers();
    token =
      cookieStore.get("better-auth.session_token")?.value ??
      cookieStore.get("__Secure-better-auth.session_token")?.value ??
      null;
  } catch {
    return null; // no request context (scripts, build)
  }

  if (!token) return null;

  const now = Date.now();
  const cached = sessionIdCache.get(token);
  if (cached && cached.exp > now) return cached.id;

  const { auth } = await import("./auth/better-auth");
  const session = await withConnRetry(() => auth.api.getSession({ headers: requestHeaders }));
  const id = session?.user?.id ?? null;
  if (id) {
    sessionIdCache.set(token, { id, exp: now + 5000 });
    if (sessionIdCache.size > 1000) {
      for (const k of sessionIdCache.keys()) {
        sessionIdCache.delete(k);
        if (sessionIdCache.size <= 500) break;
      }
    }
  }
  return id;
});
