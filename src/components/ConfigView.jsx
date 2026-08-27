import { useEffect, useState } from "react";
import { api } from "../api.js";

const empty = {
  database: { host: "localhost", port: 5432, database: "printsmith_db", user: "printsmith", password: "" },
  llm: { provider: "ollama", openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", apiKey: "" } },
  ollama: { host: "http://127.0.0.1:11434", model: "phi4-mini:latest", temperature: 0.1, numCtx: 16384 },
  server: { host: "0.0.0.0", port: 3000, advertiseHost: "printsmith.copyquik.com", serveUi: true },
  service: { host: "192.168.1.8", port: 3000 },
  auth: {
    mode: "none",
    basic: { username: "admin", password: "" },
    entra: { tenantId: "", clientId: "", clientSecret: "", redirectUri: "http://localhost:3000/api/auth/entra/callback" },
  },
};

export default function ConfigView({ onSaved, serviceLock }) {
  const [form, setForm] = useState(empty);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [dbTest, setDbTest] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.config().then((c) => {
      setForm({
        ...empty,
        ...c,
        database: { ...empty.database, ...c.database, password: "" },
        llm: { ...empty.llm, ...c.llm, openai: { ...empty.llm.openai, ...c.llm?.openai, apiKey: "" } },
        auth: {
          ...empty.auth,
          ...c.auth,
          basic: { ...empty.auth.basic, ...c.auth?.basic, password: "" },
          entra: { ...empty.auth.entra, ...c.auth?.entra, clientSecret: "" },
        },
      });
    }).catch((err) => setError(err.message));
  }, []);

  function set(path, value) {
    setForm((prev) => {
      const next = structuredClone(prev);
      const parts = path.split(".");
      let cur = next;
      for (const p of parts.slice(0, -1)) cur = cur[p];
      cur[parts[parts.length - 1]] = value;
      return next;
    });
  }

  function payload() {
    const body = structuredClone(form);
    if (!body.database.password) delete body.database.password;
    if (!body.llm.openai.apiKey) delete body.llm.openai.apiKey;
    if (!body.auth.basic.password) delete body.auth.basic.password;
    if (!body.auth.entra.clientSecret) delete body.auth.entra.clientSecret;
    body.database.port = Number(body.database.port);
    body.server.port = Number(body.server.port);
    body.service.port = Number(body.service.port);
    body.ollama.numCtx = Number(body.ollama.numCtx);
    body.ollama.temperature = Number(body.ollama.temperature);
    body.server.serveUi = Boolean(body.server.serveUi);
    return body;
  }

  async function save() {
    setBusy(true);
    setError("");
    try {
      await api.saveConfig(payload());
      setNote("Saved. Restart the service process if listen address or auth mode changed.");
      onSaved?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function testDb() {
    setBusy(true);
    setDbTest(null);
    try {
      await api.saveConfig(payload());
      const r = await api.testDb();
      setDbTest(r.ok
        ? { ok: true, text: `Connected to ${r.db} as ${r.user}` }
        : { ok: false, text: r.error || "Connection failed" });
    } catch (err) {
      setDbTest({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function stopHeadless() {
    setBusy(true);
    try {
      const r = await api.stopService();
      setNote(r.ok ? "Stop signal sent. Relaunch the desktop app." : r.error);
      onSaved?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="topbar">
        <div>
          <h1>Configuration</h1>
          <p>Database, LLM, network listen address, and authentication. Defaults match the shop PrintSmith server.</p>
        </div>
      </header>
      <div className="stage stack">
        {serviceLock?.mode === "service" && (
          <div className="card stack">
            <div className="q-index">Headless service is running</div>
            <p>
              PID {serviceLock.pid} at {serviceLock.url}. This window is configuration-only until you stop the service.
            </p>
            <button className="btn accent" disabled={busy} onClick={stopHeadless}>
              Stop headless mode and return to the desktop client
            </button>
          </div>
        )}

        <div className="card stack">
          <strong>PostgreSQL</strong>
          <div className="form-grid">
            <label>Host<input value={form.database.host} onChange={(e) => set("database.host", e.target.value)} /></label>
            <label>Port<input value={form.database.port} onChange={(e) => set("database.port", e.target.value)} /></label>
            <label>Database<input value={form.database.database} onChange={(e) => set("database.database", e.target.value)} /></label>
            <label>User<input value={form.database.user} onChange={(e) => set("database.user", e.target.value)} /></label>
            <label>Password<input type="password" placeholder="unchanged if blank" value={form.database.password} onChange={(e) => set("database.password", e.target.value)} /></label>
          </div>
          <div className="row-actions">
            <button className="btn ghost" disabled={busy} onClick={testDb}>
              {busy ? "Testing…" : "Test connection"}
            </button>
            {dbTest && (
              <span className={dbTest.ok ? "export-note" : "err"}>{dbTest.text}</span>
            )}
          </div>
        </div>

        <div className="card stack">
          <strong>Language model</strong>
          <label>
            Provider
            <select value={form.llm.provider} onChange={(e) => set("llm.provider", e.target.value)}>
              <option value="ollama">Local Ollama</option>
              <option value="openai">External OpenAI-compatible (disables local LLM)</option>
            </select>
          </label>
          {form.llm.provider === "openai" ? (
            <div className="form-grid">
              <label>Base URL<input value={form.llm.openai.baseUrl} onChange={(e) => set("llm.openai.baseUrl", e.target.value)} /></label>
              <label>Model<input value={form.llm.openai.model} onChange={(e) => set("llm.openai.model", e.target.value)} /></label>
              <label>API key<input type="password" placeholder="unchanged if blank" value={form.llm.openai.apiKey} onChange={(e) => set("llm.openai.apiKey", e.target.value)} /></label>
            </div>
          ) : (
            <div className="form-grid">
              <label>Ollama host<input value={form.ollama.host} onChange={(e) => set("ollama.host", e.target.value)} /></label>
              <label>Temperature<input value={form.ollama.temperature} onChange={(e) => set("ollama.temperature", e.target.value)} /></label>
              <label>Context window<input value={form.ollama.numCtx} onChange={(e) => set("ollama.numCtx", e.target.value)} /></label>
            </div>
          )}
        </div>

        <div className="card stack">
          <strong>Network / desktop UI</strong>
          <p className="muted">Preferred LAN workbench: <code>npm start</code> after <code>npm run build</code>. Default listen port is 3000 (printsmith.copyquik.com:3000).</p>
          <div className="form-grid">
            <label>Listen host<input value={form.server.host} onChange={(e) => set("server.host", e.target.value)} /></label>
            <label>Listen port<input value={form.server.port} onChange={(e) => set("server.port", e.target.value)} /></label>
            <label>Advertise host<input value={form.server.advertiseHost} onChange={(e) => set("server.advertiseHost", e.target.value)} /></label>
            <label className="check">
              <input type="checkbox" checked={Boolean(form.server.serveUi)} onChange={(e) => set("server.serveUi", e.target.checked)} />
              Serve the web UI over the network
            </label>
          </div>
        </div>

        <div className="card stack">
          <strong>Headless MCP service</strong>
          <p className="muted">
            MCP-only process (no HTML). Launch with <code>npm run service</code>. Do not use this for the shop UI —
            the LAN workbench above is the usual production server. JSON / MCP only.
          </p>
          <div className="form-grid">
            <label>Service host / IP<input value={form.service.host} onChange={(e) => set("service.host", e.target.value)} /></label>
            <label>Service port<input value={form.service.port} onChange={(e) => set("service.port", e.target.value)} /></label>
          </div>
        </div>

        <div className="card stack">
          <strong>Authentication</strong>
          <label>
            Mode
            <select value={form.auth.mode} onChange={(e) => set("auth.mode", e.target.value)}>
              <option value="none">No auth</option>
              <option value="basic">Basic auth (single user)</option>
              <option value="entra">Single-tenant Microsoft Entra ID</option>
            </select>
          </label>
          {form.auth.mode === "basic" && (
            <div className="form-grid">
              <label>Username<input value={form.auth.basic.username} onChange={(e) => set("auth.basic.username", e.target.value)} /></label>
              <label>Password<input type="password" placeholder="unchanged if blank" value={form.auth.basic.password} onChange={(e) => set("auth.basic.password", e.target.value)} /></label>
            </div>
          )}
          {form.auth.mode === "entra" && (
            <div className="form-grid">
              <label>Tenant ID<input value={form.auth.entra.tenantId} onChange={(e) => set("auth.entra.tenantId", e.target.value)} /></label>
              <label>Client ID<input value={form.auth.entra.clientId} onChange={(e) => set("auth.entra.clientId", e.target.value)} /></label>
              <label>Client secret<input type="password" placeholder="unchanged if blank" value={form.auth.entra.clientSecret} onChange={(e) => set("auth.entra.clientSecret", e.target.value)} /></label>
              <label>Redirect URI<input value={form.auth.entra.redirectUri} onChange={(e) => set("auth.entra.redirectUri", e.target.value)} /></label>
            </div>
          )}
        </div>

        {error && <div className="err">{error}</div>}
        {note && <div className="export-note">{note}</div>}
        <div className="row-actions">
          <button className="btn accent" disabled={busy} onClick={save}>Save configuration</button>
        </div>
      </div>
    </>
  );
}
