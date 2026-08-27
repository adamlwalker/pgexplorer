import { reportQuery, periodWhere, periodLabel } from "./reportQuery.js";

const POSTED = `
FROM invoicebase i
JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false
`;
const POSTED_WHERE = `
  COALESCE(i.voided, false) = false
  AND COALESCE(i.isdeleted, false) = false
`;

export const SHOP_REPORTS = [
  {
    id: "overdue-pending",
    name: "Overdue pending",
    description: "Posted invoices still on the pending list whose wanted date has passed.",
  },
  {
    id: "press-schedule",
    name: "Press schedule",
    description: "Open pending jobs that have a press assigned (shop press schedule).",
  },
  {
    id: "stock-schedule",
    name: "Stock schedule",
    description: "Open pending jobs with a stock assigned — paper to pull.",
  },
  {
    id: "pending-by-category",
    name: "Pending by category",
    description: "Pending invoices broken out by sales category amount.",
  },
  {
    id: "pending-deposits",
    name: "Pending deposits",
    description: "Deposits sitting on invoices that are still on the pending list.",
  },
  {
    id: "new-customers",
    name: "New customers",
    description: "Accounts created in the date range, excluding walk-ins and prospects.",
    period: true,
  },
  {
    id: "sales-by-rep",
    name: "Sales by sales rep",
    description: "Posted invoice totals in the date range, grouped by sales rep (pickup date).",
    period: true,
  },
];

export async function runShopReport(id, opts = {}) {
  if (id === "overdue-pending") return overduePending(opts);
  if (id === "press-schedule") return pressSchedule(opts);
  if (id === "stock-schedule") return stockSchedule(opts);
  if (id === "pending-by-category") return pendingByCategory(opts);
  if (id === "pending-deposits") return pendingDeposits(opts);
  if (id === "new-customers") return newCustomers(opts);
  if (id === "sales-by-rep") return salesByRep(opts);
  return null;
}

function moneyRows(rows, fields) {
  return rows.map((r) => {
    const out = { ...r };
    for (const f of fields) out[f] = Number(out[f]) || 0;
    return out;
  });
}

async function overduePending(opts = {}) {
  const { rows: raw, truncated, max } = await reportQuery(`
    SELECT
      i.invoicenumber AS invoice_number,
      COALESCE(NULLIF(addr.name, ''), a.title) AS customer,
      i.name AS description,
      i.ordereddate AS ordered,
      i.wanteddate AS wanted,
      sr.name AS salesrep,
      loc.name AS location,
      CASE WHEN COALESCE(i.completed, false) THEN '*' ELSE '' END AS done,
      ROUND(COALESCE(i.grandtotal, 0)::numeric, 2) AS total
    ${POSTED}
    LEFT JOIN address addr ON addr.id = i.billtoaddress_id
    LEFT JOIN account a ON a.id = i.account_id
    LEFT JOIN salesrep sr ON sr.id = i.salesrep_id
    LEFT JOIN productionlocations loc ON loc.id = i.documentlocation_id
    WHERE ${POSTED_WHERE}
      AND COALESCE(i.onpendinglist, false) = true
      AND i.wanteddate IS NOT NULL
      AND i.wanteddate::date < CURRENT_DATE
    ORDER BY i.wanteddate, i.invoicenumber
  `, opts);
  const rows = moneyRows(raw, ["total"]);
  const total = rows.reduce((s, r) => s + r.total, 0);
  return {
    id: "overdue-pending",
    title: "Overdue pending invoices",
    period: "Wanted date before today",
    truncated: Boolean(truncated),
    summary: `${rows.length} pending invoices past their wanted date.${truncated ? ` First ${max} shown.` : ""}`,
    kpis: [
      { label: "Invoices", value: rows.length },
      { label: "Total", value: total, money: true },
    ],
    columns: ["invoice_number", "customer", "description", "ordered", "wanted", "salesrep", "location", "done", "total"],
    columnTitles: {
      invoice_number: "Invoice",
      customer: "Account",
      description: "Description",
      ordered: "Ordered",
      wanted: "Wanted",
      salesrep: "Sales Rep",
      location: "Location",
      done: "Done",
      total: "Total",
    },
    rows,
    chart: { kind: "bar", x: "salesrep", y: ["total"], unit: "money" },
  };
}

