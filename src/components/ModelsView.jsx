import { useEffect, useState } from "react";
import { api, pullModelStream } from "../api.js";

function prettySize(n) {
  if (!n) return "";
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

export default function ModelsView({ onChange }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [pull, setPull] = useState("");
  const [log, setLog] = useState("");
  const [busy, setBusy] = useState("");

  async function load() {
    try {
      setData(await api.models());
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function select(name) {
    await api.selectModel(name);
    await load();
    onChange?.();
  }

  async function start() {
    setBusy("start");
    try {
      await api.startOllama();
      await load();
      onChange?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function stop() {
    setBusy("stop");
    try {
      await api.stopOllama();
      await load();
      onChange?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function remove(name) {
    if (!confirm(`Remove ${name}?`)) return;
    await api.removeModel(name);
    await load();
  }

  async function install() {
    if (!pull.trim()) return;
    setBusy("pull");
    setLog("Starting pull…\n");
    try {
      await pullModelStream(pull.trim(), {
        progress: (d) => setLog((s) => s + (d.chunk || "")),
        error: (d) => setError(d.error),
        done: () => setLog((s) => s + "\nDone."),
      });
      setPull("");
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <header className="topbar">
        <div>
          <h1>Ollama</h1>
          <p>Start/stop the local daemon, pick a model, or paste an ollama.com library URL to install it.</p>
        </div>
      </header>
      <div className="stage stack">
        {error && <p className="err">{error}</p>}
        {data?.provider === "openai" && (
          <div className="card">Local Ollama is disabled because an external OpenAI-compatible LLM is selected in Configuration.</div>
        )}
        <div className="row-actions">
          <button className="btn ghost" disabled={busy} onClick={start}>{busy === "start" ? "Starting…" : "Start Ollama"}</button>
          <button className="btn ghost" disabled={busy} onClick={stop}>{busy === "stop" ? "Stopping…" : "Stop Ollama"}</button>
          <span className="muted">{data?.running ? "Running" : "Not running"}</span>
        </div>
        <div className="card stack">
          <strong>Install from ollama.com</strong>
          <div className="composer">
            <textarea
              rows={2}
              value={pull}
              onChange={(e) => setPull(e.target.value)}
              placeholder="qwen2.5-coder:7b  or  https://ollama.com/library/qwen2.5-coder"
            />
            <button className="btn accent" disabled={busy || !pull.trim()} onClick={install}>
              {busy === "pull" ? "Pulling…" : "Install"}
            </button>
          </div>
          {log && <pre className="sql-block">{log}</pre>}
        </div>
        <div className="models">
          {(data?.models || []).map((m) => (
            <div key={m.name} className={`model ${data.selected === m.name ? "selected" : ""}`}>
              <div>
                <strong>{m.name}</strong>
                <div className="muted">{prettySize(m.size)}</div>
              </div>
              <div className="row-actions">
                <button className="btn ghost" onClick={() => select(m.name)} disabled={data.selected === m.name}>
                  {data.selected === m.name ? "Selected" : "Use"}
                </button>
                <button className="btn ghost" onClick={() => remove(m.name)}>Remove</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
