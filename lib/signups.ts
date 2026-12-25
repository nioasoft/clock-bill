/**
 * Whether new accounts may be created. Closed unless SIGNUPS_OPEN is exactly
 * "true", so a missing or mistyped value never opens registration by accident.
 * Existing users keep signing in either way.
 *
 * Read when the auth instance and the register page are built: changing it needs a redeploy.
 */
export function signupsOpen(value: string | undefined = process.env.SIGNUPS_OPEN): boolean {
  return value === "true";
}

/** Code Better Auth puts in `?error=` when Google returns someone without an account. */
export const GOOGLE_SIGNUP_CLOSED_ERROR = "signup_disabled";
