import { loadMapping, mappingPromptBlock } from "./mapping.js";
import { chat, parseJsonLoose } from "./llm.js";
import { assertSafeSelect, extractSql, wrapWithLimit, serializeRows } from "./sql.js";
import { withReadOnlyClient } from "./db.js";
import { inferChart } from "./chart.js";
import { compileIntent } from "./intents.js";

function todayBlock() {
  const now = new Date();
  return `TODAY (server clock, use this for "past N days" / "this month"): ${now.toISOString()} local=${now.toLocaleString()} date=${now.toISOString().slice(0, 10)}. Prefer CURRENT_DATE in SQL.`;
}

const SYSTEM = `You are the query planner for PG Explorer, a PrintSmith MIS tool.
Write one PostgreSQL SELECT for a read-only database. Return a single JSON object, no markdown.

Keys: sql, title, insightHint, chart
chart: {"type":"line"|"bar"|"scatter"|null,"x":"column","y":["col"],"title":"..."} or null
Use a chart for numeric trends, comparisons, or rankings — and only when they asked to chart/plot/show a trend.
If they asked for contact names, people, addresses, phones, emails, or a list/directory, set chart to null and return those columns. Do not substitute a spend ranking chart.

Hard rules:
- One WITH/SELECT. No DML/DDL. No SELECT *.
- Use ONLY tables and columns from the catalog. There is no customers or invoices table.
- Posted invoices: invoicebase i INNER JOIN invoice inv ON inv.id = i.id
- Estimates are a different join (estimate). Never mix them into sales unless asked.
- Exclude voided and deleted rows.
- Sale date is pickupdate. Spend is grandtotal (includes tax). Subtotal is invoicebase.subtotal (pre-tax).
- Subtracting postage: Postage is usedsalescategory where salescategory.name = 'Postage'. Aggregate postage per invoice in a CTE, then SUM(subtotal - postage). Do not join usc onto invoice rows before summing subtotal.
- "past N days" → i.pickupdate >= CURRENT_DATE - INTERVAL 'N days'
- Money: ROUND(x::numeric, 2). snake_case aliases.
- Copy the metric SQL fragments exactly for Sales / Postage / Outside Sales.
- PostgreSQL 9.3: never use FILTER (WHERE ...); use SUM(CASE WHEN ... THEN x ELSE 0 END).
- Contact people: contact ct ON ct.parentaccount_id = a.id; names on party p (p.id = ct.id).
  Contact street: party.address_id. Company street: a.billtoaddress_id (or invoice bill-to).
- "last N <things>" without days/months means the N newest rows of that thing (LIMIT N), not "past N days of sales".
- apimessages is the PrintSmith REST log. journal is journal entries. If they asked for messages, journals, jobs, deposits, logs, or events, query that table. Never substitute a customer-spend ranking.
- Name filters are required: "not including Volvo", "excluding X", "don't have X in the name" → LOWER(account.title) NOT LIKE '%x%'. Never drop an exclude/include name the user said.
`;

export async function planQuery(question) {
  const mapping = loadMapping();
  const mapped = compileIntent(question, mapping);
  if (mapped) return { ...mapped, model: "domain-map" };

  const user = `${todayBlock()}

QUESTION:
${question}

${mappingPromptBlock(mapping)}
`;

  const { text, model } = await chat({
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: user },
    ],
    format: "json",
    temperature: 0.05,
  });

  let plan;
  try {
    plan = parseJsonLoose(text);
  } catch {
    const sql = extractSql(text);
    if (!sql) throw new Error(`Model did not return JSON or SQL:\n${text.slice(0, 500)}`);
    plan = { sql, title: question, chart: null, insightHint: "" };
  }
  if (!plan.sql) {
    const sql = extractSql(text);
    if (!sql) throw new Error("Model returned no SQL");
    plan.sql = sql;
  }
  plan.model = model;
  plan.sql = assertSafeSelect(plan.sql);
  return plan;
}

export async function runSelect(sql, { limit = 500 } = {}) {
  const safe = assertSafeSelect(sql);
  const wrapped = wrapWithLimit(safe, limit);
  const result = await withReadOnlyClient((client) => client.query(wrapped));
  return {
    sql: wrapped,
    columns: result.fields.map((f) => f.name),
    rows: serializeRows(result.rows),
    rowCount: result.rowCount,
  };
}

export async function repairSql(question, sql, errorMessage) {
  const mapping = loadMapping();
  const { text } = await chat({
    messages: [
      { role: "system", content: SYSTEM },
      {
        role: "user",
        content: `The previous SQL failed. Fix it using ONLY catalog tables/columns.

QUESTION: ${question}

FAILED SQL:
${sql}

ERROR:
${errorMessage}

${mappingPromptBlock(mapping)}

Return corrected JSON with a new sql field.`,
      },
    ],
    format: "json",
    temperature: 0,
  });
  const plan = parseJsonLoose(text);
  plan.sql = assertSafeSelect(plan.sql);
  return plan;
}

export async function summarizeResults({ question, title, rows, columns }) {
  const sample = rows.slice(0, 40);
  const { text } = await chat({
    messages: [
      {
        role: "system",
        content:
          "You write a short insight for an internal print-shop MIS tool. 2–4 sentences. Mention totals, stand-outs, and any caveat. No markdown headings. If rows are empty, say so plainly.",
      },
      {
        role: "user",
        content: `Question: ${question}\nTitle: ${title}\nColumns: ${columns.join(", ")}\nRow count: ${rows.length}\nSample: ${JSON.stringify(sample).slice(0, 8000)}`,
      },
    ],
    temperature: 0.2,
  });
  return text.trim();
}

export async function ask(question, { onEvent, limit = 500, skipInsight = false } = {}) {
  const emit = (type, data) => {
    if (onEvent) onEvent(type, data);
  };

  emit("status", { message: "Planning SQL…" });
  let plan = await planQuery(question);
  emit("plan", { title: plan.title, sql: plan.sql, chart: plan.chart, model: plan.model });

  let executed;
  try {
    emit("status", { message: "Running query…" });
    executed = await runSelect(plan.sql, { limit });
  } catch (err) {
    emit("status", { message: "Query failed — asking the model to fix it…" });
    plan = { ...plan, ...(await repairSql(question, plan.sql, err.message)) };
    emit("plan", { title: plan.title, sql: plan.sql, chart: plan.chart, model: plan.model, repaired: true });
    executed = await runSelect(plan.sql, { limit });
  }

  const chart =
    plan.chart === null
      ? null
      : inferChart(executed.rows, plan.chart || {});

  emit("result", {
    columns: executed.columns,
    rows: executed.rows,
    rowCount: executed.rowCount,
    chart,
  });

  let insight = "";
  if (!skipInsight) {
    emit("status", { message: "Writing insight…" });
    try {
      insight = await Promise.race([
        summarizeResults({
          question,
          title: plan.title,
          rows: executed.rows,
          columns: executed.columns,
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("insight timed out")), 90_000)),
      ]);
    } catch (err) {
      insight = `Query succeeded (${executed.rowCount} rows). Insight step skipped: ${err.message}`;
    }
  }

  const payload = {
    title: plan.title || question,
    sql: executed.sql,
    columns: executed.columns,
    rows: executed.rows,
    rowCount: executed.rowCount,
    chart,
    insight,
    model: plan.model,
  };
  emit("done", payload);
  return payload;
}
