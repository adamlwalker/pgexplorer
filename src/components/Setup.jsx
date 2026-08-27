import { useEffect, useState } from "react";
import { api } from "../api.js";

export default function Setup() {
  const [ctx, setCtx] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.setup()
      .then(setCtx)
      .catch((err) => setError(err.message));
  }, []);

  if (!ctx) {
    return (
      <div className="stage">
        <p className="muted">{error || "Loading PrintSmith map…"}</p>
      </div>
    );
  }

  const glossary = ctx.current?.glossary || ctx.suggested?.glossary || {};

  return (
    <>
      <header className="topbar">
        <div>
          <h1>PrintSmith map</h1>
          <p>
            This shop’s schema is fixed. The model is taught these words — there is no interview.
          </p>
        </div>
      </header>
      <div className="stage stack">
        <div className="card stack">
          <div className="q-index">How shop words map onto the database</div>
          <ul className="fact-list">
            {(ctx.facts || []).map((f) => (
              <li key={f.term}>
                <strong>{f.term}</strong>
                <span>{f.meaning}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="card stack">
          <div className="q-index">Core tables the planner is allowed to use</div>
          <div className="chips">
            {(ctx.coreTables || []).map((name) => (
              <span key={name} className="chip on">{name}</span>
            ))}
          </div>
          <p className="muted">
            There are hundreds of other PrintSmith tables. Ask still works against them only if you
            write SQL in a report or the schema explorer — the question planner stays on this list.
          </p>
        </div>

        <div className="card stack">
          <div className="q-index">Glossary the model sees</div>
          <ul className="fact-list">
            {Object.entries(glossary).map(([k, v]) => (
              <li key={k}>
                <strong>{k}</strong>
                <span>{v}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="card">
          <div className="q-index">Sales categories in this database</div>
          <div className="table-wrap" style={{ maxHeight: 280, marginTop: 10 }}>
            <table className="data">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Nonsale</th>
                  <th>Shipping</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {(ctx.categories || []).map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td>{String(c.nonsale)}</td>
                    <td>{String(c.shipping)}</td>
                    <td>{Number(c.amount).toLocaleString(undefined, { maximumFractionDigits: 0 })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {error && <div className="err">{error}</div>}
      </div>
    </>
  );
}
