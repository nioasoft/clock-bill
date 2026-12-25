/** Source guardrails for the ad-hoc report UI refresh. */
import { readFileSync } from "node:fs";
import { join } from "node:path";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function source(file: string): string {
  return readFileSync(join(process.cwd(), "app", "[locale]", "(auth)", "reports", file), "utf8");
}

function run(): void {
  const tab = source("AdHocReportTab.tsx");
  const pdf = source("PdfReportContent.tsx");

  const filters = source("ReportFiltersCard.tsx");
  const results = source("ReportResults.tsx");
  const screen = [tab, filters, results, source("ReportPresetDialogs.tsx")].join("\n");

  assert(
    filters.includes('aria-controls="ad-hoc-report-filters"') &&
      filters.includes("aria-expanded={open}") &&
      tab.includes("setShowFilters(false)"),
    "Filters must disclose accessibly and collapse after a successful generation"
  );
  assert(
    tab.includes('role="status"') && tab.includes("reportLoading") && tab.includes("<Skeleton"),
    "Report generation must expose a layout-preserving loading state"
  );
  assert(
    tab.includes('role="alert"') && tab.includes("onClick={generateReport}"),
    "Report errors must be announced and offer a direct retry"
  );
  assert(
    results.includes("md:hidden") && results.includes('className="hidden overflow-x-auto md:block"'),
    "Detailed report entries must render as mobile cards and a desktop table"
  );
  assert(!results.includes("{row.pricingModel}"), "Internal pricing codes must not reach the screen");
  assert(!/<button/.test(screen), "Report controls must use the shared 44px Button");
  assert(!screen.includes("transition-all"), "Report cards must transition explicit properties only");

  assert(
    tab.includes("printPdfContent(") &&
      tab.includes("docLocale === \"he\" ? \"rtl\" : \"ltr\"") &&
      tab.includes("<NextIntlClientProvider locale={docLocale}") &&
      pdf.includes('id="pdf-content" className="print-only"') &&
      pdf.includes('backgroundColor: "#f8fafc"'),
    "UI polish must preserve the locale-aware light print/PDF system"
  );

  console.log("✅ ad-hoc-report-experience: states, responsive layout, controls, and PDF contract pass");
}

try {
  run();
  process.exit(0);
} catch (error) {
  console.error("❌ ad-hoc-report-experience:", error instanceof Error ? error.message : error);
  process.exit(1);
}
