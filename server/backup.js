import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { ROOT, loadAppConfig, saveAppConfig } from "./config.js";
import { pingDatabase, resetPool, withDatabase } from "./db.js";

export const BACKUP_DIR = path.join(ROOT, "backups");
export const DEV_BACKUP_ID = "dev-postgres-backup";
const DEV_BACKUP_FILE = path.join(ROOT, "postgres.backup");
const META_PATH = path.join(ROOT, "config", "backups.json");
const COMPOSE_FILE = path.join(ROOT, "docker_compose.yml");

export function getDevBackup() {
  if (!fs.existsSync(DEV_BACKUP_FILE)) return null;
  const stat = fs.statSync(DEV_BACKUP_FILE);
  return {
    id: DEV_BACKUP_ID,
    file: "postgres.backup",
    createdAt: stat.mtime.toISOString(),
    sizeBytes: stat.size,
    source: { host: "this-computer", database: "postgres.backup" },
    testingOnly: true,
    watermark: { watermark: stat.mtime.toISOString() },
  };
}

function ensureDir() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

export function loadBackupIndex() {
  if (!fs.existsSync(META_PATH)) return { snapshots: [] };
  return JSON.parse(fs.readFileSync(META_PATH, "utf8"));
}

function saveBackupIndex(index) {
  fs.writeFileSync(META_PATH, JSON.stringify(index, null, 2));
  return index;
}

export function formatDuration(ms) {
  if (ms == null || !Number.isFinite(ms)) return null;
  const sign = ms < 0 ? -1 : 1;
  let rest = Math.abs(Math.round(ms / 1000));
  const days = Math.floor(rest / 86400);
  rest %= 86400;
  const hours = Math.floor(rest / 3600);
  rest %= 3600;
  const minutes = Math.floor(rest / 60);
  const parts = [];
  if (days) parts.push(`${days}d`);
  if (hours || days) parts.push(`${hours}h`);
  parts.push(`${minutes}m`);
  return { ms, sign, text: parts.join(" ") };
}

export function formatLag(ms) {
  const d = formatDuration(ms);
  if (!d) return null;
  if (d.sign < 0) return { ...d, label: `${d.text} ahead of live` };
  if (d.ms < 60_000) return { ...d, text: "under a minute", label: "in sync" };
  return { ...d, label: `${d.text} behind live` };
}

export function publicConn(database = {}) {
  return {
    host: database.host,
    port: database.port,
    database: database.database,
    user: database.user,
    passwordSet: Boolean(database.password),
  };
}

export async function readWatermark(database, { timeoutMs = 8000 } = {}) {
  return withDatabase(database, async (client) => {
    const nowRes = await client.query("SELECT now() AS server_now");
    let latestCreated = null;
    let latestModified = null;
    let latestPickup = null;
    try {
      const res = await client.query(`
        SELECT max(invoicecreated) AS latest_created,
               max(invoicemodified) AS latest_modified,
               max(pickupdate) AS latest_pickup
        FROM invoicebase
      `);
      latestCreated = res.rows[0]?.latest_created || null;
      latestModified = res.rows[0]?.latest_modified || null;
      latestPickup = res.rows[0]?.latest_pickup || null;
    } catch {
      // schema not present
    }
    const stamp = latestModified || latestCreated || latestPickup || nowRes.rows[0].server_now;
    return {
      serverNow: toIso(nowRes.rows[0].server_now),
      latestCreated: toIso(latestCreated),
      latestModified: toIso(latestModified),
      latestPickup: toIso(latestPickup),
      watermark: toIso(stamp),
    };
  }, { timeoutMs });
}

function toIso(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString();
}

function which(cmd) {
  const r = spawnSync(process.platform === "win32" ? "where" : "which", [cmd], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim().split(/\r?\n/)[0] : null;
}

function run(command, args, { env, onLog } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...process.env, ...env } });
    let out = "";
    const handle = (buf) => {
      const text = buf.toString();
      out += text;
      onLog?.(text);
    };
    child.stdout.on("data", handle);
    child.stderr.on("data", handle);
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(out);
      else reject(new Error(`${command} failed (${code}): ${out.slice(-800)}`));
    });
  });
}

function pgEnv(database) {
  return { PGPASSWORD: database.password || "" };
}

