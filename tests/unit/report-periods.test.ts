import assert from "node:assert/strict";
import { matchReportPeriod, readDocumentId, reportPeriods } from "../../app/[locale]/(auth)/reports/reportsUrl";

const mid = reportPeriods("2026-12-25");
assert.deepEqual(mid.thisMonth, { startDate: "2026-12-01", endDate: "2026-12-25" });
assert.deepEqual(mid.lastMonth, { startDate: "2026-11-01", endDate: "2026-11-30" });
assert.deepEqual(mid.thisYear, { startDate: "2026-01-01", endDate: "2026-12-25" });

// January looks back into the previous year; leap February keeps its 29th.
assert.deepEqual(reportPeriods("2027-01-03").lastMonth, { startDate: "2026-12-01", endDate: "2026-12-31" });
assert.deepEqual(reportPeriods("2028-03-31").lastMonth, { startDate: "2028-02-01", endDate: "2028-02-29" });

assert.equal(matchReportPeriod({ startDate: "2026-11-01", endDate: "2026-11-30" }, "2026-12-25"), "lastMonth");
assert.equal(matchReportPeriod({ startDate: "2026-11-02", endDate: "2026-11-30" }, "2026-12-25"), null);

// The id goes into a request path, so anything but a UUID is ignored.
const id = "cdc5161f-3055-4773-83d9-3fb2916ef433";
assert.equal(readDocumentId(new URLSearchParams({ doc: id })), id);
assert.equal(readDocumentId(new URLSearchParams({ doc: "../profile" })), null);
assert.equal(readDocumentId(new URLSearchParams()), null);

console.log("✅ report-periods: quick periods and document links pass");
process.exit(0);
