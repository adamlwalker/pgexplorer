import { test } from "node:test";
import assert from "node:assert/strict";
import { REPORTS, assemblePendingList, PENDING_LIST_SQL } from "../server/reports.js";
import { SHOP_REPORTS } from "../server/shopReports.js";

test("shop Crystal reports are registered", () => {
  const ids = REPORTS.map((r) => r.id);
  for (const id of [
    "overdue-pending",
    "press-schedule",
    "stock-schedule",
    "pending-by-category",
    "pending-deposits",
    "new-customers",
    "sales-by-rep",
  ]) {
    assert.ok(ids.includes(id), `missing ${id}`);
  }
  assert.equal(SHOP_REPORTS.length, 7);
});

test("pending list is the first one-click report", () => {
  assert.equal(REPORTS[0].id, "pending-list");
  assert.match(PENDING_LIST_SQL, /onpendinglist/i);
  assert.match(PENDING_LIST_SQL, /JOIN invoice /i);
  assert.match(PENDING_LIST_SQL, /billtoaddress_id/i);
  assert.doesNotMatch(PENDING_LIST_SQL, /UNION ALL/i);
  assert.doesNotMatch(PENDING_LIST_SQL, /JOIN estimate/i);
});

test("assemblePendingList flags overdue wanted dates and skips E# prefix", () => {
  const report = assemblePendingList(
    [
      {
        kind: "invoice",
        document_no: "16075",
        customer: "Clear Spring Elementary",
        description: "Wind Sign",
        ordered: "2026-08-03T00:00:00",
        wanted: "2026-08-25T00:00:00",
        salesrep: "Austin",
        total: 1074.93,
      },
      {
        kind: "invoice",
        document_no: "15487",
        customer: "Dickinson Family Restaurant",
        description: "Dine in Menu",
        ordered: "2026-07-01T00:00:00",
        wanted: "2026-07-07T00:00:00",
        salesrep: "Austin",
        total: 817.6,
      },
    ],
    { today: "2026-08-19" }
  );

  assert.equal(report.layout, "pending-list");
  assert.equal(report.rows[0].document_no, "16075");
  assert.equal(report.rows[1].document_no, "15487");
  assert.equal(report.rows[0].overdue, false);
  assert.equal(report.rows[1].overdue, true);
  assert.equal(report.rows[0].ordered, "08/03/2026");
  assert.equal(report.groups.length, 1);
  assert.equal(report.groups[0].salesrep, "Austin");
  assert.equal(report.groups[0].invoices, 2);
  assert.equal(report.kpis.find((k) => k.label === "Past wanted").value, 1);
  assert.ok(!report.kpis.some((k) => k.label === "Estimates"));
});