function pgArgs(database, extra) {
  return ["-h", database.host, "-p", String(database.port), "-U", database.user, ...extra];
}

async function withPgTools(fn) {
  const dump = which("pg_dump");
  const restore = which("pg_restore");
  const createdb = which("createdb");
  if (dump && restore) return fn({ dump, restore, createdb, docker: false });
  const docker = which("docker");
  if (!docker) {
    throw new Error("Need pg_dump/pg_restore on PATH, or Docker, to snapshot Postgres");
  }
  return fn({ dump: null, restore: null, createdb: null, docker });
}

export async function createSnapshot({ onLog } = {}) {
  const cfg = loadAppConfig();
  const live = cfg.liveDatabase || cfg.database;
  if (cfg.backup?.source !== "local" && !cfg.liveDatabase) {
    saveAppConfig({ liveDatabase: { ...cfg.database } });
  }
  const source = cfg.backup?.source === "local" ? cfg.database : live;
  ensureDir();
  const takenAt = new Date();
  const stamp = takenAt.toISOString().replace(/[:.]/g, "-");
  const filename = `printsmith-${stamp}.backup`;
  const file = path.join(BACKUP_DIR, filename);

  onLog?.(`Reading watermark from ${source.host}:${source.port}/${source.database}…\n`);
  const watermark = await readWatermark(source);

  await withPgTools(async (tools) => {
    onLog?.("Dumping database (custom format, data stays on this machine)…\n");
    if (tools.dump) {
      await run(tools.dump, ["-Fc", "--no-owner", "--no-acl", ...pgArgs(source, ["-d", source.database, "-f", file])], {
        env: pgEnv(source),
        onLog,
      });
    } else {
      await run(
        tools.docker,
        [
          "run",
          "--rm",
          "--network",
          "host",
          "-e",
          `PGPASSWORD=${source.password || ""}`,
          "-v",
          `${BACKUP_DIR}:/out`,
          "postgres:16",
          "pg_dump",
          "-Fc",
          "--no-owner",
          "--no-acl",
          "-h",
          source.host === "localhost" ? "127.0.0.1" : source.host,
          "-p",
          String(source.port),
          "-U",
          source.user,
          "-d",
          source.database,
          "-f",
          `/out/${filename}`,
        ],
        { onLog }
      );
    }
  });

  const stat = fs.statSync(file);
  const snapshot = {
    id: stamp,
    file: filename,
    createdAt: takenAt.toISOString(),
    sizeBytes: stat.size,
    source: publicConn(source),
    watermark,
  };
  const index = loadBackupIndex();
  index.snapshots = [snapshot, ...(index.snapshots || [])].slice(0, 20);
  saveBackupIndex(index);
  saveAppConfig({
    liveDatabase: cfg.liveDatabase || source,
    backup: { ...(cfg.backup || {}), lastSnapshotId: snapshot.id, lastSnapshotAt: snapshot.createdAt },
  });
  onLog?.(`Saved ${filename} (${(stat.size / 1024 / 1024).toFixed(1)} MB)\n`);
  return snapshot;
}

export async function ensureLocalPostgres({ onLog } = {}) {
  const docker = which("docker");
  if (!docker) throw new Error("Docker is required to stand up the local sandbox");
  onLog?.("Starting local Postgres on port 5433…\n");
  await run(docker, ["compose", "-f", COMPOSE_FILE, "up", "-d"], { onLog });
  const cfg = loadAppConfig();
  const local = cfg.localDatabase;
  for (let i = 0; i < 40; i++) {
    try {
      await pingDatabase(local);
      return { ok: true };
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error("Local Postgres did not become ready on 127.0.0.1:5433");
}

async function ensureDatabase(local, { onLog }) {
  await withDatabase({ ...local, database: "postgres" }, async (client) => {
    const res = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [local.database]);
    if (!res.rowCount) {
      if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(local.database)) {
        throw new Error("Local database name must be a simple identifier");
      }
      onLog?.(`Creating database ${local.database}…\n`);
      await client.query(`CREATE DATABASE ${local.database}`);
    }
  }).catch(async () => {
    // fall through — restore may still work if the compose DB already exists
  });
}

