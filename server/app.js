import fs from "node:fs";
import path from "node:path";
import express from "express";
import cors from "cors";
import { ROOT, loadAppConfig, saveAppConfig, publicConfig, PROTOCOL_VERSION } from "./config.js";
import { pingDb, resetPool } from "./db.js";
import { loadSchema, listTablesBrief, sampleSalesCategories } from "./schema.js";
import { loadMapping, resetMapping, ensureMapping } from "./mapping.js";
import { DOMAIN_FACTS, CORE_TABLES } from "./printsmith.js";
import {
  ensureOllama,
  listModels,
  pickDefaultModel,
  setModel,
  ollamaRunning,
  stopOllama,
  pullModel,
  removeModel,
  activeLlm,
} from "./llm.js";
import { acceptSuggested, finalizeMapping, interpretSetupAnswer, setupContext } from "./setup.js";
import { ask, runSelect } from "./agent.js";
import { askDocs, ragStatus, ensureIndex } from "./rag.js";
import { assertSafeSelect } from "./sql.js";
import { authMiddleware, mountAuth } from "./auth.js";
import { mountMcp } from "./mcp.js";
import { loadAlerts, saveAlerts, runAlert, alertHistory, restartScheduler } from "./alerts.js";
import { runReport, listReports } from "./reports.js";
import { saveReportPrefs } from "./reportPrefs.js";
import { lockAlive, requestStop } from "./lock.js";
import { backupStatus, createSnapshot, deploySnapshot, useSource } from "./backup.js";
import { loadAskHistory, rememberAsk, clearAskHistory } from "./history.js";

