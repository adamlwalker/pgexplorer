import { query } from "./db.js";
import { wrapWithLimit, serializeRows } from "./sql.js";

export const REPORT_MAX = 500;

export const PERIODS = [
  { id: "week", label: "Past week" },
  { id: "month", label: "Past month" },
  { id: "ytd", label: "Year to date" },
];

export function normalizePeriod(period) {
  if (period === "week" || period === "ytd") return period;
  return "month";
}

export function periodWhere(column, period = "month") {
  const p = normalizePeriod(period);
  if (p === "week") {
    return `${column} >= CURRENT_DATE - INTERVAL '7 days' AND ${column} < CURRENT_DATE + INTERVAL '1 day'`;
  }
  if (p === "ytd") {
    return `${column} >= date_trunc('year', CURRENT_DATE) AND ${column} < CURRENT_DATE + INTERVAL '1 day'`;
  }
  return `${column} >= CURRENT_DATE - INTERVAL '1 month' AND ${column} < CURRENT_DATE + INTERVAL '1 day'`;
}

export function periodLabel(period = "month") {
  const hit = PERIODS.find((p) => p.id === normalizePeriod(period));
  return hit ? hit.label : "Past month";
}

export async function reportQuery(sql, { unlimited } = {}) {
  const text = unlimited ? sql : wrapWithLimit(sql, REPORT_MAX);
  const res = await query(text);
  return {
    rows: serializeRows(res.rows),
    truncated: !unlimited && res.rows.length >= REPORT_MAX,
    max: unlimited ? null : REPORT_MAX,
  };
}
