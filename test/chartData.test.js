import { test } from "node:test";
import assert from "node:assert/strict";
import { uniqueBarRows } from "../src/chartData.js";

test("bar chart collapses repeating x labels and sums the metric", () => {
  const rows = [
    { taken_by: "Austin", total: 10 },
    { taken_by: "Austin", total: 5 },
    { taken_by: "Jan", total: 20 },
    { taken_by: "Austin", total: 1 },
    { taken_by: "  Jan ", total: 3 },
  ];
  const out = uniqueBarRows(rows, { kind: "bar", x: "taken_by", y: ["total"] });
  assert.deepEqual(
    out.map((r) => r.taken_by),
    ["Jan", "Austin"]
  );
  assert.equal(out[0].total, 23);
  assert.equal(out[1].total, 16);
});

test("line charts are left as a series, not rolled up", () => {
  const rows = [
    { week: "a", sales: 1 },
    { week: "b", sales: 2 },
    { week: "a", sales: 3 },
  ];
  const out = uniqueBarRows(rows, { kind: "line", x: "week", y: ["sales"] });
  assert.equal(out.length, 3);
});
