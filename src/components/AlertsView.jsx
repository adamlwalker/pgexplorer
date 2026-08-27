import { useEffect, useState } from "react";
import { api } from "../api.js";

const PRESETS = [
  { value: "*/15 * * * *", label: "Every 15 minutes" },
  { value: "0 * * * *", label: "Every hour" },
  { value: "0 8 * * *", label: "Daily at 08:00" },
  { value: "0 8 * * 1-5", label: "Weekdays at 08:00" },
  { value: "0 8 * * 1", label: "Mondays at 08:00" },
];

export default function AlertsView() {
  const [alerts, setAlerts] = useState([]);
  const [history, setHistory] = useState([]);
  const [popup, setPopup] = useState(null);
  const [error, setError] = useState("");

  async function load() {
    const data = await api.alerts();
    setAlerts(data.alerts || []);
    setHistory(data.history || []);
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  async function save(next) {
    const data = await api.saveAlerts(next);
    setAlerts(data.alerts || next);
  }

  async function run(id) {
    setError("");
    try {
      const result = await api.runAlert(id);
      await load();
      if (result.fired) setPopup(result);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <header className="topbar">
        <div>
          <h1>Alerts</h1>
          <p>Saved checks on a cron. Counter invoices and 90-day past-due are preloaded.</p>
        </div>
      </header>
      <div className="stage stack">
        {error && <div className="err">{error}</div>}
        {alerts.map((alert, idx) => (
          <div className="card stack" key={alert.id}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <strong>{alert.name}</strong>
              <label className="check">
                <input
                  type="checkbox"
                  checked={Boolean(alert.enabled)}
                  onChange={(e) => {
                    const next = alerts.map((a, i) => (i === idx ? { ...a, enabled: e.target.checked } : a));
                    setAlerts(next);
                    save(next);
                  }}
                />
                Enabled
              </label>
            </div>
            <label>
              Schedule
              <select
                value={PRESETS.some((p) => p.value === alert.cron) ? alert.cron : "custom"}
                onChange={(e) => {
                  if (e.target.value === "custom") return;
                  const next = alerts.map((a, i) => (i === idx ? { ...a, cron: e.target.value } : a));
                  setAlerts(next);
                  save(next);
                }}
              >
                {PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
                <option value="custom">Custom cron…</option>
              </select>
            </label>
            <label>
              Cron expression
              <input
                value={alert.cron}
                onChange={(e) => {
                  const next = alerts.map((a, i) => (i === idx ? { ...a, cron: e.target.value } : a));
                  setAlerts(next);
                }}
                onBlur={() => save(alerts)}
              />
            </label>
            <div className="muted">id: {alert.id} · kind: {alert.kind}</div>
            <button className="btn ghost" onClick={() => run(alert.id)}>Run now</button>
          </div>
        ))}

        <div className="card">
          <strong>Last runs</strong>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="data">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Alert</th>
                  <th>Hits</th>
                  <th>Fired</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={`${h.id}-${h.ranAt}`}>
                    <td>{h.ranAt}</td>
                    <td>{h.name}</td>
                    <td>{h.count}</td>
                    <td>{h.fired ? "yes" : "no"}{h.error ? ` · ${h.error}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      {popup && (
        <div className="modal" onClick={() => setPopup(null)}>
          <div className="card stack" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 720, margin: "10vh auto" }}>
            <strong>{popup.name}</strong>
            <p>{popup.count} match(es) at {popup.ranAt}</p>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    {Object.keys(popup.rows[0] || {}).map((c) => <th key={c}>{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {popup.rows.map((row, i) => (
                    <tr key={i}>
                      {Object.keys(popup.rows[0]).map((c) => <td key={c}>{String(row[c] ?? "")}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button className="btn" onClick={() => setPopup(null)}>Dismiss</button>
          </div>
        </div>
      )}
    </>
  );
}
