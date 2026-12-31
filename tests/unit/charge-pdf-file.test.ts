import assert from "node:assert/strict";
import { isIosDevice, paginateRows } from "@/app/[locale]/(auth)/reports/chargePdfFile";

const rows = Array.from({ length: 37 }, (_, i) => 50 + (i % 4) * 14);
const pages = paginateRows(rows, 1017, 240, 34);

assert.deepEqual(pages.flat(), rows.map((_, i) => i), "every row appears once, in order");
pages.forEach((page, i) => {
  const used = page.reduce((sum, row) => sum + rows[row], 34 + (i === 0 ? 240 : 0));
  assert.ok(used <= 1017, `page ${i + 1} fits`);
});
assert.deepEqual(paginateRows([], 1000, 100, 30), [[]], "an empty document still has a page");
assert.deepEqual(paginateRows([400], 1000, 900, 30), [[], [0]], "a row that misses page one moves on");

assert.equal(isIosDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 27_3 like Mac OS X)", 5), true);
assert.equal(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5), true, "iPad");
assert.equal(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0), false, "Mac");
console.log("charge PDF file: ok");
