import pg from "pg";
import { loadAppConfig } from "./config.js";

const { Pool } = pg;

// Keep DATE / TIMESTAMP as calendar strings so charts do not shift a month
// when UTC midnight is formatted in a US timezone.
pg.types.setTypeParser(1082, (value) => value);
pg.types.setTypeParser(1114, (value) => String(value).replace(" ", "T").slice(0, 19));
pg.types.setTypeParser(1184, (value) => {
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  return match ? `${match[1]}T${match[2]}` : value;
});

let pool;

export function getPool() {
  if (!pool) {
    const { database } = loadAppConfig();
    pool = new Pool({
      host: database.host,
      port: database.port,
      database: database.database,
      user: database.user,
      password: database.password,
      max: 6,
      idleTimeoutMillis: 30_000,
    });
  }
  return pool;
}

export async function query(text, params) {
  return getPool().query(text, params);
}

export async function withReadOnlyClient(fn) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL statement_timeout = '90s'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '90s'");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function pingDb() {
  const started = Date.now();
  const res = await query("SELECT current_database() AS db, current_user AS user, now() AS now");
  return { ok: true, ...res.rows[0], ms: Date.now() - started };
}