async function pressSchedule(opts = {}) {
  const { rows: raw, truncated, max } = await reportQuery(`
    SELECT
      i.invoicenumber AS invoice_number,
      COALESCE(NULLIF(addr.name, ''), '') AS customer,
      i.wanteddate AS wanted,
      COALESCE(i.readytopickup, false) AS ready,
      jb.description AS job,
      jb.qtyordered AS qty,
      press.name AS press,
      ppm.estimator,
      ROUND(COALESCE(pr.bindprice, 0)::numeric, 2) AS bind_price,
      ROUND(COALESCE(pr.prepprice, 0)::numeric, 2) AS prep_price
    ${POSTED}
    LEFT JOIN jobbase parentjob ON parentjob.parentinvoice_id = i.id AND COALESCE(parentjob.isdeleted, false) = false
    LEFT JOIN jobbase jb ON (jb.id = parentjob.id OR jb.parentjob_id = parentjob.id)
      AND COALESCE(jb.isdeleted, false) = false
    LEFT JOIN pressdefinition press ON press.id = jb.pricingpress_id
    LEFT JOIN preferencespricingmethod ppm ON ppm.id = jb.pricingmethod_id
    LEFT JOIN address addr ON addr.id = i.billtoaddress_id
    LEFT JOIN pricingrecord pr ON pr.id = jb.pricingrecord_id
    WHERE ${POSTED_WHERE}
      AND COALESCE(i.onpendinglist, false) = true
      AND COALESCE(i.completed, false) = false
      AND parentjob.pricingpressdefinition_id IS NOT NULL
      AND jb.id IS NOT NULL
    ORDER BY i.wanteddate, i.invoicenumber, jb.jobindex
  `, opts);
  return {
    id: "press-schedule",
    title: "Press schedule",
    period: "Pending, not completed, press assigned",
    truncated: Boolean(truncated),
    summary: `${raw.length} open press jobs on the pending list.${truncated ? ` First ${max} shown.` : ""}`,
    kpis: [{ label: "Jobs", value: raw.length }],
    columns: ["invoice_number", "customer", "wanted", "ready", "job", "qty", "press", "estimator", "bind_price", "prep_price"],
    columnTitles: {
      invoice_number: "Invoice",
      customer: "Account",
      wanted: "Wanted",
      ready: "Ready",
      job: "Job",
      qty: "Qty",
      press: "Press",
      estimator: "Estimator",
      bind_price: "Bindery $",
      prep_price: "Prepress $",
    },
    rows: moneyRows(raw, ["bind_price", "prep_price"]),
  };
}

async function stockSchedule(opts = {}) {
  const { rows: raw, truncated, max } = await reportQuery(`
    SELECT
      i.invoicenumber AS invoice_number,
      COALESCE(NULLIF(addr.name, ''), '') AS customer,
      i.wanteddate AS wanted,
      jb.description AS job,
      jb.qtyordered AS qty,
      stock.name AS stock,
      parent_size.name AS parent_size,
      ppm.estimator,
      ROUND(COALESCE(pr.bindprice, 0)::numeric, 2) AS bind_price,
      ROUND(COALESCE(pr.prepprice, 0)::numeric, 2) AS prep_price
    ${POSTED}
    LEFT JOIN jobbase parentjob ON parentjob.parentinvoice_id = i.id AND COALESCE(parentjob.isdeleted, false) = false
    LEFT JOIN jobbase jb ON (jb.id = parentjob.id OR jb.parentjob_id = parentjob.id)
      AND COALESCE(jb.isdeleted, false) = false
    JOIN stockdefinition stock ON stock.id = jb.stock_id AND COALESCE(stock.isdeleted, false) = false
    LEFT JOIN preferencespricingmethod ppm ON ppm.id = jb.pricingmethod_id
    LEFT JOIN address addr ON addr.id = i.billtoaddress_id
    LEFT JOIN pricingrecord pr ON pr.id = jb.pricingrecord_id
    LEFT JOIN dimensioninstance parent_size ON parent_size.id = jb.parentsize_id
    WHERE ${POSTED_WHERE}
      AND COALESCE(i.onpendinglist, false) = true
      AND COALESCE(i.completed, false) = false
    ORDER BY i.wanteddate, i.invoicenumber, jb.jobindex
  `, opts);
  return {
    id: "stock-schedule",
    title: "Stock schedule",
    period: "Pending, not completed, stock assigned",
    truncated: Boolean(truncated),
    summary: `${raw.length} open jobs that need stock pulled.${truncated ? ` First ${max} shown.` : ""}`,
    kpis: [{ label: "Jobs", value: raw.length }],
    columns: ["invoice_number", "customer", "wanted", "job", "qty", "stock", "parent_size", "estimator", "bind_price", "prep_price"],
    columnTitles: {
      invoice_number: "Invoice",
      customer: "Account",
      wanted: "Wanted",
      job: "Job",
      qty: "Qty",
      stock: "Stock",
      parent_size: "Parent size",
      estimator: "Estimator",
      bind_price: "Bindery $",
      prep_price: "Prepress $",
    },
    rows: moneyRows(raw, ["bind_price", "prep_price"]),
  };
}

