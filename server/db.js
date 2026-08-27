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
let poolKey = "";

function makeKey(database) {
  return `${database.host}:${database.port}/${database.database}:${database.user}`;
}

export async function resetPool() {
  if (pool) {
    const old = pool;
    pool = null;
    poolKey = "";
    await old.end().catch(() => {});
  }
}

export function getPool() {
  const { database } = loadAppConfig();
  const key = makeKey(database);
  if (!pool || poolKey !== key) {
    if (pool) pool.end().catch(() => {});
    pool = new Pool({
      host: database.host,
      port: Number(database.port) || 5432,
      database: database.database,
      user: database.user,
      password: database.password,
      max: 6,
      idleTimeoutMillis: 30_000,
    });
    poolKey = key;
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
    // PrintSmith ships PostgreSQL 9.3 — no idle_in_transaction_session_timeout.
    await client.query("SET LOCAL statement_timeout = '90s'");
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

export function clientConfig(database) {
  return {
    host: database.host,
    port: Number(database.port) || 5432,
    database: database.database,
    user: database.user,
    password: database.password,
  };
}

export async function withDatabase(database, fn, { timeoutMs = 15000 } = {}) {
  const client = new pg.Client({ ...clientConfig(database), connectionTimeoutMillis: timeoutMs });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end().catch(() => {});
  }
}

export async function pingDatabase(database) {
  const started = Date.now();
  return withDatabase(database, async (client) => {
    const res = await client.query("SELECT current_database() AS db, current_user AS user, now() AS now");
    return { ok: true, ...res.rows[0], ms: Date.now() - started };
  });
}

export async function pingDb() {
  return pingDatabase(loadAppConfig().database);
}
