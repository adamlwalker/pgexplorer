import { reportQuery, periodWhere, periodLabel } from "./reportQuery.js";

const POSTED = `
FROM invoicebase i
JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false
`;
const POSTED_WHERE = `
  COALESCE(i.voided, false) = false
  AND COALESCE(i.isdeleted, false) = false
`;

export const CRYSTAL_REPORTS = [
  {
    id: "est-win-loss-takenby",
    name: "Estimates win/loss (taken by)",
    description: "Won and lost estimates in the date range, grouped by who took them.",
    period: true,
  },
  {
    id: "est-win-loss-products",
    name: "Estimates win/loss (products)",
    description: "Won and lost estimates in the date range, with product and job cost.",
    period: true,
  },
  {
    id: "profit-jobs",
    name: "Job profitability",
    description: "Posted jobs with stock cost vs sell price in the date range.",
    period: true,
  },
  {
    id: "invoice-profitability",
    name: "Invoice profitability",
    description: "Posted invoices with cost, subtotal, and margin in the date range.",
    period: true,
  },
  {
    id: "monthly-invoice-profit",
    name: "Closeout invoice profitability",
    description: "Posted invoices on monthly closeouts in the date range.",
    period: true,
  },
  {
    id: "sales-by-charge",
    name: "Sales by charge definition",
    description: "Charge lines on posted invoices in the date range.",
    period: true,
  },
  {
    id: "sales-mix",
    name: "Sales mix by invoice",
    description: "Posted invoice sales category amounts in the date range.",
    period: true,
  },
  {
    id: "monthly-comparative",
    name: "Monthly comparative (customers)",
    description: "Customer posted subtotal (less tax) by month in the date range.",
    period: true,
  },
  {
    id: "monthly-rep-comparative",
    name: "Monthly comparative (sales reps)",
    description: "Sales-rep posted subtotal (less tax) by month in the date range.",
    period: true,
  },
  {
    id: "wip-all-jobs",
    name: "WIP — all jobs and locations",
    description: "Pending jobs with location.",
  },
  {
    id: "wip-bindery",
    name: "WIP — bindery schedule",
    description: "Pending jobs that have a bindery charge.",
  },
  {
    id: "wip-brokered",
    name: "WIP — brokered jobs",
    description: "Pending jobs marked brokered / outside.",
  },
  {
    id: "wip-completed",
    name: "WIP — completed",
    description: "Pending invoices marked completed (ready, not picked up).",
  },
  {
    id: "wip-due-week",
    name: "WIP — due in range",
    description: "Pending invoices whose wanted date falls in the date range.",
    period: true,
  },
  {
    id: "wip-by-due-date",
    name: "WIP — by due date",
    description: "All pending invoices ordered by wanted date.",
  },
  {
    id: "wip-job-detail",
    name: "WIP — job detail",
    description: "Pending jobs with size, location, and estimator.",
  },
  {
    id: "wip-press-detail",
    name: "WIP — job press detail",
    description: "Pending jobs with press/copier, size, and location.",
  },
  {
    id: "weekly-job-schedule",
    name: "Weekly job schedule",
    description: "Open pending invoices that are not completed, by wanted date.",
  },
];

export async function runCrystalReport(id, opts = {}) {
  const fn = RUNNERS[id];
  if (!fn) return null;
  return fn(opts);
}

function moneyRows(rows, fields) {
  return rows.map((r) => {
    const out = { ...r };
    for (const f of fields) out[f] = Number(out[f]) || 0;
    return out;
  });
}

function pack(meta, rows, extra = {}) {
  const truncated = extra.truncated;
  const max = extra.max;
  return {
    ...meta,
    summary:
      (extra.summary || `${rows.length} rows.`) +
      (truncated ? ` Showing first ${max} — tick All matching records for the rest.` : ""),
    rows,
    truncated: Boolean(truncated),
  };
}

