import fs from "node:fs";
import path from "node:path";
import express from "express";
import cors from "cors";
import { ROOT, loadAppConfig } from "./config.js";
import { pingDb } from "./db.js";
import { loadSchema, listTablesBrief, sampleSalesCategories } from "./schema.js";
import { loadMapping, resetMapping } from "./mapping.js";
import {
  ensureOllama,
  listModels,
  pickDefaultModel,
  setModel,
  ollamaRunning,
} from "./llm.js";
import { acceptSuggested, finalizeMapping, interpretSetupAnswer, setupContext } from "./setup.js";
import { ask, runSelect } from "./agent.js";
import { assertSafeSelect } from "./sql.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

function sse(res) {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();
  return (event, data) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };
}

app.get("/api/health", async (_req, res) => {
  const cfg = loadAppConfig();
  let db = { ok: false };
  try {
    db = await pingDb();
  } catch (err) {
    db = { ok: false, error: err.message };
  }
  const ollama = await ollamaRunning();
  res.json({
    ok: db.ok,
    db,
    ollama,
    model: cfg.ollama.model || null,
    mappingReady: Boolean(loadMapping()?.ready),
  });
});

app.get("/api/schema", async (req, res) => {
  try {
    const schema = await loadSchema({ force: req.query.refresh === "1" });
    const name = req.query.table;
    if (name) {
      const table = schema.tables[name];
      if (!table) return res.status(404).json({ error: `Unknown table ${name}` });
      return res.json(table);
    }
    res.json({
      scannedAt: schema.scannedAt,
      tables: listTablesBrief(schema),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/sales-categories", async (_req, res) => {
  try {
    res.json(await sampleSalesCategories());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/mapping", (_req, res) => {
  res.json({ mapping: loadMapping() });
});

app.get("/api/setup", async (_req, res) => {
  try {
    res.json(await setupContext());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/setup/accept-suggested", (_req, res) => {
  res.json({ mapping: acceptSuggested() });
});

app.post("/api/setup/answer", async (req, res) => {
  try {
    const { questionId, answer, draft } = req.body || {};
    if (!questionId || !answer) {
      return res.status(400).json({ error: "questionId and answer required" });
    }
    res.json(await interpretSetupAnswer({ questionId, answer, draft }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/setup/finalize", (req, res) => {
  try {
    const mapping = finalizeMapping(req.body?.mapping);
    res.json({ mapping });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/setup/reset", (_req, res) => {
  resetMapping();
  res.json({ ok: true });
});

app.get("/api/models", async (_req, res) => {
  try {
    await ensureOllama();
    const cfg = loadAppConfig();
    const models = await listModels();
    let selected = cfg.ollama.model;
    if (!selected) {
      selected = pickDefaultModel(models, selected);
      if (selected) setModel(selected);
    }
    res.json({ models, selected, running: true });
  } catch (err) {
    res.status(500).json({ error: err.message, running: false, models: [] });
  }
});

app.post("/api/models/select", (req, res) => {
  const name = req.body?.name;
  if (!name) return res.status(400).json({ error: "name required" });
  setModel(name);
  res.json({ selected: name });
});

app.post("/api/sql", async (req, res) => {
  try {
    const sql = assertSafeSelect(req.body?.sql || "");
    const result = await runSelect(sql, { limit: req.body?.limit || 500 });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/ask", async (req, res) => {
  const question = (req.body?.question || "").trim();
  if (!question) return res.status(400).json({ error: "question required" });
  const send = sse(res);
  try {
    await ask(question, {
      onEvent: send,
      limit: req.body?.limit || 500,
    });
  } catch (err) {
    send("error", { error: err.message });
  } finally {
    res.end();
  }
});

const isProd = process.env.NODE_ENV === "production";
if (isProd) {
  const dist = path.join(ROOT, "dist");
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(dist, "index.html"));
    });
  }
}

const port = loadAppConfig().server.port || 4782;
app.listen(port, "127.0.0.1", async () => {
  console.log(`PQ Explorer API on http://127.0.0.1:${port}`);
  try {
    await ensureOllama();
    const models = await listModels();
    const cfg = loadAppConfig();
    const selected = pickDefaultModel(models, cfg.ollama.model);
    if (selected && selected !== cfg.ollama.model) setModel(selected);
    console.log(`Ollama model: ${selected || "(none)"}`);
  } catch (err) {
    console.warn("Ollama not ready:", err.message);
  }
});
