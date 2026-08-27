import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config.js";

export const REPORT_PREFS_PATH = path.join(ROOT, "config", "reports-prefs.json");

export function loadReportPrefs() {
  try {
    const raw = JSON.parse(fs.readFileSync(REPORT_PREFS_PATH, "utf8"));
    const hidden = Array.isArray(raw.hidden) ? raw.hidden.map(String) : [];
    return { hidden };
  } catch {
    return { hidden: [] };
  }
}

export function saveReportPrefs(patch = {}) {
  const current = loadReportPrefs();
  const hidden = Array.isArray(patch.hidden) ? [...new Set(patch.hidden.map(String))] : current.hidden;
  const next = { hidden };
  fs.writeFileSync(REPORT_PREFS_PATH, JSON.stringify(next, null, 2));
  return next;
}
