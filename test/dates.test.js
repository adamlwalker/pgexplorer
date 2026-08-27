import { test } from "node:test";
import assert from "node:assert/strict";
import { formatMonthLabel, formatDateOnly, looksMonthly } from "../server/dates.js";

test("UTC midnight September stays September", () => {
  assert.equal(formatMonthLabel("2025-09-01T00:00:00.000Z"), "Sep 2025");
  assert.equal(formatMonthLabel(new Date(Date.UTC(2025, 8, 1))), "Sep 2025");
  assert.equal(formatDateOnly("2025-09-01T04:00:00.000Z"), "2025-09-01");
});

test("monthly detector", () => {
  assert.equal(looksMonthly("month", ["2025-09-01", "2025-10-01"]), true);
  assert.equal(looksMonthly("invoice_date", ["2025-09-12", "2025-09-13"]), false);
});
