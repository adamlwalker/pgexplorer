import { query } from "./db.js";

let cache = null;
let cacheAt = 0;
const TTL_MS = 10 * 60 * 1000;

const CORE_TABLES = [
  "account",
  "invoicebase",
  "invoice",
  "estimate",
  "salescategory",
  "usedsalescategory",
  "contact",
  "charge",
  "jobbase",
  "salesrep",
  "address",
];

export async function loadSchema({ force = false } = {}) {
  if (!force && cache && Date.now() - cacheAt < TTL_MS) return cache;

  const tablesRes = await query(`
    SELECT c.relname AS name,
           obj_description(c.oid) AS comment,
           (SELECT reltuples::bigint FROM pg_class c2 WHERE c2.oid = c.oid) AS est_rows
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
    ORDER BY c.relname
  `);

  const colsRes = await query(`
    SELECT table_name, column_name, data_type, is_nullable, udt_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
    ORDER BY table_name, ordinal_position
  `);

  const fkRes = await query(`
    SELECT
      tc.table_name,
      kcu.column_name,
      ccu.table_name AS foreign_table,
      ccu.column_name AS foreign_column
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name
     AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage ccu
      ON ccu.constraint_name = tc.constraint_name
     AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND tc.table_schema = 'public'
    ORDER BY tc.table_name, kcu.column_name
  `);

  const pkRes = await query(`
    SELECT tc.table_name, kcu.column_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name
     AND tc.table_schema = kcu.table_schema
    WHERE tc.constraint_type = 'PRIMARY KEY'
      AND tc.table_schema = 'public'
  `);

  const tables = {};
  for (const row of tablesRes.rows) {
    tables[row.name] = {
      name: row.name,
      comment: row.comment,
      estRows: Number(row.est_rows) || 0,
      columns: [],
      pk: [],
      fks: [],
    };
  }
  for (const row of colsRes.rows) {
    if (!tables[row.table_name]) continue;
    tables[row.table_name].columns.push({
      name: row.column_name,
      type: row.data_type,
      nullable: row.is_nullable === "YES",
    });
  }
  for (const row of pkRes.rows) {
    tables[row.table_name]?.pk.push(row.column_name);
  }
  for (const row of fkRes.rows) {
    tables[row.table_name]?.fks.push({
      column: row.column_name,
      toTable: row.foreign_table,
      toColumn: row.foreign_column,
    });
  }

  cache = {
    tables,
    tableNames: Object.keys(tables),
    scannedAt: new Date().toISOString(),
  };
  cacheAt = Date.now();
  return cache;
}

export function schemaSummary(schema, extraTables = []) {
  const wanted = new Set([...CORE_TABLES, ...extraTables]);
  const lines = [];
  for (const name of [...wanted].sort()) {
    const table = schema.tables[name];
    if (!table) continue;
    const cols = table.columns
      .map((c) => {
        const marks = [];
        if (table.pk.includes(c.name)) marks.push("pk");
        const fk = table.fks.find((f) => f.column === c.name);
        if (fk) marks.push(`fk→${fk.toTable}.${fk.toColumn}`);
        return `${c.name} ${c.type}${marks.length ? ` [${marks.join(", ")}]` : ""}`;
      })
      .join(", ");
    lines.push(`TABLE ${name} (~${table.estRows} rows): ${cols}`);
  }
  return lines.join("\n");
}

export function listTablesBrief(schema) {
  return schema.tableNames.map((name) => {
    const t = schema.tables[name];
    return {
      name,
      estRows: t.estRows,
      columns: t.columns.length,
      pk: t.pk,
    };
  });
}

export async function sampleSalesCategories() {
  const res = await query(`
    SELECT sc.id, sc.name, sc.salescatid, sc.shipping, sc.nonsale, sc.interest,
           COUNT(usc.id)::int AS uses,
           COALESCE(SUM(usc.amount), 0)::float AS amount
    FROM salescategory sc
    LEFT JOIN usedsalescategory usc
      ON usc.salescategory_id = sc.id AND COALESCE(usc.isdeleted, false) = false
    WHERE COALESCE(sc.isdeleted, false) = false
    GROUP BY sc.id, sc.name, sc.salescatid, sc.shipping, sc.nonsale, sc.interest
    HAVING COUNT(usc.id) > 0
    ORDER BY amount DESC
  `);
  return res.rows;
}