async function estimatesWinLossTakenBy(opts) {
  const period = opts.period;
  const { rows: raw, truncated, max } = await reportQuery(
    `
SELECT
  i.invoicenumber AS estimate_no,
  sr.name AS salesrep,
  TRIM(i.takenby) AS taken_by,
  a.title AS customer,
  a.accountid AS customer_number,
  i.name AS job_title,
  i.ordereddate AS ordered,
  i.convertedinvoiceno AS invoice_no,
  i.status,
  ROUND((COALESCE(i.subtotal, 0) + COALESCE(i.dollardiscount, 0))::numeric, 2) AS subtotal,
  ROUND((COALESCE(i.grandtotal, 0) + COALESCE(i.dollardiscount, 0))::numeric, 2) AS total
FROM invoicebase i
JOIN estimate e ON e.id = i.id AND COALESCE(e.isdeleted, false) = false
LEFT JOIN account a ON a.id = i.account_id
LEFT JOIN salesrep sr ON sr.id = i.salesrep_id
WHERE COALESCE(i.onpendinglist, false) = false
  AND COALESCE(i.voided, false) = false
  AND COALESCE(i.isdeleted, false) = false
  AND i.status IN ('Won', 'Lost')
  AND ${periodWhere("i.ordereddate", period)}
ORDER BY i.ordereddate DESC, i.invoicenumber
    `,
    opts
  );
  const rows = moneyRows(raw, ["subtotal", "total"]);
  const won = rows.filter((r) => r.status === "Won").length;
  const lost = rows.filter((r) => r.status === "Lost").length;
  return pack(
    {
      id: "est-win-loss-takenby",
      title: "Estimates win/loss by taken by",
      period: `${periodLabel(period)} · ordered date`,
      kpis: [
        { label: "Estimates", value: rows.length },
        { label: "Won", value: won },
        { label: "Lost", value: lost },
        { label: "Won $", value: rows.filter((r) => r.status === "Won").reduce((s, r) => s + r.total, 0), money: true },
      ],
      columns: [
        "estimate_no",
        "taken_by",
        "salesrep",
        "customer",
        "customer_number",
        "job_title",
        "ordered",
        "invoice_no",
        "status",
        "subtotal",
        "total",
      ],
      columnTitles: {
        estimate_no: "Est #",
        taken_by: "Taken by",
        salesrep: "Sales rep",
        customer: "Customer",
        customer_number: "Account #",
        job_title: "Job",
        ordered: "Ordered",
        invoice_no: "Invoice #",
        status: "Status",
        subtotal: "Subtotal",
        total: "Total",
      },
      chart: { kind: "bar", x: "taken_by", y: ["total"], unit: "money" },
    },
    rows,
    { truncated, max, summary: `${won} won / ${lost} lost estimates.` }
  );
}

async function estimatesWinLossProducts(opts) {
  const period = opts.period;
  const { rows: raw, truncated, max } = await reportQuery(
    `
SELECT
  i.invoicenumber AS estimate_no,
  sr.name AS salesrep,
  TRIM(i.takenby) AS taken_by,
  a.title AS customer,
  jb.description AS job_title,
  prod.name AS product,
  i.ordereddate AS ordered,
  i.convertedinvoiceno AS invoice_no,
  i.status,
  ROUND((COALESCE(i.subtotal, 0) + COALESCE(i.dollardiscount, 0))::numeric, 2) AS subtotal,
  ROUND((COALESCE(pr.totalprice, 0) + COALESCE(pr.prepprice, 0) + COALESCE(pr.bindprice, 0) + COALESCE(pr.otherchargeprice, 0))::numeric, 2) AS job_cost
FROM invoicebase i
JOIN estimate e ON e.id = i.id AND COALESCE(e.isdeleted, false) = false
JOIN jobbase parent ON parent.parentinvoice_id = i.id AND COALESCE(parent.isdeleted, false) = false
JOIN jobbase jb ON (jb.id = parent.id OR jb.parentjob_id = parent.id) AND COALESCE(jb.isdeleted, false) = false
LEFT JOIN products prod ON prod.id = jb.productcode_id
LEFT JOIN account a ON a.id = i.account_id
LEFT JOIN salesrep sr ON sr.id = i.salesrep_id
LEFT JOIN pricingrecord pr ON pr.id = jb.pricingrecord_id
WHERE COALESCE(i.onpendinglist, false) = false
  AND COALESCE(i.voided, false) = false
  AND COALESCE(i.isdeleted, false) = false
  AND COALESCE(jb.defaultjob, false) = true
  AND i.status IN ('Won', 'Lost')
  AND ${periodWhere("i.ordereddate", period)}
ORDER BY i.ordereddate DESC, i.invoicenumber
    `,
    opts
  );
  const rows = moneyRows(raw, ["subtotal", "job_cost"]);
  return pack(
    {
      id: "est-win-loss-products",
      title: "Estimates win/loss by product",
      period: `${periodLabel(period)} · ordered date`,
      kpis: [
        { label: "Rows", value: rows.length },
        { label: "Won", value: rows.filter((r) => r.status === "Won").length },
        { label: "Lost", value: rows.filter((r) => r.status === "Lost").length },
      ],
      columns: [
        "estimate_no",
        "taken_by",
        "salesrep",
        "customer",
        "product",
        "job_title",
        "ordered",
        "invoice_no",
        "status",
        "subtotal",
        "job_cost",
      ],
      columnTitles: {
        estimate_no: "Est #",
        taken_by: "Taken by",
        salesrep: "Sales rep",
        customer: "Customer",
        product: "Product",
        job_title: "Job",
        ordered: "Ordered",
        invoice_no: "Invoice #",
        status: "Status",
        subtotal: "Subtotal",
        job_cost: "Job cost",
      },
      chart: { kind: "bar", x: "product", y: ["subtotal"], unit: "money" },
    },
    rows,
    { truncated, max }
  );
}

