import { useEffect, useState } from "react";
import { api } from "./api.js";
import Setup from "./components/Setup.jsx";
import Workbench from "./components/Workbench.jsx";
import SchemaView from "./components/SchemaView.jsx";
import ModelsView from "./components/ModelsView.jsx";
import ConfigView from "./components/ConfigView.jsx";
import AlertsView from "./components/AlertsView.jsx";
import ReportsView from "./components/ReportsView.jsx";
import BackupView from "./components/BackupView.jsx";

export default function App() {
  const [view, setView] = useState("ask");
  const [health, setHealth] = useState(null);
  const [mappingReady, setMappingReady] = useState(true);
  const [popup, setPopup] = useState(null);

  async function refreshHealth() {
    try {
      const h = await api.health();
      setHealth(h);
      setMappingReady(h.mappingReady !== false);
      if (h.serviceLock?.mode === "service") setView((v) => (v === "ask" ? "config" : v));
    } catch (err) {
      setHealth({ ok: false, error: err.message });
    }
  }

  useEffect(() => {
    refreshHealth();
    const id = setInterval(refreshHealth, 15000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const poll = setInterval(async () => {
      try {
        const data = await api.alerts();
        const fired = (data.history || []).find((h) => h.fired && Date.now() - Date.parse(h.ranAt) < 20000);
        if (fired) setPopup(fired);
      } catch {
        // ignore
      }
    }, 20000);
    return () => clearInterval(poll);
  }, []);

  const serviceLock = health?.serviceLock;
  const headlessClient = serviceLock?.mode === "service";

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          MIS workbench
          <strong>PG Explorer</strong>
          <span>PrintSmith · {health?.localDate || "local"}</span>
        </div>
        <nav className="nav">
          {!headlessClient && (
            <>
              <button className={view === "ask" ? "active" : ""} onClick={() => setView("ask")}>
                Ask
              </button>
              <button className={view === "alerts" ? "active" : ""} onClick={() => setView("alerts")}>
                Alerts
              </button>
              <button className={view === "reports" ? "active" : ""} onClick={() => setView("reports")}>
                Reports
              </button>
            </>
          )}
        </nav>
        <div className="rail-dock">
        <div className="nav-heading">Config</div>
        <nav className="nav nav-config">
          <button className={view === "config" ? "active" : ""} onClick={() => setView("config")}>
            Configuration
          </button>
          {!headlessClient && (
            <>
              <button className={view === "setup" ? "active" : ""} onClick={() => setView("setup")}>
                Domain
              </button>
              <button className={view === "backup" ? "active" : ""} onClick={() => setView("backup")}>
                Backup
              </button>
              <button className={view === "schema" ? "active" : ""} onClick={() => setView("schema")}>
                Schema
              </button>
              <button className={view === "models" ? "active" : ""} onClick={() => setView("models")}>
                Ollama
              </button>
            </>
          )}
        </nav>
        <div className="rail-status">
          <div>
            <i className={`dot ${health?.db?.ok ? "ok" : "bad"}`} />
            {health?.error
              ? `API unreachable · ${health.error}`
              : health?.db?.ok
                ? `Postgres · ${health.db.db}${health.backup?.source === "local" ? " (local)" : ""}`
                : "Database offline"}
          </div>
          {health?.backup?.source === "local" && (
            <div>
              <i className={`dot ${health.backup.lag?.ms > 3600000 ? "bad" : "ok"}`} />
              {health.backup.lag?.label || "Local copy"}
            </div>
          )}
          <div>
            <i className={`dot ${health?.llm?.provider === "openai" || health?.ollama ? "ok" : "bad"}`} />
            {health?.llm?.provider === "openai"
              ? `OpenAI · ${health.llm.model}`
              : health?.ollama
                ? health.model || "Ollama ready"
                : "Ollama offline"}
          </div>
          <div>
            <i className={`dot ${mappingReady ? "ok" : ""}`} />
            {mappingReady ? "PrintSmith map loaded" : "Map missing"}
          </div>
          {health?.listen?.advertiseHost && (
            <div className="muted" style={{ marginTop: 8 }}>
              LAN http://{health.listen.advertiseHost}:{health.listen.port || 8080}
            </div>
          )}
          <div className="muted" style={{ marginTop: 8 }}>
            Today {health?.now ? health.now.slice(0, 10) : "—"}
          </div>
        </div>
        </div>
      </aside>
      <section className="main">
        {view === "config" && <ConfigView onSaved={refreshHealth} serviceLock={serviceLock} />}
        {!headlessClient && view === "setup" && <Setup />}
        {!headlessClient && view === "ask" && <Workbench />}
        {!headlessClient && view === "backup" && <BackupView onChanged={refreshHealth} />}
        {!headlessClient && view === "alerts" && <AlertsView />}
        {!headlessClient && view === "reports" && <ReportsView />}
        {!headlessClient && view === "schema" && <SchemaView />}
        {!headlessClient && view === "models" && <ModelsView onChange={refreshHealth} />}
      </section>
      {popup && (
        <div className="modal" onClick={() => setPopup(null)}>
          <div className="card stack" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640, margin: "12vh auto" }}>
            <strong>Alert: {popup.name}</strong>
            <p>{popup.count} row(s). Check the Alerts panel for the full list.</p>
            <button className="btn" onClick={() => { setPopup(null); setView("alerts"); }}>Open alerts</button>
          </div>
        </div>
      )}
    </div>
  );
}
