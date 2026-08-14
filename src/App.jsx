import { useEffect, useState } from "react";
import { api } from "./api.js";
import Setup from "./components/Setup.jsx";
import Workbench from "./components/Workbench.jsx";
import SchemaView from "./components/SchemaView.jsx";
import ModelsView from "./components/ModelsView.jsx";

export default function App() {
  const [view, setView] = useState("ask");
  const [health, setHealth] = useState(null);
  const [mappingReady, setMappingReady] = useState(false);

  async function refreshHealth() {
    try {
      const h = await api.health();
      setHealth(h);
      setMappingReady(Boolean(h.mappingReady));
      if (!h.mappingReady) setView((v) => (v === "ask" ? "setup" : v));
    } catch (err) {
      setHealth({ ok: false, error: err.message });
    }
  }

  useEffect(() => {
    refreshHealth();
    const id = setInterval(refreshHealth, 15000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          MIS workbench
          <strong>PQ Explorer</strong>
          <span>PrintSmith · local · read-only</span>
        </div>
        <nav className="nav">
          <button className={view === "setup" ? "active" : ""} onClick={() => setView("setup")}>
            Domain setup
          </button>
          <button className={view === "ask" ? "active" : ""} onClick={() => setView("ask")} disabled={!mappingReady}>
            Ask
          </button>
          <button className={view === "schema" ? "active" : ""} onClick={() => setView("schema")}>
            Schema
          </button>
          <button className={view === "models" ? "active" : ""} onClick={() => setView("models")}>
            Ollama
          </button>
        </nav>
        <div className="rail-status">
          <div>
            <i className={`dot ${health?.db?.ok ? "ok" : "bad"}`} />
            {health?.db?.ok ? `Postgres · ${health.db.db}` : health?.error || "Database offline"}
          </div>
          <div>
            <i className={`dot ${health?.ollama ? "ok" : "bad"}`} />
            {health?.ollama ? health.model || "Ollama ready" : "Ollama offline"}
          </div>
          <div>
            <i className={`dot ${mappingReady ? "ok" : ""}`} />
            {mappingReady ? "Domain map saved" : "Setup not finished"}
          </div>
        </div>
      </aside>
      <section className="main">
        {view === "setup" && (
          <Setup
            onReady={() => {
              setMappingReady(true);
              setView("ask");
              refreshHealth();
            }}
          />
        )}
        {view === "ask" && <Workbench />}
        {view === "schema" && <SchemaView />}
        {view === "models" && <ModelsView onChange={refreshHealth} />}
      </section>
    </div>
  );
}