async function profitJobs(opts) {
  const period = opts.period;
  const { rows: raw, truncated, max } = await reportQuery(
    `
SELECT
  i.invoicenumber AS invoice_number,
  i.name AS invoice_title,
  sr.name AS salesrep,
  jb.description AS job,
  jb.qtyordered AS qty,
  ROUND(COALESCE(cr.actualstockcost, 0)::numeric, 2) AS stock_cost,
  ROUND(COALESCE(pr.totalprice, 0)::numeric, 2) AS sell_price,
  i.pickupdate
${POSTED}
JOIN jobbase parent ON parent.parentinvoice_id = i.id AND COALESCE(parent.isdeleted, false) = false
JOIN jobbase jb ON (jb.id = parent.id OR jb.parentjob_id = parent.id) AND COALESCE(jb.isdeleted, false) = false
LEFT JOIN salesrep sr ON sr.id = i.salesrep_id
LEFT JOIN costingrecord cr ON cr.id = jb.costingrecord_id AND COALESCE(cr.isdeleted, false) = false
LEFT JOIN pricingrecord pr ON pr.id = jb.pricingrecord_id
WHERE ${POSTED_WHERE}
  AND ${periodWhere("i.pickupdate", period)}
ORDER BY sr.name, i.invoicenumber, jb.jobindex
    `,
    opts
  );
  const rows = moneyRows(raw, ["stock_cost", "sell_price"]);
  return pack(
    {
      id: "profit-jobs",
      title: "Job profitability",
      period: `${periodLabel(period)} · pickup date`,
      kpis: [
        { label: "Jobs", value: rows.length },
        { label: "Sell $", value: rows.reduce((s, r) => s + r.sell_price, 0), money: true },
        { label: "Stock cost", value: rows.reduce((s, r) => s + r.stock_cost, 0), money: true },
      ],
      columns: ["invoice_number", "invoice_title", "salesrep", "job", "qty", "stock_cost", "sell_price", "pickupdate"],
      columnTitles: {
        invoice_number: "Invoice",
        invoice_title: "Title",
        salesrep: "Sales rep",
        job: "Job",
        qty: "Qty",
        stock_cost: "Stock cost",
        sell_price: "Sell price",
        pickupdate: "Pickup",
      },
    },
    rows,
    { truncated, max }
  );
}

async function invoiceProfitability(opts) {
  const period = opts.period;
  const { rows: raw, truncated, max } = await reportQuery(
    `
SELECT
  a.title AS customer,
  sr.name AS salesrep,
  i.invoicenumber AS invoice_number,
  i.pickupdate,
  i.name AS title,
  ROUND((CASE WHEN COALESCE(i.costed, false) THEN COALESCE(i.totalcost, 0) ELSE COALESCE(i.subtotal, 0) END)::numeric, 2) AS cost,
  ROUND(COALESCE(i.subtotal, 0)::numeric, 2) AS subtotal,
  ROUND((COALESCE(i.subtotal, 0) - CASE WHEN COALESCE(i.costed, false) THEN COALESCE(i.totalcost, 0) ELSE COALESCE(i.subtotal, 0) END)::numeric, 2) AS margin
${POSTED}
JOIN account a ON a.id = i.account_id AND COALESCE(a.isdeleted, false) = false
JOIN accounthistorydata h ON h.invoiceid = i.id AND h.recordtype::text = '1' AND COALESCE(h.isdeleted, false) = false
LEFT JOIN salesrep sr ON sr.id = i.salesrep_id
WHERE ${POSTED_WHERE}
  AND ${periodWhere("i.pickupdate", period)}
ORDER BY a.title, i.pickupdate
    `,
    opts
  );
  const rows = moneyRows(raw, ["cost", "subtotal", "margin"]).map((r) => ({
    ...r,
    pct_margin: r.subtotal ? Math.round((r.margin / r.subtotal) * 1000) / 10 : 0,
  }));
  return pack(
    {
      id: "invoice-profitability",
      title: "Invoice profitability",
      period: `${periodLabel(period)} · pickup date`,
      kpis: [
        { label: "Invoices", value: rows.length },
        { label: "Subtotal", value: rows.reduce((s, r) => s + r.subtotal, 0), money: true },
        { label: "Margin", value: rows.reduce((s, r) => s + r.margin, 0), money: true },
      ],
      columns: ["customer", "salesrep", "invoice_number", "pickupdate", "title", "cost", "subtotal", "margin", "pct_margin"],
      columnTitles: {
        customer: "Customer",
        salesrep: "Sales rep",
        invoice_number: "Invoice",
        pickupdate: "Pickup",
        title: "Title",
        cost: "Cost",
        subtotal: "Subtotal",
        margin: "Margin",
        pct_margin: "Margin %",
      },
    },
    rows,
    { truncated, max }
  );
}

