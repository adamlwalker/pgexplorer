/**
 * Deterministic SQL for common shop questions. Small models (phi4) stay
 * on the fallback path; these patterns do not go through the LLM.
 */

export function compileIntent(question, mapping) {
  const plan = compileIntentRaw(question, mapping);
  return applyNameClauses(plan, question);
}

function compileIntentRaw(question, mapping) {
  if (!mapping?.entities?.invoice || !mapping?.entities?.customer) return null;
  const q = normalize(question);

  const amount = firstNumber(q, /\$?\s*(\d{2,6}(?:\.\d+)?)/);
  const days =
    firstNumber(q, /(?:past|last|previous)\s+(\d{1,3})\s+days?/) ??
    (/\b30\s+days?\b/.test(q) ? 30 : null);

  const last = parseLastN(q);
  const lastPlan = lastNIntent(mapping, last, q);
  if (lastPlan) return lastPlan;

  const wantsCustomers = /\bcustomers?\b|\baccounts?\b|\bclients?\b/.test(q);
  const wantsInvoices = /\binvoices?\b|\bpurchases?\b/.test(q);
  const spendThresh = /\bspent\b|\bspend\b|\bspending\b/.test(q) && amount && days;

  if (wantsCustomers && wantsInvoices && spendThresh) {
    return highSpendersWithInvoices(mapping, amount, days);
  }

  const wantsChart = /\bchart\b|\bplot\b|\btrend/.test(q) || /\blines?\b/.test(q);
  const mentionsPostage = /\bpostage\b/.test(q);
  const mentionsOutside = /\boutside\b/.test(q);
  const mentionsMonthly = /\bmonthly\b|\b12\s+months?\b|\blast year\b|\bmonths\b/.test(q);

  if ((wantsChart || mentionsMonthly) && mentionsPostage && mentionsOutside) {
    const months = firstNumber(q, /(\d{1,2})\s+months?/) || 12;
    return monthlyThreeLine(mapping, months);
  }

  if (/\boverdue\b/.test(q) && !/\b90\b/.test(q) && !/\bbalance\b/.test(q)) {
    return overduePendingIntent();
  }

  if (/\b(90[-\s]?day|past[-\s]?due|aging)\b/.test(q)) {
    return pastDue90(mapping);
  }

  if (/\bpress schedule\b|\bpress jobs?\b/.test(q)) {
    return pressScheduleIntent();
  }
  if (/\bstock schedule\b|\bpaper to pull\b|\bstock to pull\b/.test(q)) {
    return stockScheduleIntent();
  }
  if (/\bnew customers?\b/.test(q)) {
    return newCustomersIntent();
  }
  if (/\bdeposit/.test(q) && /\bpending\b/.test(q)) {
    return pendingDepositsIntent();
  }
  if (/\bsales by (sales ?)?rep/.test(q)) {
    return salesByRepIntent();
  }

  if (/\b(taken\s*by|counter\s*[123]?)\b/.test(q) && /\b(invoice|hour|today|last|past)\b/.test(q)) {
    const hours = firstNumber(q, /(\d{1,3})\s+hours?/) || (/\btoday\b/.test(q) ? 24 : 24);
    return counterInvoices(mapping, hours);
  }

  const wantsContacts =
    /\bcontacts?\b|\bcontact names?\b|\bpeople\b|\baddresses?\b|\bstreet\b|\bphone\b|\bemail\b|\bdirectory\b/.test(q);

  if (
    (/\btop\s+\d+\s+customers?\b/.test(q) ||
      (/\b(top|biggest|highest)\b/.test(q) && wantsCustomers && /\b(spend|spent|sales)\b/.test(q))) &&
    !spendThresh &&
    !isNonSalesEntity(q)
  ) {
    const n = firstNumber(q, /\btop\s+(\d{1,3})\b/) || 10;
    if (wantsContacts) return topCustomersWithContacts(mapping, n, q);
    return topCustomers(mapping, n, q);
  }

  if (/\b(sales|spend|spending).*\bcategor/.test(q) || /\bcategor(?:y|ies).*\b(sales|spend)/.test(q)) {
    return salesByCategory(mapping, q);
  }

  if (/\bpending\s+list\b|\bonpendinglist\b|\bon the pending list\b/.test(q)) {
    return pendingListIntent();
  }

  if (/\b(open|outstanding|pending|active)\s+(estimates?|quotes?)\b/.test(q) ||
    /\b(estimates?|quotes?)\s+(that are )?(open|outstanding|pending)\b/.test(q)) {
    return openEstimates(mapping);
  }

  if (/\b(unpaid|outstanding)\s+invoices?\b/.test(q) || /\binvoices?\s+with\s+amount\s+due\b/.test(q)) {
    return unpaidInvoices(mapping);
  }

  if (/\b(recent|latest|last)\s+(\d+\s+)?invoices?\b/.test(q) && !spendThresh) {
    const n = firstNumber(q, /\b(?:recent|latest|last)\s+(\d{1,3})\s+invoices?\b/) || 25;
    return recentInvoices(mapping, n);
  }

  if ((wantsChart || mentionsMonthly) && /\bsales\b/.test(q) && !mentionsPostage) {
    const months = firstNumber(q, /(\d{1,2})\s+months?/) || 12;
    return monthlySales(mapping, months);
  }

  return null;
}

