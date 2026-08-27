import { query } from "./db.js";
import { SHOP_REPORTS, runShopReport } from "./shopReports.js";
import { CRYSTAL_REPORTS, runCrystalReport } from "./crystalReports.js";
import { reportQuery, PERIODS } from "./reportQuery.js";
import { loadReportPrefs } from "./reportPrefs.js";

export const REPORTS = [
  {
    id: "pending-list",
    name: "Pending list",
    description:
      "Posted invoices currently flagged onpendinglist, grouped by sales rep. Estimates are excluded.",
  },
  ...SHOP_REPORTS,
  ...CRYSTAL_REPORTS,
  {
    id: "projected-sales-next-week",
    name: "Projected sales next week",
    description:
      "Seasonal average of the same ISO week from the previous two years, blended with the slope of the last three weeks of in-house sales.",
  },
  {
    id: "avg-days-to-pay",
    name: "Average days to pay (slow payers)",
    description:
      "Customers whose paid invoices over the last 2 years averaged 7+ days from pickup to final payment.",
  },
];

export function listReports() {
  const { hidden } = loadReportPrefs();
  const hide = new Set(hidden);
  return {
    reports: REPORTS.map((r) => ({ ...r, hidden: hide.has(r.id) })),
    periods: PERIODS,
  };
}

export async function runReport(id, opts = {}) {
  if (id === "pending-list") return pendingList(opts);
  if (id === "projected-sales-next-week") return projectedSales();
  if (id === "avg-days-to-pay") return avgDaysToPay();
  const shop = await runShopReport(id, opts);
  if (shop) return shop;
  const crystal = await runCrystalReport(id, opts);
  if (crystal) return crystal;
  throw new Error(`Unknown report: ${id}`);
}

/** Shop pending-list query — posted invoices only (estimates omitted). */
export const PENDING_LIST_SQL = `
SELECT
  'invoice'::text AS kind,
  i.invoicenumber AS document_no,
  COALESCE(NULLIF(addr.name, ''), a.title) AS customer,
  i.name AS description,
  i.ordereddate AS ordered,
  i.wanteddate AS wanted,
  sr.name AS salesrep,
  ROUND(COALESCE(i.grandtotal, 0)::numeric, 2) AS total
FROM invoicebase i
JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false
LEFT JOIN address addr ON addr.id = i.billtoaddress_id
LEFT JOIN account a ON a.id = i.account_id
LEFT JOIN salesrep sr ON sr.id = i.salesrep_id
WHERE COALESCE(i.onpendinglist, false) = true
  AND COALESCE(i.isdeleted, false) = false
  AND COALESCE(i.voided, false) = false
ORDER BY
  COALESCE(sr.name, 'zzz'),
  i.wanteddate NULLS LAST,
  i.invoicenumber
`;

export function assemblePendingList(rawRows, { today } = {}) {
  const todayYmd = today || new Date().toISOString().slice(0, 10);
  const rows = rawRows.map((r) => {
    const wantedYmd = ymd(r.wanted);
    const overdue = Boolean(wantedYmd && wantedYmd < todayYmd);
    const kind = r.kind === "estimate" ? "estimate" : "invoice";
    const number = String(r.document_no || "");
    return {
      kind,
      document_no: number,
      customer: r.customer || "",
      description: r.description || "",
      ordered: shopDate(r.ordered),
      wanted: shopDate(r.wanted),
      salesrep: r.salesrep || "",
      total: Number(r.total) || 0,
      overdue,
    };
  });

  const groupMap = new Map();
  for (const row of rows) {
    const key = row.salesrep || "—";
    if (!groupMap.has(key)) {
      groupMap.set(key, { salesrep: key, rows: [], total: 0, invoices: 0, estimates: 0, overdue: 0 });
    }
    const g = groupMap.get(key);
    g.rows.push(row);
    g.total += row.total;
    if (row.kind === "estimate") g.estimates += 1;
    else g.invoices += 1;
    if (row.overdue) g.overdue += 1;
  }

  const groups = [...groupMap.values()];
  const invoices = rows.filter((r) => r.kind !== "estimate").length;
  const overdue = rows.filter((r) => r.overdue).length;
  const total = rows.reduce((s, r) => s + r.total, 0);

  return {
    id: "pending-list",
    layout: "pending-list",
    title: "Pending List Report",
    printedOn: shopDate(todayYmd),
    period: "Currently on the pending list",
    summary: `${invoices} invoices on the pending list · ${overdue} past wanted date.`,
    kpis: [
      { label: "Invoices", value: invoices },
      { label: "Past wanted", value: overdue },
      { label: "Total", value: total, money: true },
    ],
    columns: ["document_no", "customer", "description", "ordered", "wanted", "salesrep", "total"],
    columnTitles: {
      document_no: "Document No.",
      customer: "Account",
      description: "Description",
      ordered: "Ordered On",
      wanted: "Wanted",
      salesrep: "Sales Rep",
      total: "Total",
    },
    rows,
    groups,
    chartRows: groups.map((g) => ({
      salesrep: g.salesrep,
      tickets: g.rows.length,
      total: Math.round(g.total * 100) / 100,
    })),
    chart: {
      kind: "bar",
      x: "salesrep",
      y: ["total"],
      title: "Pending $ by sales rep",
      unit: "money",
    },
  };
}

