import { loadSchema, schemaSummary } from "./schema.js";
import { loadMapping, mappingPromptBlock } from "./mapping.js";
import { chat, parseJsonLoose } from "./llm.js";
import { assertSafeSelect, extractSql, wrapWithLimit, serializeRows } from "./sql.js";
import { withReadOnlyClient } from "./db.js";
import { inferChart } from "./chart.js";
import { compileIntent } from "./intents.js";

const SYSTEM = `You are the query planner for PQ Explorer, an internal PrintSmith MIS analytics tool.
You write PostgreSQL for a live read-only database.

Rules:
- Return a single JSON object only. No markdown.
- Keys: sql (string), title (string), insightHint (string), chart (object or null).
- chart: { "type": "line"|"bar"|"scatter"|null, "x": "column", "y": ["col", ...], "title": "..." }
  Use a chart when the user asked for trends, comparison, or "show/chart/plot".
  Use type line for monthly/time series. y should be the measure columns in the result.
- SQL must be a single WITH/SELECT. Never write DML/DDL.
- Qualify tables with the domain mapping. Do not invent tables or columns.
- Posted invoices only: invoicebase aliased as i INNER JOIN invoice.
- Exclude voided and deleted rows.
- "past N days" uses CURRENT_DATE - INTERVAL 'N days' on the mapped invoice date.
- Money: ROUND(...::numeric, 2) and alias in snake_case.
- When listing customers AND their invoices, return one row per invoice plus a customer_total window or a grouped customer_spent column so the UI can group them.
- For Sales / Postage / Outside Sales over months, aggregate usedsalescategory by date_trunc('month', i.pickupdate) and return columns: month, sales, postage, outside_sales.
- Prefer the provided metric SQL fragments exactly.
- Limit naturally with WHERE, not by omitting filters. Do not add OFFSET.

JSON shape example:
{"sql":"SELECT ...","title":"...","insightHint":"...","chart":{"type":"line","x":"month","y":["sales","postage","outside_sales"],"title":"..."}}
`;

function extraTablesFromQuestion(q) {
  const found = [];
  const text = q.toLowerCase();
  const hints = [
    ["job", "jobbase"],
    ["contact", "contact"],
    ["sales ?rep", "salesrep"],
    ["charge", "charge"],
    ["address", "address"],
  ];
  for (const [re, table] of hints) {
    if (new RegExp(re).test(text)) found.push(table);
  }
  return found;
}

export async function planQuery(question) {
  const mapping = loadMapping();
  const mapped = compileIntent(question, mapping);
  if (mapped) return { ...mapped, model: "domain-map" };

  const schema = await loadSchema();
  const schemaText = schemaSummary(schema, extraTablesFromQuestion(question));

  const user = `QUESTION:
${question}

${mappingPromptBlock(mapping)}

SCHEMA (subset):
${schemaText}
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
  const schema = await loadSchema();
  const { text } = await chat({
    messages: [
      { role: "system", content: SYSTEM },
      {
        role: "user",
        content: `The previous SQL failed.

QUESTION: ${question}

FAILED SQL:
${sql}

ERROR:
${errorMessage}

${mappingPromptBlock(mapping)}

SCHEMA:
${schemaSummary(schema)}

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
