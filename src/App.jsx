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

function Icon({ children }) {
  return (
    <svg className="nav-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

const ICONS = {
  ask: (
    <Icon>
      <path d="M4.5 12a7.5 7.5 0 1 1 3.2 6.1L4 20l.9-3.2A7.5 7.5 0 0 1 4.5 12Z" />
      <path d="M8.5 11h7M8.5 14h4.5" />
    </Icon>
  ),
  reports: (
    <Icon>
      <path d="M5 19V9M10 19V5M15 19v-7M20 19V8" />
    </Icon>
  ),
  alerts: (
    <Icon>
      <path d="M12 4a6 6 0 0 1 6 6c0 5 2 6 2 6H4s2-1 2-6a6 6 0 0 1 6-6Z" />
      <path d="M10 19a2 2 0 0 0 4 0" />
    </Icon>
  ),
  config: (
    <Icon>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 4v2M12 18v2M4 12h2M18 12h2M6.2 6.2l1.4 1.4M16.4 16.4l1.4 1.4M17.8 6.2l-1.4 1.4M7.6 16.4l-1.4 1.4" />
    </Icon>
  ),
  domain: (
    <Icon>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <path d="M8 9h8M8 12h5M8 15h6" />
    </Icon>
  ),
  backup: (
    <Icon>
      <path d="M7 7h10v12H7z" />
      <path d="M9 4h6v3H9zM9 12h6" />
    </Icon>
  ),
  schema: (
    <Icon>
      <rect x="4" y="4" width="7" height="7" rx="1" />
      <rect x="13" y="4" width="7" height="7" rx="1" />
      <rect x="4" y="13" width="7" height="7" rx="1" />
      <rect x="13" y="13" width="7" height="7" rx="1" />
    </Icon>
  ),
  models: (
    <Icon>
      <circle cx="12" cy="12" r="3.5" />
      <path d="M12 5v2M12 17v2M5 12h2M17 12h2M7.2 7.2l1.4 1.4M15.4 15.4l1.4 1.4M16.8 7.2l-1.4 1.4M8.6 15.4l-1.4 1.4" />
    </Icon>
  ),
};

function NavButton({ id, view, setView, icon, label, hint, n, primary }) {
  return (
    <button
      type="button"
      className={`nav-item${primary ? " nav-primary" : ""}${view === id ? " active" : ""}`}
      onClick={() => setView(id)}
    >
      {n ? <span className="nav-num">{n}</span> : null}
      <span className="nav-icon">{icon}</span>
      <span className="nav-copy">
        <strong>{label}</strong>
        {hint ? <em>{hint}</em> : null}
      </span>
    </button>
  );
}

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
        <nav className="nav nav-main">
          {!headlessClient && (
            <>
              <NavButton id="ask" view={view} setView={setView} n="1" primary icon={ICONS.ask} label="Ask" hint="Data & manuals" />
              <NavButton id="reports" view={view} setView={setView} n="2" primary icon={ICONS.reports} label="Reports" hint="Pending, WIP, sales" />
              <NavButton id="alerts" view={view} setView={setView} n="3" primary icon={ICONS.alerts} label="Alerts" hint="Watch the floor" />
            </>
          )}
        </nav>
        <div className="rail-dock">
        <div className="nav-heading">Config</div>
        <nav className="nav nav-config">
          <NavButton id="config" view={view} setView={setView} icon={ICONS.config} label="Configuration" />
          {!headlessClient && (
            <>
              <NavButton id="setup" view={view} setView={setView} icon={ICONS.domain} label="Domain" />
              <NavButton id="backup" view={view} setView={setView} icon={ICONS.backup} label="Backup" />
              <NavButton id="schema" view={view} setView={setView} icon={ICONS.schema} label="Schema" />
              <NavButton id="models" view={view} setView={setView} icon={ICONS.models} label="Ollama" />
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
              LAN http://{health.listen.advertiseHost}:{health.listen.port || 3000}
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