async function pendingList(opts = {}) {
  const { rows, truncated, max } = await reportQuery(PENDING_LIST_SQL, opts);
  const report = assemblePendingList(rows);
  if (truncated) {
    report.truncated = true;
    report.summary = `${report.summary} First ${max} shown — tick All matching records for the rest.`;
  }
  return report;
}

async function projectedSales() {
  const weekly = await query(`
    SELECT date_trunc('week', i.pickupdate)::date AS week,
           EXTRACT(ISOYEAR FROM i.pickupdate)::int AS iso_year,
           EXTRACT(WEEK FROM i.pickupdate)::int AS iso_week,
           ROUND(SUM(CASE
             WHEN COALESCE(sc.nonsale, false) = false
              AND sc.name NOT IN ('Brokered Printing', 'Outside Bindery')
             THEN usc.amount ELSE 0
           END)::numeric, 2) AS sales
    FROM invoicebase i
    JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false
    JOIN usedsalescategory usc ON usc.parentinvoice_id = i.id AND COALESCE(usc.isdeleted, false) = false
    JOIN salescategory sc ON sc.id = usc.salescategory_id
    WHERE COALESCE(i.voided, false) = false
      AND COALESCE(i.isdeleted, false) = false
      AND i.pickupdate >= date_trunc('week', CURRENT_DATE) - INTERVAL '110 weeks'
    GROUP BY 1, 2, 3
    ORDER BY 1
  `);

  const rows = weekly.rows.map((r) => ({
    week: r.week,
    iso_year: Number(r.iso_year),
    iso_week: Number(r.iso_week),
    sales: Number(r.sales) || 0,
  }));

  const now = new Date();
  const target = isoWeek(addDays(now, 7));
  const seasonal = rows.filter((r) => r.iso_week === target.week && r.iso_year < target.year);
  const seasonalAvg = average(seasonal.map((r) => r.sales));
  const last3 = rows.slice(-3);
  const slope = last3.length >= 2 ? (last3[last3.length - 1].sales - last3[0].sales) / Math.max(1, last3.length - 1) : 0;
  const last = last3[last3.length - 1]?.sales || 0;
  const trend = last + slope;
  const projection = seasonalAvg != null ? 0.7 * seasonalAvg + 0.3 * trend : trend;

  return {
    id: "projected-sales-next-week",
    title: `Projected in-house sales for week ${target.week}, ${target.year}`,
    summary: `Seasonal avg $${fmt(seasonalAvg)} from ${seasonal.length} prior year(s); 3-week trend $${fmt(trend)}. Blend $${fmt(projection)}.`,
    kpis: [
      { label: "Seasonal average", value: seasonalAvg, money: true },
      { label: "3-week trend", value: trend, money: true },
      { label: "Projected next week", value: projection, money: true },
    ],
    columns: ["week", "iso_year", "iso_week", "sales"],
    columnTitles: { week: "Week", iso_year: "ISO year", iso_week: "ISO week", sales: "Sales" },
    rows,
    chart: {
      kind: "line",
      x: "week",
      y: ["sales"],
      unit: "money",
    },
  };
}

