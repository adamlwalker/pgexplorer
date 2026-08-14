import { useEffect, useState } from "react";
import { api } from "../api.js";

export default function SchemaView() {
  const [tables, setTables] = useState([]);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);

  useEffect(() => {
    api.schema().then((d) => setTables(d.tables || []));
  }, []);

  useEffect(() => {
    if (!selected) return;
    api.schema(selected).then(setDetail);
  }, [selected]);

  const shown = tables.filter((t) => t.name.includes(filter.toLowerCase()));

  return (
    <>
      <header className="topbar">
        <div>
          <h1>Schema explorer</h1>
          <p>{tables.length} public tables. Click one to see columns and foreign keys.</p>
        </div>
      </header>
      <div className="stage">
        <div className="schema-list">
          <div className="card">
            <input
              placeholder="Filter tables…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <div style={{ maxHeight: "68vh", overflow: "auto" }}>
              {shown.map((t) => (
                <button
                  key={t.name}
                  className={`table-item ${selected === t.name ? "active" : ""}`}
                  onClick={() => setSelected(t.name)}
                >
                  {t.name}
                  <span className="muted"> · {t.columns} cols</span>
                </button>
              ))}
            </div>
          </div>
          <div className="card">
            {!detail ? (
              <p className="muted">Select a table.</p>
            ) : (
              <>
                <h2 style={{ marginTop: 0 }}>{detail.name}</h2>
                <p className="muted">
                  PK: {detail.pk.join(", ") || "—"}
                  {detail.estRows ? ` · ~${detail.estRows.toLocaleString()} rows` : ""}
                </p>
                <div className="cols">
                  {detail.columns.map((c) => {
                    const fk = detail.fks.find((f) => f.column === c.name);
                    return (
                      <div key={c.name}>
                        <span>{c.name}</span>
                        <span className="muted">{c.type}</span>
                        <span className="muted">
                          {detail.pk.includes(c.name) ? "pk " : ""}
                          {fk ? `→ ${fk.toTable}.${fk.toColumn}` : ""}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