async function monthlyInvoiceProfit(opts) {
  const period = opts.period;
  const { rows: raw, truncated, max } = await reportQuery(
    `
SELECT
  i.invoicenumber AS invoice_number,
  i.name AS title,
  COALESCE(NULLIF(addr.name, ''), a.title) AS customer,
  sr.name AS salesrep,
  sb.closeoutdate AS closeout,
  ROUND(COALESCE(i.subtotal, 0)::numeric, 2) AS subtotal,
  ROUND(COALESCE(i.totalcost, 0)::numeric, 2) AS cost
${POSTED}
JOIN accounthistorydata h ON h.id = i.accounthistorydata_id AND h.recordtype::text = '1'
JOIN salesbasepickups sbp ON sbp.accounthistoryitem_id = h.id
JOIN salesbase sb ON sb.id = sbp.salesbase_id AND COALESCE(sb.isdeleted, false) = false
JOIN monthlysales ms ON ms.id = sb.id
LEFT JOIN account a ON a.id = i.account_id
LEFT JOIN address addr ON addr.id = i.billtoaddress_id
LEFT JOIN salesrep sr ON sr.id = i.salesrep_id
WHERE ${POSTED_WHERE}
  AND ${periodWhere("sb.closeoutdate", period)}
ORDER BY sb.closeoutdate DESC, i.invoicenumber
    `,
    opts
  );
  const rows = moneyRows(raw, ["subtotal", "cost"]);
  return pack(
    {
      id: "monthly-invoice-profit",
      title: "Closeout invoice profitability",
      period: `${periodLabel(period)} · closeout date`,
      kpis: [
        { label: "Invoices", value: rows.length },
        { label: "Subtotal", value: rows.reduce((s, r) => s + r.subtotal, 0), money: true },
      ],
      columns: ["invoice_number", "title", "customer", "salesrep", "closeout", "subtotal", "cost"],
      columnTitles: {
        invoice_number: "Invoice",
        title: "Title",
        customer: "Account",
        salesrep: "Sales rep",
        closeout: "Closeout",
        subtotal: "Subtotal",
        cost: "Cost",
      },
    },
    rows,
    { truncated, max }
  );
}

async function salesByCharge(opts) {
  const period = opts.period;
  const { rows: raw, truncated, max } = await reportQuery(
    `
SELECT invoicenumber AS invoice_number, pickupdate, charge, customer, salesrep, category, price FROM (
  SELECT
    i.invoicenumber,
    i.pickupdate,
    ch.description AS charge,
    a.title AS customer,
    sr.name AS salesrep,
    sc.name AS category,
    ROUND(COALESCE(ch.price, 0)::numeric, 2) AS price
  ${POSTED}
  JOIN account a ON a.id = i.account_id
  JOIN accounthistorydata h ON h.id = i.accounthistorydata_id AND h.recordtype::text = '1'
  JOIN jobbase parent ON parent.parentinvoice_id = i.id AND COALESCE(parent.isdeleted, false) = false
  JOIN jobbase jb ON (jb.id = parent.id OR jb.parentjob_id = parent.id) AND COALESCE(jb.isdeleted, false) = false
  JOIN charge ch ON ch.parentjob_id = jb.id AND COALESCE(ch.isdeleted, false) = false AND COALESCE(ch.price, 0) <> 0
  LEFT JOIN salesrep sr ON sr.id = i.salesrep_id
  LEFT JOIN salescategory sc ON sc.id = ch.salescategory_id
  WHERE ${POSTED_WHERE}
    AND ${periodWhere("i.pickupdate", period)}
  UNION ALL
  SELECT
    i.invoicenumber,
    i.pickupdate,
    ch.description AS charge,
    a.title AS customer,
    sr.name AS salesrep,
    sc.name AS category,
    ROUND(COALESCE(ch.price, 0)::numeric, 2) AS price
  ${POSTED}
  JOIN account a ON a.id = i.account_id
  JOIN accounthistorydata h ON h.id = i.accounthistorydata_id AND h.recordtype::text = '1'
  JOIN charge ch ON ch.parentinvoice_id = i.id AND COALESCE(ch.isdeleted, false) = false AND COALESCE(ch.price, 0) <> 0
  LEFT JOIN salesrep sr ON sr.id = i.salesrep_id
  LEFT JOIN salescategory sc ON sc.id = ch.salescategory_id
  WHERE ${POSTED_WHERE}
    AND ${periodWhere("i.pickupdate", period)}
) lines
ORDER BY pickupdate DESC, invoicenumber, charge
    `,
    opts
  );
  const rows = moneyRows(raw, ["price"]);
  return pack(
    {
      id: "sales-by-charge",
      title: "Sales by charge definition",
      period: `${periodLabel(period)} · pickup date`,
      kpis: [
        { label: "Lines", value: rows.length },
        { label: "Price $", value: rows.reduce((s, r) => s + r.price, 0), money: true },
      ],
      columns: ["invoice_number", "pickupdate", "customer", "salesrep", "category", "charge", "price"],
      columnTitles: {
        invoice_number: "Invoice",
        pickupdate: "Pickup",
        customer: "Customer",
        salesrep: "Sales rep",
        category: "Category",
        charge: "Charge",
        price: "Price",
      },
      chart: { kind: "bar", x: "charge", y: ["price"], unit: "money" },
    },
    rows,
    { truncated, max }
  );
}

