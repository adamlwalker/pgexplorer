import { formatDateOnly, formatTimestamp } from "./dates.js";

const FORBIDDEN = /\b(insert|update|delete|drop|alter|truncate|create|grant|revoke|copy|call|do\s+|execute|comment|security|vacuum|reindex|cluster|refresh|listen|notify|load\s+|set\s+role|set\s+session|pg_sleep|dblink|lo_|pg_read|pg_write)\b/i;

export function extractSql(text) {
  if (!text) return null;
  const fence = text.match(/```(?:sql)?\s*([\s\S]*?)```/i);
  if (fence) return cleanSql(fence[1]);
  const select = text.match(/((?:WITH|SELECT)\b[\s\S]+)/i);
  if (select) return cleanSql(select[1]);
  return null;
}

export function cleanSql(sql) {
  return String(sql)
    .replace(/;+\s*$/g, "")
    .replace(/^\s*sql\s*:\s*/i, "")
    .trim();
}

export function assertSafeSelect(sql) {
  const trimmed = cleanSql(sql);
  if (!trimmed) throw new Error("Empty SQL");
  const statements = trimmed.split(";").map((s) => s.trim()).filter(Boolean);
  if (statements.length !== 1) {
    throw new Error("Only a single SELECT statement is allowed");
  }
  const stmt = statements[0];
  if (!/^(with|select)\b/i.test(stmt)) {
    throw new Error("Only WITH / SELECT queries are allowed");
  }
  if (FORBIDDEN.test(stmt)) {
    throw new Error("Query contains a forbidden keyword");
  }
  if (/\bfor\s+update\b/i.test(stmt) || /\block\s+table\b/i.test(stmt)) {
    throw new Error("Locking queries are not allowed");
  }
  return stmt;
}

export function wrapWithLimit(sql, limit = 500) {
  const inner = sql.replace(/;+\s*$/, "");
  if (/\blimit\s+\d+/i.test(inner)) return inner;
  return `SELECT * FROM (\n${inner}\n) AS _pq_limited LIMIT ${Number(limit)}`;
}

export function serializeRows(rows) {
  return rows.map((row) => {
    const out = {};
    for (const [k, v] of Object.entries(row)) {
      if (v instanceof Date) out[k] = formatTimestamp(v);
      else if (typeof v === "bigint") out[k] = v.toString();
      else if (v !== null && typeof v === "object") out[k] = v;
      else if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) out[k] = formatDateOnly(v);
      else if (typeof v === "string" && /^-?\d+\.\d+$/.test(v) && v.length < 20) {
        const n = Number(v);
        out[k] = Number.isFinite(n) ? n : v;
      } else out[k] = v;
    }
    return out;
  });
}
