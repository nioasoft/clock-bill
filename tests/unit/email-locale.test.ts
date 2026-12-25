import { resolveEmailLocale } from "../../lib/auth/email-locale";
import { eq, run } from "./_state-harness";

const req = (headers: Record<string, string>) =>
  new Request("https://x.test/api/auth/sign-up/email", { headers });

run("auth email locale", [
  ["the /en page the form was sent from wins", () =>
    eq(resolveEmailLocale(req({ referer: "https://x.test/en/register", cookie: "NEXT_LOCALE=he" })), "en", "referer")],
  ["then the cookie, then Accept-Language", () => {
    eq(resolveEmailLocale(req({ referer: "https://x.test/register", cookie: "a=b; NEXT_LOCALE=en" })), "en", "cookie");
    eq(resolveEmailLocale(req({ cookie: "NEXT_LOCALE=he", "accept-language": "en-US" })), "he", "cookie beats header");
    eq(resolveEmailLocale(req({ "accept-language": "en-US,en" })), "en", "header");
  }],
  ["Hebrew by default", () => {
    eq(resolveEmailLocale(), "he", "no request");
    eq(resolveEmailLocale(req({})), "he", "no hints");
  }],
]);
