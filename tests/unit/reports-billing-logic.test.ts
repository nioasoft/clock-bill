/** Pure logic of the reports / billing screen: links, filters, numbers, CSV, months. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  readReportFilters,
  reportFilterParams,
  resolveReportsTab,
  sameReportFilters,
  toDateOnly,
} from "../../app/[locale]/(auth)/reports/reportsUrl";
import { mergeDraft, parseDecimalInput } from "../../app/[locale]/(auth)/reports/numberInput";
import { buildDocumentsCsv } from "../../app/[locale]/(auth)/reports/documentsCsv";
import { copyPendingText, whatsAppShareUrl } from "../../app/[locale]/(auth)/reports/shareLink";
import { monthOptions, shiftMonth } from "../../components/ui/month-utils";
import { moveActiveIndex } from "../../components/search-navigation";
import he from "../../messages/he.json";
import en from "../../messages/en.json";

const query = (text: string) => new URLSearchParams(text);

async function run(): Promise<void> {
  // Which tab a link opens
  assert.equal(resolveReportsTab(query("")), "billable");
  assert.equal(resolveReportsTab(query("tab=billable&clientId=c1")), "billable");
  assert.equal(resolveReportsTab(query("tab=documents&clientId=c1")), "documents");
  assert.equal(resolveReportsTab(query("clientId=c1&startDate=2026-11-01")), "report", "legacy shared link");
  assert.equal(resolveReportsTab(query("tab=nope")), "billable");

  // A shared link round-trips to exactly the filters it was made from
  const filters = { clientId: "c1", projectId: "p1", startDate: "2026-11-01", endDate: "2026-11-30", includeFixedCharges: false };
  assert.deepEqual(readReportFilters(reportFilterParams(filters)), filters);
  assert.equal(readReportFilters(query("tab=report")), null);
  assert.ok(sameReportFilters(filters, { ...filters }));
  assert.ok(!sameReportFilters(filters, { ...filters, clientId: "c2" }));

  // DATE columns: same calendar day from a UTC server and from an Israeli one
  assert.equal(toDateOnly("2026-12-01"), "2026-12-01");
  assert.equal(toDateOnly("2026-12-01T00:00:00.000Z"), "2026-12-01");
  assert.equal(toDateOnly("2026-11-30T22:00:00.000Z"), "2026-12-01");
  assert.equal(toDateOnly(null), "");
  assert.equal(toDateOnly("garbage"), "");

  // Typed decimals: never silently 0
  assert.equal(parseDecimalInput("10.5"), 10.5);
  assert.equal(parseDecimalInput("10,5"), 10.5);
  assert.equal(parseDecimalInput("1,000"), 1000);
  assert.equal(parseDecimalInput("1,234,567.89"), 1234567.89);
  assert.equal(parseDecimalInput(" 0 "), 0);
  for (const bad of ["", "abc", "-5", "1,2,3", "1.2.3", "."]) assert.equal(parseDecimalInput(bad), null, bad);

  // Refetch keeps unsaved typing, otherwise takes the server value
  assert.equal(mergeDraft("typed", "saved", "fresh"), "typed");
  assert.equal(mergeDraft("saved", "saved", "fresh"), "fresh");

  // CSV
  const csv = buildDocumentsCsv(
    [
      {
        status: "Paid",
        doc: {
          doc_number: 7, due_date: "2026-07-31", issued_at: "2026-11-30T22:30:00.000Z", client_name: '=HYPERLINK("x")', currency: "ILS",
          total: 100, discount_type: "percent", discount_value: 10, vat_rate_snapshot: 18, outstanding: 6.2,
        },
      },
    ],
    ["No", "Date"]
  );
  assert.equal(csv, '\uFEFF"No","Date"\r\n7,2026-12-01,2026-07-31,"\'=HYPERLINK(""x"")","Paid","ILS",90.00,16.20,106.20,6.20\r\n');

  // Sharing
  assert.equal(
    whatsAppShareUrl("שלום\nhttps://x.co/doc/a?b=1&c=2"),
    "https://wa.me/?text=%D7%A9%D7%9C%D7%95%D7%9D%0Ahttps%3A%2F%2Fx.co%2Fdoc%2Fa%3Fb%3D1%26c%3D2"
  );
  let copied = "";
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { clipboard: { writeText: async (text: string) => { copied = text; } } },
  });
  await copyPendingText(Promise.resolve("https://link"));
  assert.equal(copied, "https://link");
  await assert.rejects(copyPendingText(Promise.reject(new Error("no link"))));

  // Months
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-03", -15), "2024-12");
  const months = monthOptions("2026-12", "2010-05");
  assert.equal(months[0], "2027-12");
  assert.equal(months.at(-1), "2010-05", "a selected month outside the range stays selectable");
  assert.equal(new Set(months).size, months.length);

  // Search highlight wraps both ways
  assert.equal(moveActiveIndex(2, 1, 3), 0);
  assert.equal(moveActiveIndex(0, -1, 3), 2);
  assert.equal(moveActiveIndex(0, 1, 0), -1);

  // Every code the billing routes return has a translation in both languages
  const routes = [
    "route.ts", "billable/route.ts", "[id]/route.ts", "[id]/approve/route.ts", "[id]/cancel/route.ts",
    "[id]/send/route.ts", "[id]/link/route.ts", "[id]/payments/route.ts", "[id]/payments/[paymentId]/route.ts",
  ].map((file) => join("app/api/charge-documents", file));
  for (const file of [...routes, "lib/rate-limit.ts"]) {
    const source = readFileSync(join(process.cwd(), file), "utf8");
    for (const [, code] of source.matchAll(/error_code: "([A-Z_]+)"/g)) {
      assert.ok((he.errors as Record<string, string>)[code], `he errors.${code} (${file})`);
      assert.ok((en.errors as Record<string, string>)[code], `en errors.${code} (${file})`);
    }
  }

  console.log("✅ reports-billing-logic: links, dates, numbers, CSV, sharing, months, error codes pass");
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error("❌ reports-billing-logic:", error);
    process.exit(1);
  }
);