function resolveSnapshot(id) {
  const dev = getDevBackup();
  if (id === DEV_BACKUP_ID || (!id && !loadBackupIndex().snapshots?.length && dev)) {
    if (!dev) throw new Error("postgres.backup is not on this computer");
    return { snapshot: dev, file: DEV_BACKUP_FILE };
  }
  const index = loadBackupIndex();
  const snapshot = index.snapshots.find((s) => s.id === id) || index.snapshots[0];
  if (!snapshot) throw new Error("No snapshot to deploy");
  const file = path.join(BACKUP_DIR, snapshot.file);
  if (!fs.existsSync(file)) throw new Error(`Snapshot file missing: ${snapshot.file}`);
  return { snapshot, file };
}

export async function deploySnapshot(id, { onLog } = {}) {
  const cfg = loadAppConfig();
  const { snapshot, file } = resolveSnapshot(id);

  if (!cfg.liveDatabase) saveAppConfig({ liveDatabase: { ...cfg.database } });
  const local = cfg.localDatabase;
  await ensureLocalPostgres({ onLog });
  await ensureDatabase(local, { onLog });

  onLog?.(`Restoring ${snapshot.file} into ${local.host}:${local.port}/${local.database}…\n`);
  await withPgTools(async (tools) => {
    if (tools.restore) {
      await run(
        tools.restore,
        ["--clean", "--if-exists", "--no-owner", "--no-acl", ...pgArgs(local, ["-d", local.database, file])],
        { env: pgEnv(local), onLog }
      );
    } else {
      await run(
        tools.docker,
        [
          "run",
          "--rm",
          "--network",
          "host",
          "-e",
          `PGPASSWORD=${local.password || ""}`,
          "-v",
          `${path.dirname(file)}:/in`,
          "postgres:16",
          "pg_restore",
          "--clean",
          "--if-exists",
          "--no-owner",
          "--no-acl",
          "-h",
          "127.0.0.1",
          "-p",
          String(local.port),
          "-U",
          local.user,
          "-d",
          local.database,
          `/in/${path.basename(file)}`,
        ],
        { onLog }
      );
    }
  });

  saveAppConfig({
    database: { ...local },
    backup: { source: "local", lastSnapshotId: snapshot.id, lastSnapshotAt: snapshot.createdAt, deployedAt: new Date().toISOString() },
  });
  await resetPool();
  onLog?.("Switched the app to the local sandbox.\n");
  return { snapshot, using: publicConn(local), source: "local" };
}

export async function useSource(source) {
  const cfg = loadAppConfig();
  const next = source === "local" ? cfg.localDatabase : cfg.liveDatabase || cfg.database;
  if (!next) throw new Error(`No ${source} connection configured`);
  saveAppConfig({
    database: { ...next },
    backup: { ...(cfg.backup || {}), source },
  });
  await resetPool();
  return { source, using: publicConn(next) };
}

export async function backupStatus() {
  const cfg = loadAppConfig();
  const index = loadBackupIndex();
  const source = cfg.backup?.source || "live";
  const live = cfg.liveDatabase || (source === "live" ? cfg.database : null);
  const local = cfg.localDatabase;
  const latest = index.snapshots?.[0] || null;
  const devBackup = getDevBackup();

  let liveMark = null;
  let liveError = null;
  if (live) {
    try {
      liveMark = await readWatermark(live);
    } catch (err) {
      liveError = err.message;
    }
  }

  let localMark = null;
  let localError = null;
  try {
    localMark = await readWatermark(cfg.database);
  } catch (err) {
    localError = err.message;
  }

  const backupTime = latest?.watermark?.watermark || latest?.createdAt || null;
  const liveTime = liveMark?.watermark || liveMark?.serverNow || null;
  const lagMs =
    backupTime && liveTime ? new Date(liveTime).getTime() - new Date(backupTime).getTime() : null;
  const ageMs = latest?.createdAt ? Date.now() - new Date(latest.createdAt).getTime() : null;

  return {
    source,
    using: publicConn(cfg.database),
    live: publicConn(live || {}),
    local: publicConn(local),
    latest,
    snapshots: index.snapshots || [],
    devBackup,
    liveWatermark: liveMark,
    liveError,
    activeWatermark: localMark,
    activeError: localError,
    lag: formatLag(lagMs),
    snapshotAge: formatDuration(ageMs),
  };
}

export { META_PATH };
