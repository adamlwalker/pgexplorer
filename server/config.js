import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function deepMerge(a, b) {
  if (Array.isArray(b)) return b;
  if (b && typeof b === "object") {
    const out = { ...(a || {}) };
    for (const [k, v] of Object.entries(b)) out[k] = deepMerge(a?.[k], v);
    return out;
  }
  return b === undefined ? a : b;
}

export function loadAppConfig() {
  const defaults = readJson(path.join(root, "config", "default.json"));
  const localPath = path.join(root, "config", "local.json");
  if (!fs.existsSync(localPath)) return defaults;
  return deepMerge(defaults, readJson(localPath));
}

export function saveAppConfig(patch) {
  const localPath = path.join(root, "config", "local.json");
  const current = fs.existsSync(localPath) ? readJson(localPath) : {};
  const next = deepMerge(current, patch);
  fs.writeFileSync(localPath, JSON.stringify(next, null, 2));
  return loadAppConfig();
}

function publicDb(database = {}) {
  return {
    host: database.host,
    port: database.port,
    database: database.database,
    user: database.user,
    passwordSet: Boolean(database.password),
  };
}

export function publicConfig() {
  const cfg = loadAppConfig();
  return {
    database: publicDb(cfg.database),
    llm: {
      provider: cfg.llm.provider,
      openai: {
        baseUrl: cfg.llm.openai.baseUrl,
        model: cfg.llm.openai.model,
        apiKeySet: Boolean(cfg.llm.openai.apiKey),
      },
    },
    ollama: {
      host: cfg.ollama.host,
      model: cfg.ollama.model,
      numCtx: cfg.ollama.numCtx,
      temperature: cfg.ollama.temperature,
    },
    server: cfg.server,
    service: cfg.service,
    liveDatabase: publicDb(cfg.liveDatabase),
    localDatabase: publicDb(cfg.localDatabase),
    backup: {
      source: cfg.backup?.source || "live",
      lastSnapshotId: cfg.backup?.lastSnapshotId || null,
      lastSnapshotAt: cfg.backup?.lastSnapshotAt || null,
      deployedAt: cfg.backup?.deployedAt || null,
    },
    auth: {
      mode: cfg.auth.mode,
      basic: { username: cfg.auth.basic.username, passwordSet: Boolean(cfg.auth.basic.password) },
      entra: {
        tenantId: cfg.auth.entra.tenantId,
        clientId: cfg.auth.entra.clientId,
        clientSecretSet: Boolean(cfg.auth.entra.clientSecret),
        redirectUri: cfg.auth.entra.redirectUri,
      },
    },
  };
}

export const ROOT = root;
export const MAPPING_PATH = path.join(root, "config", "mapping.json");
export const SUGGESTED_MAPPING_PATH = path.join(root, "config", "mapping.suggested.json");
export const ALERTS_PATH = path.join(root, "config", "alerts.json");
export const ASK_HISTORY_PATH = path.join(root, "config", "ask-history.json");
export const LOCK_PATH = path.join(root, "config", "service.lock");
export const PROTOCOL_VERSION = "2026-07-28";
