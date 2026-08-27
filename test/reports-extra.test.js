import { test } from "node:test";
import assert from "node:assert/strict";
import { REPORTS, listReports } from "../server/reports.js";
import { CRYSTAL_REPORTS } from "../server/crystalReports.js";
import { periodWhere, periodLabel } from "../server/reportQuery.js";
import { wrapWithLimit } from "../server/sql.js";
import { saveReportPrefs, loadReportPrefs } from "../server/reportPrefs.js";
import fs from "node:fs";
import { REPORT_PREFS_PATH } from "../server/reportPrefs.js";

test("crystal reports are registered on the reports page", () => {
  const ids = REPORTS.map((r) => r.id);
  for (const r of CRYSTAL_REPORTS) {
    assert.ok(ids.includes(r.id), `missing ${r.id}`);
  }
  assert.ok(CRYSTAL_REPORTS.some((r) => r.period), "date-span reports should declare period");
});

test("period SQL covers week, month, and year to date", () => {
  assert.match(periodWhere("i.pickupdate", "week"), /7 days/);
  assert.match(periodWhere("i.pickupdate", "month"), /1 month/);
  assert.match(periodWhere("i.pickupdate", "ytd"), /date_trunc\('year'/);
  assert.equal(periodLabel("ytd"), "Year to date");
});

test("report limit wrapper is skipped when SQL already limits", () => {
  const sql = "SELECT 1 LIMIT 10";
  assert.equal(wrapWithLimit(sql, 500), sql);
  assert.match(wrapWithLimit("SELECT 1", 500), /LIMIT 500/);
});

test("listReports marks hidden ids", () => {
  const prev = loadReportPrefs();
  try {
    saveReportPrefs({ hidden: ["pending-list"] });
    const listed = listReports();
    const pending = listed.reports.find((r) => r.id === "pending-list");
    assert.equal(pending.hidden, true);
    assert.ok(listed.periods.some((p) => p.id === "week"));
  } finally {
    saveReportPrefs(prev);
    if (!prev.hidden?.length && fs.existsSync(REPORT_PREFS_PATH)) {
      try {
        fs.unlinkSync(REPORT_PREFS_PATH);
      } catch {
        // ignore
      }
    }
  }
});