async function pendingByCategory(opts = {}) {
  const { rows: raw, truncated, max } = await reportQuery(`
    SELECT
      a.title AS customer,
      i.invoicenumber AS invoice_number,
      i.name AS description,
      sr.name AS salesrep,
      sc.name AS category,
      ROUND(SUM(usc.amount)::numeric, 2) AS amount
    ${POSTED}
    JOIN account a ON a.id = i.account_id AND COALESCE(a.isdeleted, false) = false
    JOIN usedsalescategory usc ON usc.parentinvoice_id = i.id AND COALESCE(usc.isdeleted, false) = false
    JOIN salescategory sc ON sc.id = usc.salescategory_id
    LEFT JOIN salesrep sr ON sr.id = i.salesrep_id
    WHERE ${POSTED_WHERE}
      AND COALESCE(i.onpendinglist, false) = true
    GROUP BY a.title, i.invoicenumber, i.name, sr.name, sc.name
    ORDER BY a.title, i.invoicenumber, sc.name
  `, opts);
  const rows = moneyRows(raw, ["amount"]);
  return {
    id: "pending-by-category",
    title: "Pending by sales category",
    period: "Currently on pending list",
    truncated: Boolean(truncated),
    summary: `${rows.length} category lines on pending invoices.${truncated ? ` First ${max} shown.` : ""}`,
    kpis: [
      { label: "Lines", value: rows.length },
      { label: "Amount", value: rows.reduce((s, r) => s + r.amount, 0), money: true },
    ],
    columns: ["customer", "invoice_number", "description", "salesrep", "category", "amount"],
    columnTitles: {
      customer: "Customer",
      invoice_number: "Invoice",
      description: "Description",
      salesrep: "Sales Rep",
      category: "Category",
      amount: "Amount",
    },
    rows,
    chart: { kind: "bar", x: "category", y: ["amount"], unit: "money" },
  };
}

async function pendingDeposits(opts = {}) {
  const { rows: raw, truncated, max } = await reportQuery(`
    SELECT
      CASE WHEN a.accountid = '1' OR COALESCE(a.title, '') = '' THEN '<<< Walk-In >>>' ELSE a.title END AS customer,
      i.invoicenumber AS invoice_number,
      i.ordereddate AS ordered,
      ROUND(COALESCE(i.amountdue, 0)::numeric, 2) AS amount_due,
      ROUND(COALESCE(i.grandtotal, 0)::numeric, 2) AS grandtotal,
      d.depositnumber AS deposit_no,
      ROUND(COALESCE(d.amount, 0)::numeric, 2) AS deposit_amount,
      d.date AS deposit_date,
      dt.name AS deposit_type,
      d.referencenumber AS reference
    ${POSTED}
    JOIN depositentry d ON d.parentinvoice_id = i.id AND COALESCE(d.isdeleted, false) = false
    JOIN deposittype dt ON dt.id = d.type_id
    JOIN account a ON a.id = i.account_id
    WHERE ${POSTED_WHERE}
      AND COALESCE(i.onpendinglist, false) = true
      AND COALESCE(d.amount, 0) <> 0
    ORDER BY i.invoicenumber, d.depositnumber
  `, opts);
  const rows = moneyRows(raw, ["amount_due", "grandtotal", "deposit_amount"]);
  return {
    id: "pending-deposits",
    title: "Deposits on pending invoices",
    period: "Currently on pending list",
    truncated: Boolean(truncated),
    summary: `${rows.length} deposit lines on pending tickets.${truncated ? ` First ${max} shown.` : ""}`,
    kpis: [
      { label: "Deposits", value: rows.length },
      { label: "Deposit $", value: rows.reduce((s, r) => s + r.deposit_amount, 0), money: true },
    ],
    columns: [
      "customer",
      "invoice_number",
      "ordered",
      "amount_due",
      "grandtotal",
      "deposit_no",
      "deposit_amount",
      "deposit_date",
      "deposit_type",
      "reference",
    ],
    columnTitles: {
      customer: "Customer",
      invoice_number: "Invoice",
      ordered: "Ordered",
      amount_due: "Amount due",
      grandtotal: "Total",
      deposit_no: "Deposit #",
      deposit_amount: "Deposit $",
      deposit_date: "Deposit date",
      deposit_type: "Type",
      reference: "Reference",
    },
    rows,
  };
}