export function createApp({ mode = "desktop" } = {}) {
  ensureMapping();
  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: "4mb" }));
  app.use(authMiddleware);
  mountAuth(app);
  mountMcp(app);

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
    const llm = activeLlm();
    let db = { ok: false };
    try {
      db = await pingDb();
    } catch (err) {
      db = { ok: false, error: err.message };
    }
    const ollama = llm.provider === "ollama" ? await ollamaRunning() : false;
    res.json({
      ok: db.ok,
      mode,
      protocolVersion: PROTOCOL_VERSION,
      now: new Date().toISOString(),
      localDate: new Date().toLocaleString(),
      db,
      ollama,
      llm,
      model: llm.model || null,
      mappingReady: true,
      serveUi: mode === "desktop" && cfg.server.serveUi,
      listen: { host: cfg.server.host, port: cfg.server.port, advertiseHost: cfg.server.advertiseHost },
      serviceLock: lockAlive(),
      authMode: cfg.auth.mode,
      backup: await backupStatus().catch((err) => ({ error: err.message })),
      rag: ragStatus(),
    });
  });

  app.get("/api/rag", async (_req, res) => {
    try {
      await ensureIndex();
      res.json(ragStatus());
    } catch (err) {
      res.status(500).json({ ready: false, error: err.message, documents: [], chunks: 0 });
    }
  });

  app.get("/api/config", (_req, res) => {
    res.json(publicConfig());
  });

  app.post("/api/config", async (req, res) => {
    try {
      const next = saveAppConfig(req.body || {});
      await resetPool();
      restartScheduler();
      res.json({ ok: true, config: publicConfig(), applied: Boolean(next) });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get("/api/backup", async (_req, res) => {
    try {
      res.json(await backupStatus());
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/backup/snapshot", async (_req, res) => {
    const send = sse(res);
    try {
      const snapshot = await createSnapshot({ onLog: (chunk) => send("progress", { chunk }) });
      send("done", { snapshot, status: await backupStatus() });
    } catch (err) {
      send("error", { error: err.message });
    } finally {
      res.end();
    }
  });

  app.post("/api/backup/deploy", async (req, res) => {
    const send = sse(res);
    try {
      const result = await deploySnapshot(req.body?.id, { onLog: (chunk) => send("progress", { chunk }) });
      send("done", { ...result, status: await backupStatus() });
    } catch (err) {
      send("error", { error: err.message });
    } finally {
      res.end();
    }
  });

  app.post("/api/backup/use", async (req, res) => {
    try {
      res.json({ ...(await useSource(req.body?.source)), status: await backupStatus() });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post("/api/config/test-db", async (_req, res) => {
    try {
      await resetPool();
      res.json(await pingDb());
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post("/api/service/stop", (_req, res) => {
    if (mode === "service") {
      res.json({ ok: true, stopping: true });
      setTimeout(() => process.exit(0), 250);
      return;
    }
    res.json(requestStop());
  });

  if (mode === "service") {
    app.use((req, res, next) => {
      if (req.path === "/mcp" || req.path.startsWith("/api/")) return next();
      res.status(404).json({ error: "Headless service mode — JSON/MCP only", endpoint: "/mcp" });
    });
    return app;
  }

  app.get("/api/schema", async (req, res) => {
    try {
      const schema = await loadSchema({ force: req.query.refresh === "1" });
      const name = req.query.table;
      if (name) {
        const table = schema.tables[name];
        if (!table) return res.status(404).json({ error: `Unknown table ${name}` });
        return res.json(table);
      }
      res.json({ scannedAt: schema.scannedAt, tables: listTablesBrief(schema) });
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

  app.get("/api/mapping", (_req, res) => res.json({ mapping: loadMapping(), facts: DOMAIN_FACTS, coreTables: CORE_TABLES }));

  app.get("/api/setup", async (_req, res) => {
    try {
      res.json(await setupContext());
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app.post("/api/setup/accept-suggested", (_req, res) => res.json({ mapping: acceptSuggested() }));
  app.post("/api/setup/answer", async (req, res) => {
    try {
      const { questionId, answer, draft } = req.body || {};
      if (!questionId || !answer) return res.status(400).json({ error: "questionId and answer required" });
      res.json(await interpretSetupAnswer({ questionId, answer, draft }));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app.post("/api/setup/finalize", (req, res) => {
    try {
      res.json({ mapping: finalizeMapping(req.body?.mapping) });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app.post("/api/setup/reset", (_req, res) => {
    res.json({ mapping: resetMapping() });
  });

  app.get("/api/models", async (_req, res) => {
    try {
      const running = await ollamaRunning();
      const models = running ? await listModels() : [];
      const cfg = loadAppConfig();
      let selected = cfg.ollama.model;
      if (running && !selected) {
        selected = pickDefaultModel(models, selected);
        if (selected) setModel(selected);
      }
      res.json({ models, selected, running, provider: loadAppConfig().llm.provider });
    } catch (err) {
      res.status(500).json({ error: err.message, running: false, models: [] });
    }
  });

  app.post("/api/models/select", (req, res) => {
    if (!req.body?.name) return res.status(400).json({ error: "name required" });
    setModel(req.body.name);
    res.json({ selected: req.body.name });
  });

  app.post("/api/models/start", async (_req, res) => {
    res.json(await ensureOllama());
  });

  app.post("/api/models/stop", async (_req, res) => {
    res.json(await stopOllama());
  });

  app.post("/api/models/pull", async (req, res) => {
    const send = sse(res);
    try {
      await pullModel(req.body?.name || req.body?.url, (chunk) => send("progress", { chunk }));
      send("done", { ok: true, models: await listModels() });
    } catch (err) {
      send("error", { error: err.message });
    } finally {
      res.end();
    }
  });

  app.post("/api/models/remove", async (req, res) => {
    try {
      res.json(await removeModel(req.body?.name));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post("/api/sql", async (req, res) => {
    try {
      res.json(await runSelect(assertSafeSelect(req.body?.sql || ""), { limit: req.body?.limit || 500 }));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post("/api/ask", async (req, res) => {
    const question = (req.body?.question || "").trim();
    if (!question) return res.status(400).json({ error: "question required" });
    const printsmithQuestion = Boolean(req.body?.printsmithQuestion);
    const send = sse(res);
    try {
      send("history", { questions: rememberAsk(question) });
      if (printsmithQuestion) {
        await askDocs(question, { onEvent: send });
      } else {
        await ask(question, { onEvent: send, limit: req.body?.limit || 500 });
      }
    } catch (err) {
      send("error", { error: err.message });
    } finally {
      res.end();
    }
  });

  app.get("/api/ask-history", (_req, res) => {
    res.json({ questions: loadAskHistory() });
  });
  app.delete("/api/ask-history", (_req, res) => {
    res.json({ questions: clearAskHistory() });
  });

  app.get("/api/alerts", (_req, res) => {
    res.json({ alerts: loadAlerts(), history: alertHistory() });
  });
  app.put("/api/alerts", (req, res) => {
    res.json({ alerts: saveAlerts(req.body?.alerts || []) });
  });
  app.post("/api/alerts/:id/run", async (req, res) => {
    try {
      const alert = loadAlerts().find((a) => a.id === req.params.id);
      if (!alert) return res.status(404).json({ error: "Unknown alert" });
      res.json(await runAlert(alert));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get("/api/reports", (_req, res) => res.json(listReports()));
  app.put("/api/reports/prefs", (req, res) => {
    res.json(saveReportPrefs({ hidden: req.body?.hidden || [] }));
  });
  app.post("/api/reports/:id", async (req, res) => {
    try {
      res.json(
        await runReport(req.params.id, {
          period: req.body?.period,
          unlimited: Boolean(req.body?.unlimited),
        })
      );
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  const dist = path.join(ROOT, "dist");
  const cfg = loadAppConfig();
  app.get("/guide.html", (_req, res) => {
    res.sendFile(path.join(ROOT, "guide.html"));
  });
  if (cfg.server.serveUi && fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(dist, "index.html"));
    });
  }

  return app;
}