async function salesMix(opts) {
  const period = opts.period;
  const { rows: raw, truncated, max } = await reportQuery(
    `
SELECT
  i.invoicenumber AS invoice_number,
  i.pickupdate,
  a.title AS customer,
  sr.name AS salesrep,
  sc.name AS category,
  ROUND(SUM(usc.amount)::numeric, 2) AS amount
${POSTED}
JOIN account a ON a.id = i.account_id
JOIN usedsalescategory usc ON usc.parentinvoice_id = i.id AND COALESCE(usc.isdeleted, false) = false
JOIN salescategory sc ON sc.id = usc.salescategory_id
LEFT JOIN salesrep sr ON sr.id = i.salesrep_id
WHERE ${POSTED_WHERE}
  AND ${periodWhere("i.pickupdate", period)}
GROUP BY i.invoicenumber, i.pickupdate, a.title, sr.name, sc.name
ORDER BY i.pickupdate DESC, i.invoicenumber, sc.name
    `,
    opts
  );
  const rows = moneyRows(raw, ["amount"]);
  return pack(
    {
      id: "sales-mix",
      title: "Sales mix by invoice",
      period: `${periodLabel(period)} · pickup date`,
      kpis: [
        { label: "Lines", value: rows.length },
        { label: "Amount", value: rows.reduce((s, r) => s + r.amount, 0), money: true },
      ],
      columns: ["invoice_number", "pickupdate", "customer", "salesrep", "category", "amount"],
      columnTitles: {
        invoice_number: "Invoice",
        pickupdate: "Pickup",
        customer: "Customer",
        salesrep: "Sales rep",
        category: "Category",
        amount: "Amount",
      },
      chart: { kind: "bar", x: "category", y: ["amount"], unit: "money" },
    },
    rows,
    { truncated, max }
  );
}

async function monthlyComparative(opts) {
  const period = opts.period;
  const { rows: raw, truncated, max } = await reportQuery(
    `
SELECT
  a.title AS customer,
  a.accountid AS customer_number,
  sr.name AS salesrep,
  EXTRACT(MONTH FROM h.posteddate)::int AS month,
  ROUND(SUM(COALESCE(h.subtotalposted, 0) - COALESCE(tax.totaltax, 0))::numeric, 2) AS amount
FROM accounthistorydata h
JOIN account a ON a.id = h.accountid AND COALESCE(a.isdeleted, false) = false AND COALESCE(a.prospect, false) = false
JOIN invoicebase i ON i.id = h.invoiceid AND COALESCE(i.isdeleted, false) = false
LEFT JOIN salesrep sr ON sr.id = a.salesrep_id
LEFT JOIN taxaccumtotal tax ON tax.id = h.totaltax_id
WHERE COALESCE(h.isdeleted, false) = false
  AND h.recordtype::text = '1'
  AND ${periodWhere("h.posteddate", period)}
GROUP BY a.title, a.accountid, sr.name, EXTRACT(MONTH FROM h.posteddate)
ORDER BY a.title, month
    `,
    opts
  );
  const rows = moneyRows(raw, ["amount"]);
  return pack(
    {
      id: "monthly-comparative",
      title: "Monthly comparative by customer",
      period: `${periodLabel(period)} · posted date`,
      kpis: [
        { label: "Rows", value: rows.length },
        { label: "Amount", value: rows.reduce((s, r) => s + r.amount, 0), money: true },
      ],
      columns: ["customer", "customer_number", "salesrep", "month", "amount"],
      columnTitles: {
        customer: "Customer",
        customer_number: "Account #",
        salesrep: "Sales rep",
        month: "Month",
        amount: "Amount",
      },
      chart: { kind: "bar", x: "month", y: ["amount"], unit: "money" },
    },
    rows,
    { truncated, max }
  );
}

async function monthlyRepComparative(opts) {
  const period = opts.period;
  const { rows: raw, truncated, max } = await reportQuery(
    `
SELECT
  COALESCE(sr.name, '(none)') AS salesrep,
  EXTRACT(MONTH FROM h.posteddate)::int AS month,
  COUNT(DISTINCT h.invoiceid)::int AS invoices,
  ROUND(SUM(COALESCE(h.subtotalposted, 0) - COALESCE(tax.totaltax, 0))::numeric, 2) AS amount
FROM accounthistorydata h
JOIN account a ON a.id = h.accountid AND COALESCE(a.isdeleted, false) = false
JOIN invoicebase i ON i.id = h.invoiceid AND COALESCE(i.isdeleted, false) = false
LEFT JOIN salesrep sr ON sr.id = a.salesrep_id
LEFT JOIN taxaccumtotal tax ON tax.id = h.totaltax_id
WHERE COALESCE(h.isdeleted, false) = false
  AND h.recordtype::text = '1'
  AND ${periodWhere("h.posteddate", period)}
GROUP BY COALESCE(sr.name, '(none)'), EXTRACT(MONTH FROM h.posteddate)
ORDER BY salesrep, month
    `,
    opts
  );
  const rows = moneyRows(raw, ["amount"]);
  return pack(
    {
      id: "monthly-rep-comparative",
      title: "Monthly comparative by sales rep",
      period: `${periodLabel(period)} · posted date`,
      kpis: [
        { label: "Rows", value: rows.length },
        { label: "Amount", value: rows.reduce((s, r) => s + r.amount, 0), money: true },
      ],
      columns: ["salesrep", "month", "invoices", "amount"],
      columnTitles: {
        salesrep: "Sales rep",
        month: "Month",
        invoices: "Invoices",
        amount: "Amount",
      },
      chart: { kind: "bar", x: "salesrep", y: ["amount"], unit: "money" },
    },
    rows,
    { truncated, max }
  );
}

