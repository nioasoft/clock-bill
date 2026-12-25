import type { EmailLocale } from "@/lib/email";

/** Locale of an app page path: English pages live under /en, Hebrew is prefix-less. */
function localeFromPath(url: string): EmailLocale | null {
  const { pathname } = new URL(url);
  if (/^\/en(\/|$)/.test(pathname)) return "en";
  if (/^\/he(\/|$)/.test(pathname)) return "he";
  return null;
}

/**
 * Best-effort locale of whoever sent an auth request, from (in order): the
 * request path, the page it was sent from (Referer), the NEXT_LOCALE cookie and
 * Accept-Language. Falls back to Hebrew.
 */
export function resolveEmailLocale(request?: Pick<Request, "url" | "headers">): EmailLocale {
  if (!request) return "he";
  try {
    const fromPath = localeFromPath(request.url);
    if (fromPath) return fromPath;

    const referer = request.headers.get("referer");
    const fromPage = referer && URL.canParse(referer) ? localeFromPath(referer) : null;
    if (fromPage) return fromPage;

    const cookie = request.headers.get("cookie") ?? "";
    const cookieLocale = cookie.match(/(?:^|;\s*)NEXT_LOCALE=([^;]+)/)?.[1];
    if (cookieLocale === "en" || cookieLocale === "he") return cookieLocale;

    if (/^\s*en\b/i.test(request.headers.get("accept-language") ?? "")) return "en";
  } catch {
    // Malformed URL/headers: fall through to the Hebrew default.
  }
  return "he";
}
