import { useEffect, useState } from "react";
import { api } from "../api.js";

function prettySize(n) {
  if (!n) return "";
  const gb = n / 1024 / 1024 / 1024;
  return `${gb.toFixed(1)} GB`;
}

export default function ModelsView({ onChange }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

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

  return (
    <>
      <header className="topbar">
        <div>
          <h1>Ollama models</h1>
          <p>Local models only. Pick one for SQL generation and insights. Coder models tend to behave better.</p>
        </div>
      </header>
      <div className="stage">
        {error && <p className="err">{error}</p>}
        <div className="models">
          {(data?.models || []).map((m) => (
            <div key={m.name} className={`model ${data.selected === m.name ? "selected" : ""}`}>
              <div>
                <strong>{m.name}</strong>
                <div className="muted">{prettySize(m.size)}</div>
              </div>
              <button className="btn ghost" onClick={() => select(m.name)} disabled={data.selected === m.name}>
                {data.selected === m.name ? "Selected" : "Use"}
              </button>
            </div>
          ))}
          {data && data.models.length === 0 && (
            <p className="muted">No models installed. From a terminal: <code>ollama pull qwen2.5-coder:7b</code></p>
          )}
        </div>
      </div>
    </>
  );
}
