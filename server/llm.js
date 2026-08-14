import { spawn } from "node:child_process";
import { loadAppConfig, saveAppConfig } from "./config.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function ollamaBase() {
  return loadAppConfig().ollama.host.replace(/\/$/, "");
}

export async function ollamaTags() {
  const res = await fetch(`${ollamaBase()}/api/tags`);
  if (!res.ok) throw new Error(`Ollama tags failed: ${res.status}`);
  return res.json();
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

export async function listModels() {
  await ensureOllama();
  const data = await ollamaTags();
  return (data.models || []).map((m) => ({
    name: m.name,
    size: m.size,
    modified: m.modified_at,
    digest: m.digest,
    details: m.details,
  }));
}

export function pickDefaultModel(models, configured) {
  if (configured && models.some((m) => m.name === configured)) return configured;
  const prefer = [
    /coder/i,
    /qwen2\.5/i,
    /qwen3\.5.*9b/i,
    /qwen/i,
    /llama3/i,
    /gemma/i,
  ];
  for (const re of prefer) {
    const hit = models.find((m) => re.test(m.name));
    if (hit) return hit.name;
  }
  return models[0]?.name || "";
}

export async function setModel(name) {
  const cfg = loadAppConfig();
  cfg.ollama.model = name;
  saveAppConfig({ ollama: { model: name } });
  return name;
}

function stripThink(text) {
  return String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<\|?think\|>[\s\S]*?<\|?\/think\|>/gi, "")
    .trim();
}

export async function chat({ messages, model, temperature, format, onToken }) {
  const cfg = loadAppConfig();
  const chosen = model || cfg.ollama.model;
  if (!chosen) throw new Error("No Ollama model selected");

  const body = {
    model: chosen,
    messages,
    stream: Boolean(onToken),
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

  if (!onToken) {
    const data = await res.json();
    return {
      model: chosen,
      text: stripThink(data.message?.content || ""),
      raw: data,
    };
  }

  let text = "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() || "";
    for (const line of lines) {
      if (!line.trim()) continue;
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      const chunk = ev.message?.content || "";
      if (chunk) {
        text += chunk;
        onToken(chunk);
      }
    }
  }
  return { model: chosen, text: stripThink(text) };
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
