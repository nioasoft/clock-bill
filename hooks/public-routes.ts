import { localePrefixFromPath } from "@/lib/locale-path";

const PUBLIC_ROUTES = ["/login", "/register", "/forgot-password", "/reset-password"];

function withoutLocale(pathname: string): string {
  const prefix = localePrefixFromPath(pathname);
  return prefix ? pathname.slice(prefix.length + 1) || "/" : pathname;
}

/** Landing/auth pages, with or without a locale prefix: no authed fetches here. */
export function isPublicPath(pathname: string): boolean {
  const path = withoutLocale(pathname);
  return path === "/" || PUBLIC_ROUTES.some((route) => path.startsWith(route));
}

/** Pages reached signed-out, where data cached for a previous user must go. */
export function isSignInPath(pathname: string): boolean {
  const path = withoutLocale(pathname);
  return path.startsWith("/login") || path.startsWith("/register");
}
