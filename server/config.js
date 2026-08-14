import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function loadAppConfig() {
  const defaults = readJson(path.join(root, "config", "default.json"));
  const localPath = path.join(root, "config", "local.json");
  if (fs.existsSync(localPath)) {
    const local = readJson(localPath);
    return {
      ...defaults,
      ...local,
      database: { ...defaults.database, ...(local.database || {}) },
      ollama: { ...defaults.ollama, ...(local.ollama || {}) },
      server: { ...defaults.server, ...(local.server || {}) },
    };
  }
  return defaults;
}

export function saveAppConfig(patch) {
  const localPath = path.join(root, "config", "local.json");
  const current = fs.existsSync(localPath) ? readJson(localPath) : {};
  const next = {
    ...current,
    ...patch,
    database: { ...(current.database || {}), ...(patch.database || {}) },
    ollama: { ...(current.ollama || {}), ...(patch.ollama || {}) },
    server: { ...(current.server || {}), ...(patch.server || {}) },
  };
  fs.writeFileSync(localPath, JSON.stringify(next, null, 2));
  return next;
}

export const ROOT = root;
export const MAPPING_PATH = path.join(root, "config", "mapping.json");
export const SUGGESTED_MAPPING_PATH = path.join(root, "config", "mapping.suggested.json");
