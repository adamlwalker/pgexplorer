import fs from "node:fs";
import { LOCK_PATH, loadAppConfig } from "./config.js";

export function serviceUrl() {
  const cfg = loadAppConfig();
  const host = cfg.service.host || "127.0.0.1";
  const port = cfg.service.port || cfg.server.port || 3000;
  return `http://${host}:${port}`;
}

export function writeLock(mode, listen) {
  fs.writeFileSync(
    LOCK_PATH,
    JSON.stringify(
      {
        pid: process.pid,
        mode,
        url: listen,
        startedAt: new Date().toISOString(),
      },
      null,
      2
    )
  );
}

export function readLock() {
  if (!fs.existsSync(LOCK_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(LOCK_PATH, "utf8"));
  } catch {
    return null;
  }
}

export function clearLock() {
  if (fs.existsSync(LOCK_PATH)) fs.unlinkSync(LOCK_PATH);
}

export function lockAlive() {
  const lock = readLock();
  if (!lock?.pid) return null;
  try {
    process.kill(lock.pid, 0);
    return lock;
  } catch {
    clearLock();
    return null;
  }
}

export function requestStop() {
  const lock = lockAlive();
  if (!lock) return { ok: false, error: "No running service" };
  try {
    process.kill(lock.pid, "SIGTERM");
    return { ok: true, pid: lock.pid };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
