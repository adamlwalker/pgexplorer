import { useEffect, useState } from "react";
import { api } from "../api.js";

export default function Setup({ onReady }) {
  const [ctx, setCtx] = useState(null);
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(null);
  const [answer, setAnswer] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.setup().then((data) => {
      setCtx(data);
      setDraft(data.current || data.suggested);
      if (data.current?.ready) setStep(data.questions.length);
    }).catch((err) => setError(err.message));
  }, []);

  if (!ctx) {
    return (
      <div className="stage">
        <p className="muted">{error || "Reading schema…"}</p>
      </div>
    );
  }

  const questions = ctx.questions;
  const done = step >= questions.length;
  const q = questions[step];

  async function acceptSuggested() {
    setBusy(true);
    setError("");
    try {
      await api.acceptSuggested();
      onReady();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitAnswer() {
    if (!answer.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.setupAnswer({
        questionId: q.id,
        answer: answer.trim(),
        draft,
      });
      setDraft(res.mapping);
      setNote(res.summary || "");
      setAnswer("");
      setStep((s) => s + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setBusy(true);
    try {
      await api.finalize(draft);
      onReady();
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
          <h1>Domain setup</h1>
          <p>
            {ctx.tableCount} tables discovered. We need your words mapped onto this PrintSmith
            schema before questions will mean the right thing.
          </p>
        </div>
      </header>
      <div className="stage">
        <div className="setup">
          <div className="progress">
            {questions.map((item, i) => (
              <i key={item.id} className={i <= step ? "on" : ""} />
            ))}
          </div>

          {!done ? (
            <div className="card stack">
              <div className="q-index">Question {step + 1} of {questions.length}</div>
              <h2 style={{ margin: 0, fontSize: 22 }}>{q.prompt}</h2>
              {ctx.suggested?.answers?.[q.id === "customer" ? "customer_table" : q.id === "invoice" ? "invoice_table" : q.id] && (
                <div className="suggested">
                  Suggested: {ctx.suggested.answers[
                    q.id === "customer"
                      ? "customer_table"
                      : q.id === "invoice"
                        ? "invoice_table"
                        : q.id
                  ]}
                </div>
              )}
              {note && <p className="muted">{note}</p>}
              <textarea
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="Answer in plain English. “Use the suggestion” is a valid answer."
                rows={4}
                style={{ width: "100%", border: "1px solid var(--rule)", borderRadius: 8, padding: 10 }}
              />
              {error && <div className="err">{error}</div>}
              <div className="row-actions">
                <button className="btn accent" disabled={busy} onClick={submitAnswer}>
                  {busy ? "Interpreting…" : "Save answer"}
                </button>
                <button className="btn ghost" disabled={busy} onClick={() => { setAnswer("Use the suggested mapping."); }}>
                  Use suggestion text
                </button>
                <button className="btn ghost" disabled={busy} onClick={acceptSuggested}>
                  Skip interview — accept PrintSmith defaults
                </button>
              </div>
            </div>
          ) : (
            <div className="card stack">
              <div className="q-index">Review</div>
              <h2 style={{ margin: 0 }}>Here is the domain map</h2>
              <p className="muted">
                This is what the model will treat as ground truth for “customer”, “invoice”,
                “postage”, “outside sales”, and “sales”.
              </p>
              <pre className="sql-block">{JSON.stringify(draft?.glossary || draft, null, 2)}</pre>
              {error && <div className="err">{error}</div>}
              <div className="row-actions">
                <button className="btn accent" disabled={busy} onClick={finish}>
                  Save and start asking
                </button>
                <button className="btn ghost" disabled={busy} onClick={() => setStep(0)}>
                  Ask again
                </button>
                <button className="btn ghost" disabled={busy} onClick={acceptSuggested}>
                  Reset to defaults
                </button>
              </div>
            </div>
          )}

          <div className="card" style={{ marginTop: 16 }}>
            <div className="q-index">Sales categories in this backup</div>
            <div className="table-wrap" style={{ maxHeight: 220, marginTop: 10 }}>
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
        </div>
      </div>
    </>
  );
}
