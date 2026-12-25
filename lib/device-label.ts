/** First match wins: Edge, Opera and Samsung also say "Chrome", and Chrome also says "Safari". */
const BROWSERS: [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];

/** First match wins: iPhones also say "Mac OS X", and Android also says "Linux". */
const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/Macintosh|Mac OS X/, "macOS"],
  [/CrOS/, "ChromeOS"],
  [/Linux/, "Linux"],
];

const match = (list: [RegExp, string][], value: string): string | undefined =>
  list.find(([pattern]) => pattern.test(value))?.[1];

/** "Chrome · macOS" from a user-agent header, or null when it names neither. */
export function deviceLabel(userAgent: string | null | undefined): string | null {
  if (!userAgent) return null;
  return [match(BROWSERS, userAgent), match(SYSTEMS, userAgent)].filter(Boolean).join(" · ") || null;
}
