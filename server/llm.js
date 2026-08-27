import { spawn } from "node:child_process";
import { loadAppConfig, saveAppConfig } from "./config.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function ollamaBase() {
  return loadAppConfig().ollama.host.replace(/\/$/, "");
}

export async function ollamaTags() {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 2500);
  try {
    const res = await fetch(`${ollamaBase()}/api/tags`, { signal: ac.signal });
    if (!res.ok) throw new Error(`Ollama tags failed: ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function ollamaRunning() {
  try {
    await ollamaTags();
    return true;
  } catch {
    return false;
  }
}

export async function ensureOllama() {
  if (await ollamaRunning()) return { started: false, running: true };
  spawn("ollama", ["serve"], { detached: true, stdio: "ignore" }).unref();
  for (let i = 0; i < 30; i++) {
    await sleep(500);
    if (await ollamaRunning()) return { started: true, running: true };
  }
  return { started: true, running: false };
}

export async function stopOllama() {
  try {
    await fetch(`${ollamaBase()}/api/version`);
  } catch {
    return { running: false };
  }
  if (process.platform === "win32") {
    spawn("taskkill", ["/IM", "ollama.exe", "/F"], { stdio: "ignore" });
  } else {
    spawn("pkill", ["-f", "ollama serve"], { stdio: "ignore" });
  }
  for (let i = 0; i < 20; i++) {
    await sleep(250);
    if (!(await ollamaRunning())) return { running: false };
  }
  return { running: await ollamaRunning() };
}

export async function listModels() {
  if (!(await ollamaRunning())) return [];
  const data = await ollamaTags();
  return (data.models || []).map((m) => ({
    name: m.name,
    size: m.size,
    modified: m.modified_at,
    digest: m.digest,
    details: m.details,
  }));
}

export function parseOllamaRef(input) {
  const raw = String(input || "").trim();
  if (!raw) throw new Error("Model name or ollama.com URL required");
  try {
    const url = new URL(raw);
    if (!/ollama\.com$/i.test(url.hostname)) return raw;
    const parts = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean);
    const library = parts[0] === "library" ? parts.slice(1) : parts;
    return library.join("/");
  } catch {
    return raw.replace(/^ollama pull\s+/i, "").trim();
  }
}

export function pullModel(nameOrUrl, onLine) {
  const name = parseOllamaRef(nameOrUrl);
  return new Promise((resolve, reject) => {
    const child = spawn("ollama", ["pull", name], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    const handle = (buf) => {
      const text = buf.toString();
      out += text;
      if (onLine) onLine(text);
    };
    child.stdout.on("data", handle);
    child.stderr.on("data", handle);
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve({ name, output: out });
      else reject(new Error(`ollama pull failed (${code}): ${out.slice(-400)}`));
    });
  });
}

export async function removeModel(name) {
  const child = spawn("ollama", ["rm", name]);
  await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ollama rm failed: ${code}`))));
  });
  const cfg = loadAppConfig();
  if (cfg.ollama.model === name) saveAppConfig({ ollama: { model: "" } });
  return { removed: name };
}

export function pickDefaultModel(models, configured) {
  if (configured && models.some((m) => m.name === configured)) return configured;
  const prefer = [/phi4/i, /coder/i, /qwen2\.5/i, /qwen3\.5.*9b/i, /qwen/i, /llama3/i, /gemma/i];
  for (const re of prefer) {
    const hit = models.find((m) => re.test(m.name));
    if (hit) return hit.name;
  }
  return models[0]?.name || "";
}

export async function setModel(name) {
  saveAppConfig({ ollama: { model: name } });
  return name;
}

function stripThink(text) {
  return String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<\|?think\|>[\s\S]*?<\|?\/think\|>/gi, "")
    .trim();
}

async function chatOllama({ messages, model, temperature, format }) {
  const cfg = loadAppConfig();
  const chosen = model || cfg.ollama.model;
  if (!chosen) throw new Error("No Ollama model selected");
  const body = {
    model: chosen,
    messages,
    stream: false,
    think: false,
    options: {
      temperature: temperature ?? cfg.ollama.temperature ?? 0.1,
      num_ctx: cfg.ollama.numCtx || 16384,
    },
  };
  if (format) body.format = format;
  const res = await fetch(`${ollamaBase()}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Ollama chat failed (${res.status}): ${errText.slice(0, 400)}`);
  }
  const data = await res.json();
  return { model: chosen, provider: "ollama", text: stripThink(data.message?.content || ""), raw: data };
}

async function chatOpenAI({ messages, model, temperature, format }) {
  const cfg = loadAppConfig();
  const oai = cfg.llm.openai;
  if (!oai.apiKey) throw new Error("OpenAI-compatible API key is not set");
  const chosen = model || oai.model;
  const payload = {
    model: chosen,
    messages,
    temperature: temperature ?? cfg.ollama.temperature ?? 0.1,
  };
  if (format === "json") payload.response_format = { type: "json_object" };
  const res = await fetch(`${oai.baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${oai.apiKey}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI-compatible chat failed (${res.status}): ${errText.slice(0, 400)}`);
  }
  const data = await res.json();
  return {
    model: chosen,
    provider: "openai",
    text: stripThink(data.choices?.[0]?.message?.content || ""),
    raw: data,
  };
}

export async function chat(opts) {
  const cfg = loadAppConfig();
  if (cfg.llm.provider === "openai") return chatOpenAI(opts);
  return chatOllama(opts);
}

export function parseJsonLoose(text) {
  if (!text) throw new Error("Empty model response");
  const cleaned = stripThink(text).trim();
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fence ? fence[1] : cleaned;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("No JSON object in model response");
  return JSON.parse(candidate.slice(start, end + 1));
}

export function activeLlm() {
  const cfg = loadAppConfig();
  if (cfg.llm.provider === "openai") {
    return { provider: "openai", model: cfg.llm.openai.model, host: cfg.llm.openai.baseUrl };
  }
  return { provider: "ollama", model: cfg.ollama.model, host: cfg.ollama.host };
}
