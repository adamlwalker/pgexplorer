import { useEffect, useState } from "react";
import { api, askStream } from "../api.js";
import ResultView from "./ResultView.jsx";

const DATA_EXAMPLES = [
  "Find all customers who have spent more than $400 in the past 30 days, along with the list of purchases (invoices).",
  "Create a chart of spending trends monthly for the last 12 months with 3 lines: Sales, Postage, and Outside Sales.",
  "Who are the top 10 customers by spend this year?",
  "Which accounts have a 90-day past due balance?",
  "Show invoices taken by Counter, Counter2, or Counter3 in the last 24 hours.",
  "Show the pending list",
];

const DOC_EXAMPLES = [
  "How do I add an invoice to the pending list?",
  "How do I create a charge definition?",
  "What is the difference between an estimate and an invoice?",
  "How do I apply a deposit?",
  "How do I set up a new customer?",
  "What does On Pending List mean in PrintSmith?",
];

function loadDocsFlag() {
  try {
    return localStorage.getItem("pgx.printsmithQuestion") === "1";
  } catch {
    return false;
  }
}

export default function Workbench() {
  const [question, setQuestion] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);
  const [picked, setPicked] = useState("");
  const [printsmithQuestion, setPrintsmithQuestion] = useState(loadDocsFlag);
  const [rag, setRag] = useState(null);

  useEffect(() => {
    api.askHistory()
      .then((d) => setHistory(d.questions || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("pgx.printsmithQuestion", printsmithQuestion ? "1" : "0");
    } catch {
      // ignore
    }
    if (!printsmithQuestion) return undefined;
    let cancelled = false;
    api
      .rag()
      .then((d) => {
        if (!cancelled) setRag(d);
      })
      .catch((err) => {
        if (!cancelled) setRag({ ready: false, error: err.message });
      });
    return () => {
      cancelled = true;
    };
  }, [printsmithQuestion]);

  async function run(q) {
    const text = (q ?? question).trim();
    if (!text || busy) return;
    setQuestion(text);
    setBusy(true);
    setError("");
    setStatus("Starting…");
    setResult(null);
    try {
      await askStream(
        text,
        {
          status: (d) => setStatus(d.message || ""),
          plan: (d) =>
            setResult((prev) => ({
              ...(prev || {}),
              title: d.title,
              sql: d.sql,
              model: d.model,
              repaired: d.repaired,
              mode: d.mode,
            })),
          result: (d) =>
            setResult((prev) => ({
              ...(prev || {}),
              columns: d.columns,
              rows: d.rows,
              rowCount: d.rowCount,
              chart: d.chart,
              sources: d.sources,
              mode: d.mode,
            })),
          done: (d) => {
            setResult(d);
            setStatus("");
          },
          error: (d) => {
            setError(d.error);
            setStatus("");
          },
          history: (d) => {
            if (d.questions) setHistory(d.questions);
          },
        },
        { printsmithQuestion }
      );
    } catch (err) {
      setError(err.message);
      setStatus("");
    } finally {
      setBusy(false);
    }
  }

  const examples = printsmithQuestion ? DOC_EXAMPLES : DATA_EXAMPLES;
  const ragLabel = rag?.ready
    ? `${rag.documents?.length || 0} manuals · ${rag.chunks || 0} passages`
    : rag?.error
      ? rag.error
      : "Indexing manuals…";

  return (
    <>
      <header className="topbar">
        <div>
          <h1>{printsmithQuestion ? "Ask a PrintSmith question" : "Ask the shop data"}</h1>
          <p>
            {printsmithQuestion
              ? "Answers come from the shop manuals only — no database queries."
              : "Plain English in. PrintSmith words are already mapped — no setup interview."}
          </p>
        </div>
      </header>
      <div className="stage stack">
        <div className="card stack">
          <div className="chips">
            {examples.map((ex) => (
              <button key={ex} className="chip" onClick={() => run(ex)} disabled={busy}>
                {ex.length > 92 ? `${ex.slice(0, 92)}…` : ex}
              </button>
            ))}
          </div>
          <div className="history-bar">
            <select
              value={picked}
              disabled={!history.length || busy}
              onChange={(e) => {
                const value = e.target.value;
                setPicked(value);
                if (value) setQuestion(value);
              }}
            >
              <option value="">{history.length ? "Recent questions…" : "No recent questions"}</option>
              {history.map((q) => (
                <option key={q} value={q}>
                  {q.length > 90 ? `${q.slice(0, 90)}…` : q}
                </option>
              ))}
            </select>
            <button
              className="btn ghost"
              disabled={!history.length || busy}
              onClick={async () => {
                try {
                  const d = await api.clearAskHistory();
                  setHistory(d.questions || []);
                  setPicked("");
                } catch (err) {
                  setError(err.message);
                }
              }}
            >
              Clear history
            </button>
          </div>
          <label className="check docs-toggle">
            <input
              type="checkbox"
              checked={printsmithQuestion}
              disabled={busy}
              onChange={(e) => setPrintsmithQuestion(e.target.checked)}
            />
            <span>
              Ask a PrintSmith question
              {printsmithQuestion && <span className="muted"> · {ragLabel}</span>}
            </span>
          </label>
          <div className="composer">
            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) run();
              }}
              placeholder={
                printsmithQuestion
                  ? "e.g. How do I add an invoice to the pending list?"
                  : "e.g. Who spent more than $400 in the last 30 days, and what did they buy?"
              }
            />
            <button className="btn accent" disabled={busy || !question.trim()} onClick={() => run()}>
              {busy ? "Working…" : "Ask"}
            </button>
          </div>
          {status && <div className="status-line">{status}</div>}
          {error && <div className="err">{error}</div>}
        </div>
        {result && <ResultView result={result} />}
      </div>
    </>
  );
}
