"use client";

import { useEffect } from "react";
import { usePatchProfile } from "@/hooks/use-profile";

const STORAGE_KEY = "pendingBusinessName";

interface Stash {
  name?: string;
  email?: string;
  expiresAt?: number;
}

/** Take the stash if it belongs to this user and is fresh; it is removed either way. */
function takePendingName(email: string): string | null {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  localStorage.removeItem(STORAGE_KEY);
  try {
    const stash = JSON.parse(raw) as Stash;
    const fresh = typeof stash.expiresAt === "number" && stash.expiresAt > Date.now();
    return stash.name && fresh && stash.email === email.toLowerCase() ? stash.name : null;
  } catch {
    return null; // Malformed/legacy value.
  }
}

/**
 * Apply a business name captured at signup. Email verification means there is no
 * session during registration, so it is stashed and applied on the first
 * authenticated load. It is bound to the signup email and expires, so it can't
 * reach a different user on a shared browser.
 */
export function usePendingBusinessName(email: string | undefined): void {
  const { mutate } = usePatchProfile();
  useEffect(() => {
    if (!email) return;
    const businessName = takePendingName(email);
    // Non-fatal on failure: the name can be set later in settings.
    if (businessName) mutate({ businessName });
  }, [email, mutate]);
}