async function wipAllJobs(opts) {
  const { rows, truncated, max } = await reportQuery(
    `
SELECT
  i.invoicenumber AS invoice_number,
  COALESCE(NULLIF(addr.name, ''), '') AS customer,
  i.wanteddate AS wanted,
  jb.jobindex AS job_index,
  jb.description AS job,
  loc.name AS location
${POSTED}
LEFT JOIN jobbase jb ON jb.parentinvoice_id = i.id AND COALESCE(jb.isdeleted, false) = false
LEFT JOIN productionlocations loc ON loc.id = jb.location_id
LEFT JOIN address addr ON addr.id = i.billtoaddress_id
WHERE ${POSTED_WHERE}
  AND COALESCE(i.onpendinglist, false) = true
ORDER BY i.wanteddate NULLS LAST, i.invoicenumber, jb.jobindex
    `,
    opts
  );
  return pack(
    {
      id: "wip-all-jobs",
      title: "WIP — all jobs and locations",
      period: "Currently on pending list",
      kpis: [{ label: "Rows", value: rows.length }],
      columns: ["invoice_number", "customer", "wanted", "job_index", "job", "location"],
      columnTitles: {
        invoice_number: "Invoice",
        customer: "Account",
        wanted: "Wanted",
        job_index: "Job #",
        job: "Job",
        location: "Location",
      },
    },
    rows,
    { truncated, max }
  );
}

async function wipBindery(opts) {
  const { rows, truncated, max } = await reportQuery(
    `
SELECT DISTINCT
  i.invoicenumber AS invoice_number,
  i.wanteddate AS wanted,
  COALESCE(NULLIF(addr.name, ''), '') AS customer,
  jb.description AS job,
  jb.qtyordered AS qty,
  loc.name AS location,
  ch.description AS charge,
  cmd.commandtype AS command
${POSTED}
LEFT JOIN jobbase parent ON parent.parentinvoice_id = i.id AND COALESCE(parent.isdeleted, false) = false
LEFT JOIN jobbase jb ON (jb.id = parent.id OR jb.parentjob_id = parent.id) AND COALESCE(jb.isdeleted, false) = false
LEFT JOIN address addr ON addr.id = i.billtoaddress_id
LEFT JOIN productionlocations loc ON loc.id = jb.location_id
JOIN charge ch ON ch.parentjob_id = jb.id AND COALESCE(ch.isdeleted, false) = false
JOIN chargedefinition cdef ON cdef.id = ch.chargedefinition_id
JOIN chargecategory cat ON cat.id = cdef.parent_id
JOIN chargecommand cmd ON cmd.id = cat.parent_id AND cmd.commandtype = 'BINDERY'
WHERE ${POSTED_WHERE}
  AND COALESCE(i.onpendinglist, false) = true
ORDER BY i.wanteddate NULLS LAST, i.invoicenumber
    `,
    opts
  );
  return pack(
    {
      id: "wip-bindery",
      title: "WIP — bindery schedule",
      period: "Pending jobs with a bindery charge",
      kpis: [{ label: "Rows", value: rows.length }],
      columns: ["invoice_number", "wanted", "customer", "job", "qty", "location", "charge", "command"],
      columnTitles: {
        invoice_number: "Invoice",
        wanted: "Wanted",
        customer: "Account",
        job: "Job",
        qty: "Qty",
        location: "Location",
        charge: "Charge",
        command: "Command",
      },
    },
    rows,
    { truncated, max }
  );
}

async function wipBrokered(opts) {
  const { rows, truncated, max } = await reportQuery(
    `
SELECT
  i.invoicenumber AS invoice_number,
  COALESCE(NULLIF(addr.name, ''), '') AS customer,
  i.name AS title,
  i.ordereddate AS ordered,
  i.wanteddate AS wanted,
  jb.description AS job,
  loc.name AS location
${POSTED}
JOIN jobbase jb ON jb.parentinvoice_id = i.id AND COALESCE(jb.isdeleted, false) = false AND COALESCE(jb.brokered, false) = true
LEFT JOIN address addr ON addr.id = i.billtoaddress_id
LEFT JOIN productionlocations loc ON loc.id = jb.location_id
WHERE ${POSTED_WHERE}
  AND COALESCE(i.onpendinglist, false) = true
ORDER BY i.wanteddate NULLS LAST, i.invoicenumber
    `,
    opts
  );
  return pack(
    {
      id: "wip-brokered",
      title: "WIP — brokered jobs",
      period: "Pending, job.brokered",
      kpis: [{ label: "Jobs", value: rows.length }],
      columns: ["invoice_number", "customer", "title", "ordered", "wanted", "job", "location"],
      columnTitles: {
        invoice_number: "Invoice",
        customer: "Account",
        title: "Title",
        ordered: "Ordered",
        wanted: "Wanted",
        job: "Job",
        location: "Location",
      },
    },
    rows,
    { truncated, max }
  );
}