async function avgDaysToPay() {
  // PrintSmith account.timetopay is not calendar days (values run into the
  // hundreds of millions). Compute pickup → final payment from AR history
  // for posted invoices in the last two years.
  const res = await query(`
    SELECT
      a.title AS customer,
      a.accountid AS customer_number,
      COALESCE(NULLIF(addr.phone, ''), a.phonemain) AS phone,
      ROUND(COALESCE(a.balance, 0)::numeric, 2) AS outstanding_balance,
      ROUND(COALESCE(a.balance90day, 0)::numeric, 2) AS balance_90,
      ROUND(AVG(EXTRACT(EPOCH FROM (h.finalpaymentdate - i.pickupdate)) / 86400)::numeric, 1) AS avg_days_to_pay,
      COUNT(*)::int AS paid_invoices,
      a.termsnet,
      MAX(i.pickupdate) AS lastinvoicedate,
      MAX(h.finalpaymentdate) AS lastpaymentdate
    FROM accounthistorydata h
    JOIN invoicebase i ON i.id = h.invoiceid
    JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false
    JOIN account a ON a.id = i.account_id AND COALESCE(a.isdeleted, false) = false
    LEFT JOIN address addr ON addr.id = a.billtoaddress_id
    WHERE COALESCE(h.isdeleted, false) = false
      AND COALESCE(i.isdeleted, false) = false
      AND COALESCE(i.voided, false) = false
      AND h.finalpaymentdate IS NOT NULL
      AND i.pickupdate IS NOT NULL
      AND h.finalpaymentdate >= i.pickupdate
      AND i.pickupdate >= CURRENT_DATE - INTERVAL '2 years'
    GROUP BY a.id, a.title, a.accountid, a.phonemain, addr.phone, a.balance, a.balance90day, a.termsnet
    HAVING AVG(EXTRACT(EPOCH FROM (h.finalpaymentdate - i.pickupdate)) / 86400) >= 7
    ORDER BY AVG(EXTRACT(EPOCH FROM (h.finalpaymentdate - i.pickupdate)) / 86400) DESC,
             COALESCE(a.balance, 0) DESC
  `);

  const rows = res.rows.map((r) => ({
    ...r,
    outstanding_balance: Number(r.outstanding_balance) || 0,
    balance_90: Number(r.balance_90) || 0,
    avg_days_to_pay: Number(r.avg_days_to_pay) || 0,
    paid_invoices: Number(r.paid_invoices) || 0,
    lastinvoicedate: shopDate(r.lastinvoicedate),
    lastpaymentdate: shopDate(r.lastpaymentdate),
  }));
  const avg = average(rows.map((r) => r.avg_days_to_pay));
  return {
    id: "avg-days-to-pay",
    title: "Customers who take at least 7 days to pay",
    summary: `${rows.length} customers averaging 7+ days from pickup to final payment on invoices in the last 2 years. Mean ${avg != null ? avg.toFixed(1) : "—"} days.`,
    kpis: [
      { label: "Customers", value: rows.length },
      { label: "Mean days to pay", value: avg },
      { label: "Total outstanding", value: rows.reduce((s, r) => s + r.outstanding_balance, 0), money: true },
    ],
    columns: [
      "customer",
      "customer_number",
      "phone",
      "outstanding_balance",
      "balance_90",
      "avg_days_to_pay",
      "paid_invoices",
      "termsnet",
      "lastinvoicedate",
      "lastpaymentdate",
    ],
    rows,
    columnTitles: {
      customer: "Customer",
      customer_number: "Account #",
      phone: "Phone",
      outstanding_balance: "Balance",
      balance_90: "90-day",
      avg_days_to_pay: "Days to pay",
      paid_invoices: "Paid invoices",
      termsnet: "Terms",
      lastinvoicedate: "Last invoice",
      lastpaymentdate: "Last payment",
    },
    chart: {
      kind: "bar",
      x: "customer",
      y: ["avg_days_to_pay"],
      unit: "days",
    },
  };
}

function ymd(value) {
  const s = String(value || "");
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
}

function shopDate(value) {
  const s = ymd(value);
  if (!s) return "";
  const [y, mo, d] = s.split("-");
  return `${mo}/${d}/${y}`;
}

function average(nums) {
  const vals = nums.filter((n) => Number.isFinite(n));
  if (!vals.length) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

function fmt(n) {
  if (n == null || !Number.isFinite(n)) return "—";
  return n.toLocaleString(undefined, { maximumFractionDigits: 0 });
}

function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function isoWeek(d) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date - yearStart) / 86400000 + 1) / 7);
  return { year: date.getUTCFullYear(), week };
}
