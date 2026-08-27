import { createApp } from "./app.js";
import { loadAppConfig } from "./config.js";
import { ensureOllama, listModels, pickDefaultModel, setModel } from "./llm.js";
import { restartScheduler } from "./alerts.js";
import { writeLock, clearLock } from "./lock.js";
import { warmupRag } from "./rag.js";

const mode = process.env.PGEXPLORER_MODE === "service" ? "service" : "desktop";
const cfg = loadAppConfig();
const host = mode === "service" ? cfg.service.host || cfg.server.host : cfg.server.host;
const port = mode === "service" ? Number(cfg.service.port || cfg.server.port) : Number(cfg.server.port || 3000);
const bindHost = host === "192.168.1.8" ? "0.0.0.0" : host || "0.0.0.0";

const app = createApp({ mode });

const server = app.listen(port, bindHost, async () => {
  const advertised = cfg.server.advertiseHost || (bindHost === "0.0.0.0" ? "192.168.1.8" : bindHost);
  const url = `http://${advertised}:${port}`;
  writeLock(mode, url);
  console.log(`PG Explorer ${mode} on ${url} (bound ${bindHost}:${port})`);
  if (mode === "service") {
    console.log("MCP endpoint:", `${url}/mcp`);
  }
  restartScheduler();
  if (cfg.llm.provider === "ollama") {
    try {
      await ensureOllama();
      const models = await listModels();
      const selected = pickDefaultModel(models, cfg.ollama.model);
      if (selected && selected !== cfg.ollama.model) setModel(selected);
      console.log(`Ollama model: ${selected || "(none)"}`);
    } catch (err) {
      console.warn("Ollama not ready:", err.message);
    }
  } else {
    console.log(`LLM: OpenAI-compatible ${cfg.llm.openai.model} @ ${cfg.llm.openai.baseUrl}`);
  }
  warmupRag()
    .then((s) => {
      const names = (s.documents || []).map((d) => d.name).join(", ") || "none";
      console.log(`RAG: ${s.chunks} chunks from ${names}`);
    })
    .catch((err) => console.warn("RAG not ready:", err.message));
});

function shutdown() {
  clearLock();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
