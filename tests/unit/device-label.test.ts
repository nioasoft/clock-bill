import { deviceLabel } from "../../lib/device-label";
import { fillDailyCounts, minutesToClock } from "../../lib/admin-view";

function eq(actual: unknown, expected: unknown, message: string): void {
  const [a, e] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== e) throw new Error(`${message}\n  expected: ${e}\n  actual:   ${a}`);
}

function run(): void {
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)";
  eq(deviceLabel(`${mac} Chrome/140.0.0.0 Safari/537.36`), "Chrome · macOS", "Chrome on a Mac");
  eq(deviceLabel(`${mac} Chrome/140.0.0.0 Safari/537.36 Edg/140.0`), "Edge · macOS", "Edge also says Chrome");
  eq(deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15"), "Safari · macOS", "Safari on a Mac");
  eq(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"), "Safari · iPhone", "iPhone also says Mac OS X");
  eq(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1"), "Chrome · iPhone", "Chrome on an iPhone");
  eq(deviceLabel("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0 Mobile Safari/537.36"), "Samsung Internet · Android", "Android also says Linux");
  eq(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:130.0) Gecko/20100101 Firefox/130.0"), "Firefox · Windows", "Firefox on Windows");
  eq(deviceLabel("curl/8.0"), null, "an unknown client has no label");
  eq(deviceLabel(null), null, "a missing user agent has no label");

  const days = fillDailyCounts([{ day: "2026-12-24", count: 3 }], "2026-12-25", 3);
  eq(days, [{ day: "2026-12-23", count: 0 }, { day: "2026-12-24", count: 3 }, { day: "2026-12-25", count: 0 }], "days without sign-ups are zero, not skipped");

  eq(minutesToClock(45), "0:45", "entry durations are minutes, not seconds");
  eq(minutesToClock(135), "2:15", "hours and minutes");
  console.log("✅ device-label + admin-view pass");
}

try {
  run();
  process.exit(0);
} catch (error) {
  console.error("❌ device-label:", error instanceof Error ? error.message : error);
  process.exit(1);
}