async function wipCompleted(opts) {
  const { rows, truncated, max } = await reportQuery(
    `
SELECT
  i.invoicenumber AS invoice_number,
  COALESCE(NULLIF(addr.name, ''), '') AS customer,
  i.name AS title,
  i.ordereddate AS ordered,
  i.wanteddate AS wanted
${POSTED}
LEFT JOIN address addr ON addr.id = i.billtoaddress_id
WHERE ${POSTED_WHERE}
  AND COALESCE(i.onpendinglist, false) = true
  AND COALESCE(i.completed, false) = true
ORDER BY i.wanteddate NULLS LAST, i.invoicenumber
    `,
    opts
  );
  return pack(
    {
      id: "wip-completed",
      title: "WIP — completed",
      period: "Pending and marked completed",
      kpis: [{ label: "Invoices", value: rows.length }],
      columns: ["invoice_number", "customer", "title", "ordered", "wanted"],
      columnTitles: {
        invoice_number: "Invoice",
        customer: "Account",
        title: "Title",
        ordered: "Ordered",
        wanted: "Wanted",
      },
    },
    rows,
    { truncated, max }
  );
}

async function wipDueWeek(opts) {
  const period = opts.period;
  const { rows, truncated, max } = await reportQuery(
    `
SELECT
  i.invoicenumber AS invoice_number,
  COALESCE(NULLIF(addr.name, ''), '') AS customer,
  i.name AS title,
  i.ordereddate AS ordered,
  i.wanteddate AS wanted,
  loc.name AS location
${POSTED}
LEFT JOIN address addr ON addr.id = i.billtoaddress_id
LEFT JOIN productionlocations loc ON loc.id = i.documentlocation_id
WHERE ${POSTED_WHERE}
  AND COALESCE(i.onpendinglist, false) = true
  AND ${periodWhere("i.wanteddate", period)}
ORDER BY i.wanteddate, i.invoicenumber
    `,
    opts
  );
  return pack(
    {
      id: "wip-due-week",
      title: "WIP — due in range",
      period: `${periodLabel(period)} · wanted date`,
      kpis: [{ label: "Invoices", value: rows.length }],
      columns: ["invoice_number", "customer", "title", "ordered", "wanted", "location"],
      columnTitles: {
        invoice_number: "Invoice",
        customer: "Account",
        title: "Title",
        ordered: "Ordered",
        wanted: "Wanted",
        location: "Location",
      },
    },
    rows,
    { truncated, max }
  );
}

async function wipByDueDate(opts) {
  const { rows, truncated, max } = await reportQuery(
    `
SELECT
  i.invoicenumber AS invoice_number,
  COALESCE(NULLIF(addr.name, ''), '') AS customer,
  i.name AS title,
  i.ordereddate AS ordered,
  i.wanteddate AS wanted
${POSTED}
LEFT JOIN address addr ON addr.id = i.billtoaddress_id
WHERE ${POSTED_WHERE}
  AND COALESCE(i.onpendinglist, false) = true
ORDER BY i.wanteddate NULLS LAST, i.invoicenumber
    `,
    opts
  );
  return pack(
    {
      id: "wip-by-due-date",
      title: "WIP — by due date",
      period: "Currently on pending list",
      kpis: [{ label: "Invoices", value: rows.length }],
      columns: ["invoice_number", "customer", "title", "ordered", "wanted"],
      columnTitles: {
        invoice_number: "Invoice",
        customer: "Account",
        title: "Title",
        ordered: "Ordered",
        wanted: "Wanted",
      },
    },
    rows,
    { truncated, max }
  );
}

async function wipJobDetail(opts) {
  const { rows, truncated, max } = await reportQuery(
    `
SELECT
  i.invoicenumber AS invoice_number,
  COALESCE(NULLIF(addr.name, ''), '') AS customer,
  i.wanteddate AS wanted,
  jb.description AS job,
  jb.qtyordered AS qty,
  sz.name AS finish_size,
  loc.name AS location,
  press.name AS press,
  copier.name AS copier,
  ppm.estimator
${POSTED}
LEFT JOIN jobbase parent ON parent.parentinvoice_id = i.id AND COALESCE(parent.isdeleted, false) = false
LEFT JOIN jobbase jb ON (jb.id = parent.id OR jb.parentjob_id = parent.id) AND COALESCE(jb.isdeleted, false) = false
LEFT JOIN address addr ON addr.id = i.billtoaddress_id
LEFT JOIN dimensioninstance sz ON sz.id = jb.finishsize_id
LEFT JOIN productionlocations loc ON loc.id = jb.location_id
LEFT JOIN pressdefinition press ON press.id = jb.pricingpress_id
LEFT JOIN copierdefinition copier ON copier.id = jb.pricingcopier_id
LEFT JOIN preferencespricingmethod ppm ON ppm.id = jb.pricingmethod_id
WHERE ${POSTED_WHERE}
  AND COALESCE(i.onpendinglist, false) = true
  AND jb.id IS NOT NULL
ORDER BY i.wanteddate NULLS LAST, i.invoicenumber, jb.jobindex
    `,
    opts
  );
  return pack(
    {
      id: "wip-job-detail",
      title: "WIP — job detail",
      period: "Pending jobs",
      kpis: [{ label: "Jobs", value: rows.length }],
      columns: [
        "invoice_number",
        "customer",
        "wanted",
        "job",
        "qty",
        "finish_size",
        "location",
        "press",
        "copier",
        "estimator",
      ],
      columnTitles: {
        invoice_number: "Invoice",
        customer: "Account",
        wanted: "Wanted",
        job: "Job",
        qty: "Qty",
        finish_size: "Finish size",
        location: "Location",
        press: "Press",
        copier: "Copier",
        estimator: "Estimator",
      },
    },
    rows,
    { truncated, max }
  );
}

