/**
 * Deterministic SQL for the two demo questions, built from the saved
 * domain mapping so setup answers still control the meaning of the words.
 */
export function compileIntent(question, mapping) {
  if (!mapping?.entities?.invoice || !mapping?.entities?.customer) return null;
  const q = normalize(question);

  const amount = firstNumber(q, /\$?\s*(\d{2,6}(?:\.\d+)?)/);
  const days = firstNumber(q, /(?:past|last|previous)\s+(\d{1,3})\s+days?/) ??
    (/\b30\s+days?\b/.test(q) ? 30 : null);

  const wantsCustomers = /\bcustomers?\b|\baccounts?\b|\bclients?\b/.test(q);
  const wantsInvoices = /\binvoices?\b|\bpurchases?\b|\bjobs?\b/.test(q);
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

  return null;
}

function normalize(q) {
  return String(q || "").toLowerCase().replace(/\s+/g, " ").trim();
}

function firstNumber(q, re) {
  const m = q.match(re);
  return m ? Number(m[1]) : null;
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
  const join = mapping.joins?.invoice_sales_breakdown ||
    `JOIN usedsalescategory usc ON usc.parentinvoice_id = ${alias}.id AND COALESCE(usc.isdeleted, false) = false
     JOIN salescategory sc ON sc.id = usc.salescategory_id`;
  const invFilters = (i.filters || []).join(" AND ");

  const sql = `
SELECT
  date_trunc('month', ${alias}.${i.dateColumn})::date AS month,
  ROUND((${m.sales?.sql || "SUM(usc.amount) FILTER (WHERE COALESCE(sc.nonsale,false)=false)"})::numeric, 2) AS sales,
  ROUND((${m.postage?.sql || "SUM(usc.amount) FILTER (WHERE sc.name = 'Postage')"})::numeric, 2) AS postage,
  ROUND((${m.outside_sales?.sql || "SUM(usc.amount) FILTER (WHERE sc.name IN ('Brokered Printing','Outside Bindery'))"})::numeric, 2) AS outside_sales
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