function normalize(q) {
  return String(q || "")
    .toLowerCase()
    .replace(/[?!.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const NAME_SKIP = new Set(
  `
  postage tax estimates estimate invoices invoice customers customer accounts account
  clients client balance sales jobs job name names past due day days year month week
  the a an and or of to in on for with from that this have has what which who show list
`.trim().split(/\s+/)
);

function escapeLike(token) {
  return String(token)
    .replace(/'/g, "''")
    .replace(/[%_]/g, "")
    .slice(0, 40);
}

function takeNames(chunk) {
  return String(chunk || "")
    .replace(/\b(?:in the .{0,40}name|from (?:the )?results?)\b/gi, " ")
    .split(/\s*(?:,|\/|\bor\b|\band\b)\s*/i)
    .map((p) => p.replace(/[^a-z0-9&.'-]+/g, " ").trim())
    .filter((p) => p.length >= 3 && !NAME_SKIP.has(p) && !/^\d+$/.test(p));
}

export function parseNameClauses(question) {
  const q = normalize(question);
  const exclude = [];
  const include = [];
  const push = (arr, chunk) => {
    for (const n of takeNames(chunk)) if (!arr.includes(n)) arr.push(n);
  };

  const excludeRe =
    /\b(?:not including|not counting|excluding|except(?: for)?|other than|without)\s+(.+?)(?=\s+(?:what|which|who|show|list|that|with a|\bwith\b|have |has )|$)/gi;
  let m;
  while ((m = excludeRe.exec(q))) push(exclude, m[1]);

  const dontHaveRe =
    /\b(?:don'?t|do not|does not)\s+have\s+(.+?)(?:\s+in the .{0,40}name)?(?=\s*$|\s+that\b)/gi;
  while ((m = dontHaveRe.exec(q))) push(exclude, m[1]);

  const namedRe = /\b(?:named|called|for customer|for account)\s+([a-z0-9&.'-]{3,40})/gi;
  while ((m = namedRe.exec(q))) push(include, m[1]);

  return { exclude, include };
}

function detectCustomerField(sql) {
  if (/\bas customer\b/i.test(sql)) return "customer";
  if (/\bas account\b/i.test(sql)) return "account";
  return null;
}

export function applyNameClauses(plan, question) {
  if (!plan?.sql) return plan;
  const { exclude, include } = parseNameClauses(question);
  if (!exclude.length && !include.length) return plan;

  const field = detectCustomerField(plan.sql);
  if (!field) return null;

  const conds = [];
  for (const t of exclude) {
    conds.push(`LOWER(COALESCE(CAST(_nf.${field} AS text), '')) NOT LIKE '%${escapeLike(t)}%'`);
  }
  for (const t of include) {
    conds.push(`LOWER(COALESCE(CAST(_nf.${field} AS text), '')) LIKE '%${escapeLike(t)}%'`);
  }
  plan.sql = `SELECT * FROM (\n${plan.sql}\n) _nf WHERE ${conds.join(" AND ")}`;
  if (exclude.length) plan.title = `${plan.title || "Result"} (excluding ${exclude.join(", ")})`;
  if (include.length) plan.title = `${plan.title || "Result"} (matching ${include.join(", ")})`;
  return plan;
}

function isNonSalesEntity(q) {
  return (
    /\bapimessages?\b|\bapi\s*messages?\b|\bapi\s*logs?\b|\bapi\s*calls?\b|\bapi\s*requests?\b/.test(q) ||
    /\bjournals?\b|\bjournal entries\b/.test(q) ||
    /\bdeposits?\b/.test(q) ||
    /\b(user)?events?\b|\blogs?\b/.test(q)
  );
}

function parseLastN(q) {
  const m = String(q).match(/\b(?:last|latest|recent)\s+(\d{1,3})\s+([a-z][a-z0-9_ ]+?)\s*$/);
  if (!m) return null;
  const noun = m[2].trim();
  if (/^(days?|weeks?|months?|years?|hours?)$/.test(noun)) return null;
  const n = Math.min(200, Math.max(1, Number(m[1])));
  return { n, noun };
}

function lastNIntent(mapping, last, q) {
  const noun = last?.noun || "";
  const n = last?.n;
  if (/\bapimessages?\b|\bapi\s*messages?\b|\bapi\s*logs?\b|\bapi\s*calls?\b|\bapi\s*requests?\b/.test(q) || /api\s*messages?/.test(noun) || /^apimessages?$/.test(noun.replace(/\s+/g, ""))) {
    return apiMessagesIntent(n || firstNumber(q, /\b(\d{1,3})\b/) || 25);
  }
  if (last && (/journals?/.test(noun) || /journal entries/.test(noun))) return recentJournalsIntent(n);
  if (last && /^deposits?$/.test(noun)) return recentDepositsIntent(n);
  if (last && /^jobs?$/.test(noun)) return recentJobsIntent(n);
  if (last && /^(invoices?|purchases?)$/.test(noun)) return recentInvoices(mapping, n);
  if (last && /^(estimates?|quotes?)$/.test(noun)) return recentEstimatesIntent(mapping, n);
  if (last && /^(customers?|accounts?|clients?)$/.test(noun) && !/\b(spend|spent|sales|top)\b/.test(q)) {
    return recentCustomersIntent(n);
  }
  return null;
}

function apiMessagesIntent(n) {
  const sql = `
SELECT
  id,
  created,
  reqmethod AS method,
  url,
  messageid AS message_id,
  isretry AS is_retry,
  retrycount AS retry_count,
  retrystatus AS retry_status,
  LEFT(COALESCE(reqpayload, ''), 240) AS request,
  LEFT(COALESCE(resppayload, ''), 240) AS response
FROM apimessages
ORDER BY created DESC NULLS LAST, id DESC
LIMIT ${n}
`.trim();
  return {
    sql,
    title: `Last ${n} API messages`,
    insightHint: "PrintSmith REST log (apimessages). Newest first. Payloads truncated.",
    chart: null,
    source: "mapping-intent",
  };
}

function recentJournalsIntent(n) {
  const sql = `
SELECT
  j.id,
  j.name,
  j.description,
  j.referencenumber AS reference,
  ROUND(COALESCE(j.total, 0)::numeric, 2) AS total,
  a.title AS customer,
  j.username
FROM journal j
LEFT JOIN account a ON a.id = j.account_id
WHERE COALESCE(j.isdeleted, false) = false
ORDER BY j.id DESC
LIMIT ${n}
`.trim();
  return {
    sql,
    title: `Last ${n} journal entries`,
    insightHint: "journal table, newest id first — not customer spend.",
    chart: null,
    source: "mapping-intent",
  };
}

function recentDepositsIntent(n) {
  const sql = `
SELECT
  d.date,
  d.depositnumber AS deposit_no,
  ROUND(COALESCE(d.amount, 0)::numeric, 2) AS amount,
  d.referencenumber AS reference,
  i.invoicenumber AS invoice_number,
  COALESCE(NULLIF(addr.name, ''), a.title) AS customer
FROM depositentry d
LEFT JOIN invoicebase i ON i.id = d.parentinvoice_id
LEFT JOIN account a ON a.id = i.account_id
LEFT JOIN address addr ON addr.id = i.billtoaddress_id
WHERE COALESCE(d.isdeleted, false) = false
ORDER BY d.date DESC NULLS LAST, d.id DESC
LIMIT ${n}
`.trim();
  return {
    sql,
    title: `Last ${n} deposits`,
    insightHint: "depositentry by date, not invoice spend rankings.",
    chart: null,
    source: "mapping-intent",
  };
}

function recentJobsIntent(n) {
  const sql = `
SELECT
  i.invoicenumber AS invoice_number,
  COALESCE(NULLIF(addr.name, ''), a.title) AS customer,
  jb.description AS job,
  jb.qtyordered AS qty,
  i.wanteddate AS wanted,
  i.invoicecreated AS created
FROM jobbase jb
JOIN invoicebase i ON i.id = jb.parentinvoice_id
JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false
LEFT JOIN account a ON a.id = i.account_id
LEFT JOIN address addr ON addr.id = i.billtoaddress_id
WHERE COALESCE(jb.isdeleted, false) = false
  AND COALESCE(i.voided, false) = false
  AND COALESCE(i.isdeleted, false) = false
ORDER BY i.invoicecreated DESC NULLS LAST, jb.id DESC
LIMIT ${n}
`.trim();
  return {
    sql,
    title: `Last ${n} jobs`,
    insightHint: "Parent jobs on posted invoices, newest tickets first.",
    chart: null,
    source: "mapping-intent",
  };
}

function recentEstimatesIntent(mapping, n) {
  const c = mapping.entities.customer;
  const i = mapping.entities.invoice;
  const alias = i.alias || "i";
  const sql = `
SELECT
  a.${c.nameColumn} AS customer,
  ${alias}.${i.numberColumn} AS estimate_number,
  ${alias}.${i.titleColumn} AS title,
  ROUND(${alias}.${i.amountColumn}::numeric, 2) AS amount,
  ${alias}.invoicecreated AS created,
  ${alias}.status
FROM ${i.table} ${alias}
JOIN estimate e ON e.id = ${alias}.id AND COALESCE(e.isdeleted, false) = false
JOIN ${c.table} a ON a.${c.idColumn} = ${alias}.${i.customerFk}
WHERE COALESCE(${alias}.isdeleted, false) = false
  AND COALESCE(${alias}.voided, false) = false
ORDER BY ${alias}.invoicecreated DESC NULLS LAST
LIMIT ${n}
`.trim();
  return {
    sql,
    title: `Last ${n} estimates`,
    insightHint: "Newest quotes, not posted sales.",
    chart: null,
    source: "mapping-intent",
  };
}

function recentCustomersIntent(n) {
  const sql = `
SELECT
  a.title AS customer,
  a.accountid AS customer_number,
  a.accountcreateddate AS created,
  a.walkin,
  a.prospect
FROM account a
WHERE COALESCE(a.isdeleted, false) = false
ORDER BY a.accountcreateddate DESC NULLS LAST, a.id DESC
LIMIT ${n}
`.trim();
  return {
    sql,
    title: `Last ${n} customers`,
    insightHint: "Newest accounts by accountcreateddate — not a spend ranking.",
    chart: null,
    source: "mapping-intent",
  };
}

function firstNumber(q, re) {
  const m = q.match(re);
  return m ? Number(m[1]) : null;
}

function periodPredicate(q, dateCol) {
  if (/\bthis year\b/.test(q)) return `${dateCol} >= date_trunc('year', CURRENT_DATE)`;
  if (/\blast year\b/.test(q)) {
    return `${dateCol} >= date_trunc('year', CURRENT_DATE) - INTERVAL '1 year' AND ${dateCol} < date_trunc('year', CURRENT_DATE)`;
  }
  if (/\bthis month\b/.test(q)) return `${dateCol} >= date_trunc('month', CURRENT_DATE)`;
  if (/\blast month\b/.test(q)) {
    return `${dateCol} >= date_trunc('month', CURRENT_DATE) - INTERVAL '1 month' AND ${dateCol} < date_trunc('month', CURRENT_DATE)`;
  }
  const days = firstNumber(q, /(?:past|last|previous)\s+(\d{1,3})\s+days?/);
  if (days) return `${dateCol} >= CURRENT_DATE - INTERVAL '${days} days'`;
  const months = firstNumber(q, /(?:past|last|previous)\s+(\d{1,2})\s+months?/);
  if (months) {
    return `${dateCol} >= date_trunc('month', CURRENT_DATE) - INTERVAL '${months - 1} months'`;
  }
  return `${dateCol} >= date_trunc('year', CURRENT_DATE)`;
}

function periodLabel(q) {
  if (/\bthis year\b/.test(q)) return "this year";
  if (/\blast year\b/.test(q)) return "last year";
  if (/\bthis month\b/.test(q)) return "this month";
  if (/\blast month\b/.test(q)) return "last month";
  const days = firstNumber(q, /(?:past|last|previous)\s+(\d{1,3})\s+days?/);
  if (days) return `the past ${days} days`;
  const months = firstNumber(q, /(?:past|last|previous)\s+(\d{1,2})\s+months?/);
  if (months) return `the past ${months} months`;
  return "this year";
}

function highSpendersWithInvoices(mapping, amount, days) {
  const c = mapping.entities.customer;
  const i = mapping.entities.invoice;
  const alias = i.alias || "i";
  const custFilters = (c.filters || []).join(" AND ");
  const invFilters = (i.filters || []).join(" AND ");

  const sql = `
WITH posted AS (
  SELECT
    ${alias}.${i.idColumn} AS invoice_id,
    ${alias}.${i.numberColumn} AS invoice_number,
    ${alias}.${i.titleColumn} AS invoice_title,
    ${alias}.${i.amountColumn}::numeric AS amount,
    ${alias}.${i.dateColumn} AS invoice_date,
    ${alias}.${i.customerFk} AS customer_id
  FROM ${i.table} ${alias}
  ${i.postedJoin || ""}
  WHERE ${invFilters}
    AND ${alias}.${i.dateColumn} >= CURRENT_DATE - INTERVAL '${days} days'
),
qualified AS (
  SELECT customer_id, ROUND(SUM(amount), 2) AS customer_spent, COUNT(*)::int AS invoice_count
  FROM posted
  GROUP BY customer_id
  HAVING SUM(amount) > ${amount}
)
SELECT
  a.${c.nameColumn} AS customer,
  a.${c.codeColumn} AS customer_number,
  q.customer_spent,
  q.invoice_count,
  p.invoice_number,
  p.invoice_title,
  ROUND(p.amount, 2) AS invoice_amount,
  p.invoice_date
FROM qualified q
JOIN ${c.table} a ON a.${c.idColumn} = q.customer_id
  ${custFilters ? `AND ${custFilters}` : ""}
JOIN posted p ON p.customer_id = q.customer_id
ORDER BY q.customer_spent DESC, a.${c.nameColumn}, p.invoice_date
`.trim();

  return {
    sql,
    title: `Customers who spent more than $${amount} in the past ${days} days`,
    insightHint: "Group by customer; list each invoice under the customer total.",
    chart: null,
    source: "mapping-intent",
  };
}

function monthlyThreeLine(mapping, months) {
  const i = mapping.entities.invoice;
  const alias = i.alias || "i";
  const m = mapping.metrics || {};
  const join =
    mapping.joins?.invoice_sales_breakdown ||
    `JOIN usedsalescategory usc ON usc.parentinvoice_id = ${alias}.id AND COALESCE(usc.isdeleted, false) = false
     JOIN salescategory sc ON sc.id = usc.salescategory_id`;
  const invFilters = (i.filters || []).join(" AND ");

  const sql = `
SELECT
  date_trunc('month', ${alias}.${i.dateColumn})::date AS month,
  ROUND((${m.sales?.sql || "SUM(CASE WHEN COALESCE(sc.nonsale,false)=false AND sc.name NOT IN ('Brokered Printing','Outside Bindery') THEN usc.amount ELSE 0 END)"})::numeric, 2) AS sales,
  ROUND((${m.postage?.sql || "SUM(CASE WHEN sc.name = 'Postage' THEN usc.amount ELSE 0 END)"})::numeric, 2) AS postage,
  ROUND((${m.outside_sales?.sql || "SUM(CASE WHEN sc.name IN ('Brokered Printing','Outside Bindery') THEN usc.amount ELSE 0 END)"})::numeric, 2) AS outside_sales
FROM ${i.table} ${alias}
${i.postedJoin || ""}
${join}
WHERE ${invFilters}
  AND ${alias}.${i.dateColumn} >= date_trunc('month', CURRENT_DATE) - INTERVAL '${months - 1} months'
  AND ${alias}.${i.dateColumn} < date_trunc('month', CURRENT_DATE) + INTERVAL '1 month'
GROUP BY 1
ORDER BY 1
`.trim();

  return {
    sql,
    title: `Monthly Sales, Postage, and Outside Sales (${months} months)`,
    insightHint: "Three series over time.",
    chart: {
      type: "line",
      x: "month",
      y: ["sales", "postage", "outside_sales"],
      title: "Sales / Postage / Outside Sales",
    },
    source: "mapping-intent",
  };
}

function topCustomers(mapping, n, q) {
  const c = mapping.entities.customer;
  const i = mapping.entities.invoice;
  const alias = i.alias || "i";
  const custFilters = (c.filters || []).join(" AND ");
  const dateCol = `${alias}.${i.dateColumn}`;
  const useSubtotal = /\bsubtotals?\b/.test(q);
  const subtractPostage =
    /\bpostage\b/.test(q) &&
    /\b(subtract(?:ing)?|minus|exclud(?:e|ing)|without|less|except|net)\b/.test(q);
  const amountCol = useSubtotal ? "subtotal" : i.amountColumn;
  const measureLabel = subtractPostage
    ? useSubtotal
      ? "subtotal minus postage"
      : "grandtotal minus postage"
    : useSubtotal
      ? "subtotal"
      : "spend";

  const sql = subtractPostage
    ? `
WITH posted AS (
  SELECT
    ${alias}.${i.idColumn} AS invoice_id,
    ${alias}.${i.customerFk} AS customer_id,
    COALESCE(${alias}.${amountCol}, 0)::numeric AS amount
  FROM ${i.table} ${alias}
  ${i.postedJoin || ""}
  WHERE ${(i.filters || []).join(" AND ")}
    AND ${periodPredicate(q, dateCol)}
),
postage AS (
  SELECT usc.parentinvoice_id AS invoice_id, SUM(usc.amount)::numeric AS postage
  FROM usedsalescategory usc
  JOIN salescategory sc ON sc.id = usc.salescategory_id
  WHERE COALESCE(usc.isdeleted, false) = false
    AND sc.name = 'Postage'
  GROUP BY usc.parentinvoice_id
)
SELECT
  a.${c.nameColumn} AS customer,
  a.${c.codeColumn} AS customer_number,
  ROUND(SUM(p.amount - COALESCE(po.postage, 0)), 2) AS net,
  ROUND(SUM(p.amount), 2) AS ${useSubtotal ? "subtotal" : "spent"},
  ROUND(SUM(COALESCE(po.postage, 0)), 2) AS postage,
  COUNT(*)::int AS invoices
FROM posted p
JOIN ${c.table} a ON a.${c.idColumn} = p.customer_id
  ${custFilters ? `AND ${custFilters}` : ""}
LEFT JOIN postage po ON po.invoice_id = p.invoice_id
GROUP BY a.${c.idColumn}, a.${c.nameColumn}, a.${c.codeColumn}
ORDER BY net DESC
LIMIT ${n}
`.trim()
    : `
SELECT
  a.${c.nameColumn} AS customer,
  a.${c.codeColumn} AS customer_number,
  ROUND(SUM(${alias}.${amountCol})::numeric, 2) AS ${useSubtotal ? "subtotal" : "spent"},
  COUNT(*)::int AS invoices
FROM ${i.table} ${alias}
${i.postedJoin || ""}
JOIN ${c.table} a ON a.${c.idColumn} = ${alias}.${i.customerFk}
  ${custFilters ? `AND ${custFilters}` : ""}
WHERE ${(i.filters || []).join(" AND ")}
  AND ${periodPredicate(q, dateCol)}
GROUP BY a.${c.idColumn}, a.${c.nameColumn}, a.${c.codeColumn}
ORDER BY ${useSubtotal ? "subtotal" : "spent"} DESC
LIMIT ${n}
`.trim();

  const y = subtractPostage ? ["net"] : [useSubtotal ? "subtotal" : "spent"];
  return {
    sql,
    title: `Top ${n} customers by ${measureLabel} ${periodLabel(q)}`,
    insightHint: subtractPostage
      ? "Postage is usedsalescategory where salescategory.name = 'Postage', subtracted per invoice so subtotal is not multiplied by category lines."
      : useSubtotal
        ? "Ranked by invoicebase.subtotal (pre-tax)."
        : "Rank customers by grandtotal of posted invoices.",
    chart: { type: "bar", x: "customer", y, title: `Top customers (${measureLabel})` },
    source: "mapping-intent",
  };
}

function topCustomersWithContacts(mapping, n, q) {
  const c = mapping.entities.customer;
  const i = mapping.entities.invoice;
  const alias = i.alias || "i";
  const dateCol = `${alias}.${i.dateColumn}`;
  const custFilters = (c.filters || []).join(" AND ");

  const sql = `
WITH top AS (
  SELECT
    a.${c.idColumn} AS customer_id,
    a.${c.nameColumn} AS customer,
    a.${c.codeColumn} AS customer_number,
    ROUND(SUM(${alias}.${i.amountColumn})::numeric, 2) AS spent
  FROM ${i.table} ${alias}
  ${i.postedJoin || ""}
  JOIN ${c.table} a ON a.${c.idColumn} = ${alias}.${i.customerFk}
    ${custFilters ? `AND ${custFilters}` : ""}
  WHERE ${(i.filters || []).join(" AND ")}
    AND ${periodPredicate(q, dateCol)}
  GROUP BY a.${c.idColumn}, a.${c.nameColumn}, a.${c.codeColumn}
  ORDER BY spent DESC
  LIMIT ${n}
)
SELECT
  t.customer,
  t.customer_number,
  t.spent,
  NULLIF(TRIM(COALESCE(p.firstname, '') || ' ' || COALESCE(p.lastname, '')), '') AS contact_name,
  COALESCE(NULLIF(caddr.street1, ''), baddr.street1) AS street1,
  COALESCE(NULLIF(caddr.street2, ''), baddr.street2) AS street2,
  COALESCE(NULLIF(caddr.city, ''), baddr.city) AS city,
  COALESCE(NULLIF(caddr.state, ''), baddr.state) AS state,
  COALESCE(NULLIF(caddr.zip, ''), baddr.zip) AS zip,
  COALESCE(NULLIF(caddr.phone, ''), NULLIF(baddr.phone, ''), NULLIF(a.phonemain, '')) AS phone,
  COALESCE(NULLIF(caddr.email, ''), baddr.email) AS email
FROM top t
JOIN ${c.table} a ON a.${c.idColumn} = t.customer_id
LEFT JOIN address baddr ON baddr.id = a.billtoaddress_id
LEFT JOIN contact ct ON ct.parentaccount_id = t.customer_id AND COALESCE(ct.isdeleted, false) = false
LEFT JOIN party p ON p.id = ct.id
LEFT JOIN address caddr ON caddr.id = p.address_id
ORDER BY t.spent DESC, t.customer, p.lastname, p.firstname
`.trim();

  return {
    sql,
    title: `Contacts and addresses for the top ${n} customers ${periodLabel(q)}`,
    insightHint: "One row per contact. Company bill-to fills in when a contact has no address.",
    chart: null,
    source: "mapping-intent",
  };
}

function pastDue90(mapping) {
  const c = mapping.entities.customer;
  const sql = `
SELECT
  a.${c.nameColumn} AS customer,
  a.${c.codeColumn} AS customer_number,
  ROUND(COALESCE(a.balance, 0)::numeric, 2) AS balance,
  ROUND(COALESCE(a.balance90day, 0)::numeric, 2) AS balance_90,
  a.phonemain AS phone,
  a.lastinvoicedate,
  a.lastpaymentdate
FROM ${c.table} a
WHERE ${(c.filters || []).join(" AND ") || "TRUE"}
  AND COALESCE(a.balance90day, 0) > 0
ORDER BY a.balance90day DESC
`.trim();

  return {
    sql,
    title: "Accounts with a 90-day past due balance",
    insightHint: "Aged balance lives on account, not invoices.",
    chart: { type: "bar", x: "customer", y: ["balance_90"], title: "90-day past due" },
    source: "mapping-intent",
  };
}

function counterInvoices(mapping, hours) {
  const i = mapping.entities.invoice;
  const alias = i.alias || "i";
  const sql = `
SELECT
  ${alias}.${i.numberColumn} AS invoice_number,
  ${alias}.${i.titleColumn} AS invoice_title,
  ${alias}.takenby,
  ${alias}.invoicecreated,
  ROUND(${alias}.${i.amountColumn}::numeric, 2) AS amount
FROM ${i.table} ${alias}
${i.postedJoin || ""}
WHERE ${(i.filters || []).join(" AND ")}
  AND ${alias}.invoicecreated >= NOW() - INTERVAL '${hours} hours'
  AND LOWER(COALESCE(${alias}.takenby, '')) IN ('counter', 'counter2', 'counter3')
ORDER BY ${alias}.invoicecreated DESC
`.trim();

  return {
    sql,
    title: `Counter invoices in the last ${hours} hours`,
    insightHint: "takenby is free text on invoicebase.",
    chart: null,
    source: "mapping-intent",
  };
}

function salesByCategory(mapping, q) {
  const i = mapping.entities.invoice;
  const alias = i.alias || "i";
  const join = mapping.joins?.invoice_sales_breakdown ||
    `JOIN usedsalescategory usc ON usc.parentinvoice_id = ${alias}.id AND COALESCE(usc.isdeleted, false) = false
     JOIN salescategory sc ON sc.id = usc.salescategory_id`;
  const dateCol = `${alias}.${i.dateColumn}`;

  const sql = `
SELECT
  sc.name AS category,
  BOOL_OR(COALESCE(sc.nonsale, false)) AS nonsale,
  ROUND(SUM(usc.amount)::numeric, 2) AS amount,
  COUNT(*)::int AS lines
FROM ${i.table} ${alias}
${i.postedJoin || ""}
${join}
WHERE ${(i.filters || []).join(" AND ")}
  AND ${periodPredicate(q, dateCol)}
GROUP BY sc.name
ORDER BY amount DESC
`.trim();

  return {
    sql,
    title: `Sales by category ${periodLabel(q)}`,
    insightHint: "Amounts from usedsalescategory, not invoice grandtotal.",
    chart: { type: "bar", x: "category", y: ["amount"], title: "Sales by category" },
    source: "mapping-intent",
  };
}

function openEstimates(mapping) {
  const c = mapping.entities.customer;
  const i = mapping.entities.invoice;
  const alias = i.alias || "i";
  const sql = `
SELECT
  a.${c.nameColumn} AS customer,
  a.${c.codeColumn} AS customer_number,
  ${alias}.${i.numberColumn} AS estimate_number,
  ${alias}.${i.titleColumn} AS title,
  ROUND(${alias}.${i.amountColumn}::numeric, 2) AS amount,
  ${alias}.invoicecreated AS created,
  ${alias}.status,
  ${alias}.wanteddate
FROM ${i.table} ${alias}
JOIN estimate e ON e.id = ${alias}.id AND COALESCE(e.isdeleted, false) = false
JOIN ${c.table} a ON a.${c.idColumn} = ${alias}.${i.customerFk}
  AND ${(c.filters || []).join(" AND ") || "TRUE"}
WHERE COALESCE(${alias}.isdeleted, false) = false
  AND COALESCE(${alias}.voided, false) = false
  AND COALESCE(${alias}.status, '') NOT IN ('Won', 'Lost')
ORDER BY ${alias}.invoicecreated DESC
`.trim();

  return {
    sql,
    title: "Open estimates",
    insightHint: "Quotes in invoicebase joined to estimate, not marked Won or Lost.",
    chart: null,
    source: "mapping-intent",
  };
}

function unpaidInvoices(mapping) {
  const c = mapping.entities.customer;
  const i = mapping.entities.invoice;
  const alias = i.alias || "i";
  const sql = `
SELECT
  a.${c.nameColumn} AS customer,
  a.${c.codeColumn} AS customer_number,
  ${alias}.${i.numberColumn} AS invoice_number,
  ${alias}.${i.titleColumn} AS invoice_title,
  ROUND(${alias}.${i.amountColumn}::numeric, 2) AS grandtotal,
  ROUND(COALESCE(${alias}.amountdue, 0)::numeric, 2) AS amount_due,
  ${alias}.${i.dateColumn} AS invoice_date
FROM ${i.table} ${alias}
${i.postedJoin || ""}
JOIN ${c.table} a ON a.${c.idColumn} = ${alias}.${i.customerFk}
  AND ${(c.filters || []).join(" AND ") || "TRUE"}
WHERE ${(i.filters || []).join(" AND ")}
  AND COALESCE(${alias}.amountdue, 0) > 0
ORDER BY ${alias}.amountdue DESC, ${alias}.${i.dateColumn}
`.trim();

  return {
    sql,
    title: "Unpaid invoices (amount due > 0)",
    insightHint: "invoicebase.amountdue on posted invoices.",
    chart: null,
    source: "mapping-intent",
  };
}

function recentInvoices(mapping, n) {
  const c = mapping.entities.customer;
  const i = mapping.entities.invoice;
  const alias = i.alias || "i";
  const sql = `
SELECT
  a.${c.nameColumn} AS customer,
  ${alias}.${i.numberColumn} AS invoice_number,
  ${alias}.${i.titleColumn} AS invoice_title,
  ROUND(${alias}.${i.amountColumn}::numeric, 2) AS amount,
  ${alias}.${i.dateColumn} AS invoice_date,
  ${alias}.takenby
FROM ${i.table} ${alias}
${i.postedJoin || ""}
JOIN ${c.table} a ON a.${c.idColumn} = ${alias}.${i.customerFk}
  AND ${(c.filters || []).join(" AND ") || "TRUE"}
WHERE ${(i.filters || []).join(" AND ")}
ORDER BY ${alias}.${i.dateColumn} DESC NULLS LAST
LIMIT ${n}
`.trim();

  return {
    sql,
    title: `Latest ${n} invoices`,
    insightHint: "Posted invoices by pickupdate.",
    chart: null,
    source: "mapping-intent",
  };
}

function overduePendingIntent() {
  return {
    sql: `
SELECT
  i.invoicenumber AS invoice_number,
  COALESCE(NULLIF(addr.name, ''), a.title) AS customer,
  i.name AS description,
  i.wanteddate AS wanted,
  sr.name AS salesrep,
  ROUND(COALESCE(i.grandtotal, 0)::numeric, 2) AS total
FROM invoicebase i
JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false
LEFT JOIN address addr ON addr.id = i.billtoaddress_id
LEFT JOIN account a ON a.id = i.account_id
LEFT JOIN salesrep sr ON sr.id = i.salesrep_id
WHERE COALESCE(i.voided, false) = false
  AND COALESCE(i.isdeleted, false) = false
  AND COALESCE(i.onpendinglist, false) = true
  AND i.wanteddate::date < CURRENT_DATE
ORDER BY i.wanteddate, i.invoicenumber
`.trim(),
    title: "Overdue pending invoices",
    insightHint: "Posted invoices on the pending list past their wanted date.",
    chart: null,
    source: "mapping-intent",
  };
}

function pressScheduleIntent() {
  return {
    sql: `
SELECT i.invoicenumber AS invoice_number, i.wanteddate AS wanted, jb.description AS job, jb.qtyordered AS qty, press.name AS press
FROM invoicebase i
JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false
LEFT JOIN jobbase parentjob ON parentjob.parentinvoice_id = i.id AND COALESCE(parentjob.isdeleted, false) = false
LEFT JOIN jobbase jb ON (jb.id = parentjob.id OR jb.parentjob_id = parentjob.id) AND COALESCE(jb.isdeleted, false) = false
LEFT JOIN pressdefinition press ON press.id = jb.pricingpress_id
WHERE COALESCE(i.voided, false) = false AND COALESCE(i.isdeleted, false) = false
  AND COALESCE(i.onpendinglist, false) = true AND COALESCE(i.completed, false) = false
  AND parentjob.pricingpressdefinition_id IS NOT NULL AND jb.id IS NOT NULL
ORDER BY i.wanteddate, i.invoicenumber
`.trim(),
    title: "Press schedule",
    insightHint: "Open pending jobs with a press assigned.",
    chart: null,
    source: "mapping-intent",
  };
}

function stockScheduleIntent() {
  return {
    sql: `
SELECT i.invoicenumber AS invoice_number, i.wanteddate AS wanted, jb.description AS job, stock.name AS stock
FROM invoicebase i
JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false
LEFT JOIN jobbase parentjob ON parentjob.parentinvoice_id = i.id AND COALESCE(parentjob.isdeleted, false) = false
LEFT JOIN jobbase jb ON (jb.id = parentjob.id OR jb.parentjob_id = parentjob.id) AND COALESCE(jb.isdeleted, false) = false
JOIN stockdefinition stock ON stock.id = jb.stock_id AND COALESCE(stock.isdeleted, false) = false
WHERE COALESCE(i.voided, false) = false AND COALESCE(i.isdeleted, false) = false
  AND COALESCE(i.onpendinglist, false) = true AND COALESCE(i.completed, false) = false
ORDER BY i.wanteddate, i.invoicenumber
`.trim(),
    title: "Stock schedule",
    insightHint: "Open pending jobs that need stock.",
    chart: null,
    source: "mapping-intent",
  };
}

function newCustomersIntent() {
  return {
    sql: `
SELECT a.title AS customer, a.accountid AS customer_number, a.accountcreateddate AS created, sr.name AS salesrep
FROM account a
LEFT JOIN salesrep sr ON sr.id = a.salesrep_id
WHERE COALESCE(a.isdeleted, false) = false
  AND COALESCE(a.walkin, false) = false
  AND COALESCE(a.prospect, false) = false
  AND a.accountcreateddate >= date_trunc('month', CURRENT_DATE)
ORDER BY a.accountcreateddate DESC
`.trim(),
    title: "New customers this month",
    insightHint: "Accounts created this month, not walk-in, not prospect.",
    chart: null,
    source: "mapping-intent",
  };
}

function pendingDepositsIntent() {
  return {
    sql: `
SELECT a.title AS customer, i.invoicenumber AS invoice_number, d.depositnumber, ROUND(d.amount::numeric, 2) AS deposit_amount, dt.name AS deposit_type
FROM invoicebase i
JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false
JOIN depositentry d ON d.parentinvoice_id = i.id AND COALESCE(d.isdeleted, false) = false
JOIN deposittype dt ON dt.id = d.type_id
JOIN account a ON a.id = i.account_id
WHERE COALESCE(i.onpendinglist, false) = true AND COALESCE(d.amount, 0) <> 0
ORDER BY i.invoicenumber, d.depositnumber
`.trim(),
    title: "Deposits on pending invoices",
    insightHint: "depositentry.parentinvoice_id on pending posted invoices.",
    chart: null,
    source: "mapping-intent",
  };
}

function salesByRepIntent() {
  return {
    sql: `
SELECT COALESCE(sr.name, '(none)') AS salesrep, COUNT(*)::int AS invoices, ROUND(SUM(i.grandtotal)::numeric, 2) AS grandtotal
FROM invoicebase i
JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false
LEFT JOIN salesrep sr ON sr.id = i.salesrep_id
WHERE COALESCE(i.voided, false) = false AND COALESCE(i.isdeleted, false) = false
  AND i.pickupdate >= date_trunc('month', CURRENT_DATE)
GROUP BY 1
ORDER BY 3 DESC
`.trim(),
    title: "Sales by sales rep this month",
    insightHint: "Posted invoices this month by pickup date.",
    chart: { type: "bar", x: "salesrep", y: ["grandtotal"], title: "Sales by rep" },
    source: "mapping-intent",
  };
}

function pendingListIntent() {
  return {
    sql: `
SELECT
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
ORDER BY COALESCE(sr.name, 'zzz'), i.wanteddate NULLS LAST, i.invoicenumber
`.trim(),
    title: "Pending list",
    insightHint: "Posted invoices on the pending list. Estimates excluded. Account is bill-to address.name.",
    chart: null,
    source: "mapping-intent",
  };
}

function monthlySales(mapping, months) {
  const i = mapping.entities.invoice;
  const alias = i.alias || "i";
  const m = mapping.metrics || {};
  const join =
    mapping.joins?.invoice_sales_breakdown ||
    `JOIN usedsalescategory usc ON usc.parentinvoice_id = ${alias}.id AND COALESCE(usc.isdeleted, false) = false
     JOIN salescategory sc ON sc.id = usc.salescategory_id`;

  const sql = `
SELECT
  date_trunc('month', ${alias}.${i.dateColumn})::date AS month,
  ROUND((${m.sales?.sql || "SUM(CASE WHEN COALESCE(sc.nonsale,false)=false AND sc.name NOT IN ('Brokered Printing','Outside Bindery') THEN usc.amount ELSE 0 END)"})::numeric, 2) AS sales
FROM ${i.table} ${alias}
${i.postedJoin || ""}
${join}
WHERE ${(i.filters || []).join(" AND ")}
  AND ${alias}.${i.dateColumn} >= date_trunc('month', CURRENT_DATE) - INTERVAL '${months - 1} months'
  AND ${alias}.${i.dateColumn} < date_trunc('month', CURRENT_DATE) + INTERVAL '1 month'
GROUP BY 1
ORDER BY 1
`.trim();

  return {
    sql,
    title: `Monthly in-house sales (${months} months)`,
    insightHint: "In-house sales only — postage and outside work excluded.",
    chart: { type: "line", x: "month", y: ["sales"], title: "Monthly sales" },
    source: "mapping-intent",
  };
}