async function newCustomers(opts = {}) {
  const period = opts.period;
  const { rows, truncated, max } = await reportQuery(`
    SELECT
      a.title AS customer,
      a.accountid AS customer_number,
      a.accountcreateddate AS created,
      sr.name AS salesrep,
      addr.street1,
      addr.city,
      addr.state,
      addr.zip,
      COALESCE(NULLIF(addr.phone, ''), a.phonemain) AS phone,
      addr.email
    FROM account a
    LEFT JOIN salesrep sr ON sr.id = a.salesrep_id
    LEFT JOIN address addr ON addr.id = a.billtoaddress_id
    WHERE COALESCE(a.isdeleted, false) = false
      AND COALESCE(a.walkin, false) = false
      AND COALESCE(a.prospect, false) = false
      AND ${periodWhere("a.accountcreateddate", period)}
    ORDER BY a.accountcreateddate DESC, a.title
  `, opts);
  return {
    id: "new-customers",
    title: "New customers",
    period: `${periodLabel(period)} · account created`,
    truncated: Boolean(truncated),
    summary: `${rows.length} new accounts (${periodLabel(period).toLowerCase()}; walk-ins and prospects excluded).${truncated ? ` First ${max} shown.` : ""}`,
    kpis: [{ label: "Accounts", value: rows.length }],
    columns: ["customer", "customer_number", "created", "salesrep", "street1", "city", "state", "zip", "phone", "email"],
    columnTitles: {
      customer: "Customer",
      customer_number: "Account #",
      created: "Created",
      salesrep: "Sales Rep",
      street1: "Street",
      city: "City",
      state: "State",
      zip: "Zip",
      phone: "Phone",
      email: "Email",
    },
    rows,
  };
}

async function salesByRep(opts = {}) {
  const period = opts.period;
  const { rows: raw, truncated, max } = await reportQuery(`
    SELECT
      COALESCE(sr.name, '(none)') AS salesrep,
      COUNT(*)::int AS invoices,
      ROUND(SUM(i.subtotal)::numeric, 2) AS subtotal,
      ROUND(SUM(i.grandtotal)::numeric, 2) AS grandtotal
    ${POSTED}
    LEFT JOIN salesrep sr ON sr.id = i.salesrep_id
    WHERE ${POSTED_WHERE}
      AND ${periodWhere("i.pickupdate", period)}
    GROUP BY COALESCE(sr.name, '(none)')
    ORDER BY SUM(i.grandtotal) DESC
  `, opts);
  const rows = moneyRows(raw, ["subtotal", "grandtotal"]);
  return {
    id: "sales-by-rep",
    title: "Sales by sales rep",
    period: `${periodLabel(period)} · pickup date`,
    truncated: Boolean(truncated),
    summary: `${rows.reduce((s, r) => s + Number(r.invoices || 0), 0)} invoices across ${rows.length} sales reps.`,
    kpis: [
      { label: "Reps", value: rows.length },
      { label: "Grand total", value: rows.reduce((s, r) => s + r.grandtotal, 0), money: true },
    ],
    columns: ["salesrep", "invoices", "subtotal", "grandtotal"],
    columnTitles: {
      salesrep: "Sales Rep",
      invoices: "Invoices",
      subtotal: "Subtotal",
      grandtotal: "Grand total",
    },
    rows,
    chart: { kind: "bar", x: "salesrep", y: ["grandtotal"], unit: "money" },
  };
}
