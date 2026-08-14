import { useEffect, useRef, useState } from "react";
import {
  chartToPng,
  exportChartPng,
  exportCsv,
  exportExcel,
  exportJson,
  exportPdf,
} from "../export.js";

function renderRows(columns, rows) {
  const hasCustomerGroup = columns.includes("customer") && columns.includes("invoice_number");
  if (!hasCustomerGroup) {
    return rows.map((row, i) => (
      <tr key={i}>
        {columns.map((c) => (
          <td key={c}>{cell(row[c])}</td>
        ))}
      </tr>
    ));
  }

  const out = [];
  let last = null;
  rows.forEach((row, i) => {
    if (row.customer !== last) {
      last = row.customer;
      out.push(
        <tr key={`g-${i}`} className="group-head">
          <td colSpan={columns.length}>
            {row.customer}
            {row.customer_number ? ` · #${row.customer_number}` : ""}
            {row.customer_spent != null ? ` · $${Number(row.customer_spent).toLocaleString(undefined, { maximumFractionDigits: 2 })}` : ""}
            {row.invoice_count != null ? ` · ${row.invoice_count} invoices` : ""}
          </td>
        </tr>
      );
    }
    out.push(
      <tr key={i}>
        {columns.map((c) => (
          <td key={c}>{cell(row[c])}</td>
        ))}
      </tr>
    );
  });
  return out;
}

function cell(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isInteger(value) ? value.toLocaleString() : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
  if (typeof value === "object") {
    return <span className="json-cell">{JSON.stringify(value, null, 2)}</span>;
  }
  return String(value);
}

export default function ResultView({ result }) {
  const chartRef = useRef(null);
  const viewRef = useRef(null);
  const [showSql, setShowSql] = useState(true);
  const [exporting, setExporting] = useState("");
  const [exportNote, setExportNote] = useState("");
  const [exportError, setExportError] = useState("");

  useEffect(() => {
    let view;
    if (!result?.chart || !chartRef.current) return undefined;
    let cancelled = false;
    import("vega-embed").then(({ default: embed }) => {
      if (cancelled || !chartRef.current) return;
      embed(chartRef.current, result.chart, {
        actions: { export: true, source: false, compiled: false, editor: false },
        renderer: "canvas",
      }).then((res) => {
        view = res.view;
        viewRef.current = res.view;
      });
    });
    return () => {
      cancelled = true;
      viewRef.current = null;
      if (view) view.finalize();
      if (chartRef.current) chartRef.current.innerHTML = "";
    };
  }, [result?.chart]);

  async function runExport(kind) {
    if (!result?.rows?.length) return;
    setExporting(kind);
    setExportError("");
    setExportNote("");
    try {
      if (kind === "csv") exportCsv(result);
      else if (kind === "json") exportJson(result);
      else if (kind === "excel") await exportExcel(result);
      else if (kind === "pdf") {
        const png = result.chart ? await chartToPng(viewRef.current, chartRef.current) : null;
        await exportPdf(result, { chartPng: png });
      } else if (kind === "png") {
        const png = await chartToPng(viewRef.current, chartRef.current);
        await exportChartPng(result, png);
      }
      setExportNote(`Saved ${kind.toUpperCase()}`);
    } catch (err) {
      setExportError(err.message || String(err));
    } finally {
      setExporting("");
    }
  }

  const hasRows = result.rows?.length > 0;
  const busy = Boolean(exporting);

  return (
    <div className="stack">
      <div className="card stack">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <strong>{result.title || "Result"}</strong>
          <span className="muted">
            {result.rowCount ?? 0} rows{result.model ? ` · ${result.model}` : ""}
            {result.repaired ? " · repaired" : ""}
          </span>
        </div>
        {result.insight && <div className="insight">{result.insight}</div>}
        {result.chart && <div className="chart-box" ref={chartRef} />}
      </div>
      {result.sql && (
        <div className="card stack">
          <div className="row-actions">
            <button className="btn ghost" onClick={() => setShowSql((s) => !s)}>
              {showSql ? "Hide SQL" : "Show SQL"}
            </button>
          </div>
          {showSql && <pre className="sql-block">{result.sql}</pre>}
        </div>
      )}
      {hasRows && (
        <div className="card">
          <div className="export-bar">
            <div className="row-actions">
              <span className="label">Export</span>
              <button className="btn ghost" disabled={busy} onClick={() => runExport("excel")}>
                {exporting === "excel" ? "Excel…" : "Excel"}
              </button>
              <button className="btn ghost" disabled={busy} onClick={() => runExport("pdf")}>
                {exporting === "pdf" ? "PDF…" : "PDF"}
              </button>
              <button className="btn ghost" disabled={busy} onClick={() => runExport("csv")}>
                CSV
              </button>
              <button className="btn ghost" disabled={busy} onClick={() => runExport("json")}>
                JSON
              </button>
              {result.chart && (
                <button className="btn ghost" disabled={busy} onClick={() => runExport("png")}>
                  {exporting === "png" ? "Chart…" : "Chart PNG"}
                </button>
              )}
            </div>
            {exportNote && <span className="export-note">{exportNote}</span>}
            {exportError && <span className="err">{exportError}</span>}
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  {(result.columns || Object.keys(result.rows[0])).map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {renderRows(result.columns || Object.keys(result.rows[0]), result.rows)}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