async function wipPressDetail(opts) {
  const { rows, truncated, max } = await reportQuery(
    `
SELECT
  i.invoicenumber AS invoice_number,
  COALESCE(NULLIF(addr.name, ''), '') AS customer,
  i.wanteddate AS wanted,
  jb.description AS job,
  jb.qtyordered AS qty,
  sz.name AS finish_size,
  loc.name AS location,
  press.name AS press,
  copier.name AS copier,
  ppm.estimator
${POSTED}
LEFT JOIN jobbase parent ON parent.parentinvoice_id = i.id AND COALESCE(parent.isdeleted, false) = false
LEFT JOIN jobbase jb ON (jb.id = parent.id OR jb.parentjob_id = parent.id) AND COALESCE(jb.isdeleted, false) = false
LEFT JOIN address addr ON addr.id = i.billtoaddress_id
LEFT JOIN dimensioninstance sz ON sz.id = jb.finishsize_id
LEFT JOIN productionlocations loc ON loc.id = jb.location_id
LEFT JOIN pressdefinition press ON press.id = jb.pricingpress_id
LEFT JOIN copierdefinition copier ON copier.id = jb.pricingcopier_id
LEFT JOIN preferencespricingmethod ppm ON ppm.id = jb.pricingmethod_id
WHERE ${POSTED_WHERE}
  AND COALESCE(i.onpendinglist, false) = true
  AND COALESCE(jb.isdeleted, false) = false
  AND jb.id IS NOT NULL
ORDER BY i.wanteddate NULLS LAST, i.invoicenumber, jb.jobindex
    `,
    opts
  );
  return pack(
    {
      id: "wip-press-detail",
      title: "WIP — job press detail",
      period: "Pending jobs",
      kpis: [{ label: "Jobs", value: rows.length }],
      columns: [
        "invoice_number",
        "customer",
        "wanted",
        "job",
        "qty",
        "finish_size",
        "location",
        "press",
        "copier",
        "estimator",
      ],
      columnTitles: {
        invoice_number: "Invoice",
        customer: "Account",
        wanted: "Wanted",
        job: "Job",
        qty: "Qty",
        finish_size: "Finish size",
        location: "Location",
        press: "Press",
        copier: "Copier",
        estimator: "Estimator",
      },
    },
    rows,
    { truncated, max }
  );
}

async function weeklyJobSchedule(opts) {
  const { rows, truncated, max } = await reportQuery(
    `
SELECT
  i.invoicenumber AS invoice_number,
  COALESCE(NULLIF(addr.name, ''), '') AS customer,
  i.name AS title,
  i.wanteddate AS wanted
${POSTED}
LEFT JOIN address addr ON addr.id = i.billtoaddress_id
WHERE ${POSTED_WHERE}
  AND COALESCE(i.onpendinglist, false) = true
  AND COALESCE(i.completed, false) = false
ORDER BY i.wanteddate NULLS LAST, i.invoicenumber
    `,
    opts
  );
  return pack(
    {
      id: "weekly-job-schedule",
      title: "Weekly job schedule",
      period: "Pending, not completed",
      kpis: [{ label: "Invoices", value: rows.length }],
      columns: ["invoice_number", "customer", "title", "wanted"],
      columnTitles: {
        invoice_number: "Invoice",
        customer: "Account",
        title: "Title",
        wanted: "Wanted",
      },
    },
    rows,
    { truncated, max }
  );
}

const RUNNERS = {
  "est-win-loss-takenby": estimatesWinLossTakenBy,
  "est-win-loss-products": estimatesWinLossProducts,
  "profit-jobs": profitJobs,
  "invoice-profitability": invoiceProfitability,
  "monthly-invoice-profit": monthlyInvoiceProfit,
  "sales-by-charge": salesByCharge,
  "sales-mix": salesMix,
  "monthly-comparative": monthlyComparative,
  "monthly-rep-comparative": monthlyRepComparative,
  "wip-all-jobs": wipAllJobs,
  "wip-bindery": wipBindery,
  "wip-brokered": wipBrokered,
  "wip-completed": wipCompleted,
  "wip-due-week": wipDueWeek,
  "wip-by-due-date": wipByDueDate,
  "wip-job-detail": wipJobDetail,
  "wip-press-detail": wipPressDetail,
  "weekly-job-schedule": weeklyJobSchedule,
};
