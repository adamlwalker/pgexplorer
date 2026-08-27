import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { uniqueBarRows } from "../chartData.js";
import { chartToPng, exportCsv, exportExcel, exportPdf } from "../export.js";
import DataTable from "./DataTable.jsx";

function money(n) {
  if (n == null || !Number.isFinite(Number(n))) return "—";
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatChartValue(v, unit) {
  if (typeof v !== "number" || !Number.isFinite(v)) return v;
  if (unit === "days") return `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })} days`;
  if (unit === "count") return v.toLocaleString();
  return `$${money(v)}`;
}

function kpiText(k) {
  if (k.value == null) return "—";
  if (k.money || (k.label.toLowerCase().includes("total") && typeof k.value === "number")) {
    return `$${money(k.value)}`;
  }
  if (typeof k.value === "number") {
    return k.value.toLocaleString(undefined, { maximumFractionDigits: 1 });
  }
  return String(k.value);
}

function exportPayload(report) {
  return {
    title: report.title,
    columns: report.columns,
    rows: report.rows,
    insight: report.summary,
  };
}

const DEFAULT_PERIODS = [
  { id: "week", label: "Past week" },
  { id: "month", label: "Past month" },
  { id: "ytd", label: "Year to date" },
];

export default function ReportsView() {
  const [list, setList] = useState([]);
  const [periods, setPeriods] = useState(DEFAULT_PERIODS);
  const [period, setPeriod] = useState("month");
  const [unlimited, setUnlimited] = useState(false);
  const [editing, setEditing] = useState(false);
  const [active, setActive] = useState(null);
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState("");
  const tableRef = useRef(null);
  const chartRef = useRef(null);
  const tabulatorRef = useRef(null);
  const echartsRef = useRef(null);

  async function loadList() {
    const data = await api.reports();
    const reports = Array.isArray(data) ? data : data.reports || [];
    setList(reports);
    if (data.periods?.length) setPeriods(data.periods);
  }

  useEffect(() => {
    loadList().catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    if (!report || report.layout === "pending-list" || !tableRef.current) return undefined;
    let cancelled = false;
    import("tabulator-tables").then(({ TabulatorFull }) => {
      if (cancelled) return;
      tabulatorRef.current?.destroy();
      tabulatorRef.current = new TabulatorFull(tableRef.current, {
        data: report.rows,
        layout: "fitDataStretch",
        height: Math.min(520, 80 + (report.rows?.length || 0) * 28),
        headerFilterPlaceholder: "Filter",
        columns: (report.columns || []).map((field) => ({
          title: report.columnTitles?.[field] || field,
          field,
          headerFilter: "input",
          hozAlign: /total|sales|balance|amount|price|days|spend|cost|margin|qty|subtotal/.test(field)
            ? "right"
            : "left",
        })),
      });
    });
    return () => {
      cancelled = true;
      tabulatorRef.current?.destroy();
      tabulatorRef.current = null;
    };
  }, [report]);

  useEffect(() => {
    if (!report?.chart || !chartRef.current) return undefined;
    const raw = report.chartRows || report.rows || [];
    const isBar = report.chart.kind === "bar";
    const rows = isBar ? uniqueBarRows(raw, report.chart) : raw.slice(0, 40);
    if (!rows.length) return undefined;
    let chart;
    import("echarts").then((echarts) => {
      if (!chartRef.current) return;
      chart = echarts.init(chartRef.current);
      echartsRef.current = chart;
      const xField = report.chart.x;
      const x = rows.map((r) => r[xField]);
      const series = (report.chart.y || []).map((y) => ({
        name: y,
        type: isBar ? "bar" : "line",
        data: rows.map((r) => Number(r[y]) || 0),
        itemStyle: { color: "#9a3412" },
        lineStyle: { color: "#9a3412" },
      }));
      const rotate = isBar && x.length > 6 ? 35 : isBar ? 20 : 0;
      chart.setOption({
        color: ["#9a3412", "#3f6b4b", "#c2410c"],
        tooltip: {
          trigger: "axis",
          valueFormatter: (v) => formatChartValue(v, report.chart?.unit),
        },
        grid: { left: 56, right: 16, top: 28, bottom: rotate ? 88 : 48 },
        legend: { show: (report.chart.y || []).length > 1, top: 0 },
        xAxis: {
          type: "category",
          data: x,
          axisLabel: { rotate, interval: 0, hideOverlap: true },
        },
        yAxis: { type: "value" },
        series,
      });
    });
    return () => {
      echartsRef.current = null;
      chart?.dispose();
    };
  }, [report]);

  async function run(id) {
    setBusy(true);
    setError("");
    setActive(id);
    try {
      setReport(await api.runReport(id, { period, unlimited }));
    } catch (err) {
      setError(err.message);
      setReport(null);
    } finally {
      setBusy(false);
    }
  }

  async function toggleHidden(id, hide) {
    const hidden = list.filter((r) => (r.id === id ? hide : r.hidden)).map((r) => r.id);
    try {
      await api.saveReportPrefs(hidden);
      await loadList();
    } catch (err) {
      setError(err.message);
    }
  }

  async function doExport(kind) {
    if (!report?.rows?.length) return;
    setExporting(kind);
    try {
      const payload = exportPayload(report);
      if (kind === "csv") exportCsv(payload);
      else if (kind === "excel") await exportExcel(payload);
      else if (kind === "pdf") {
        const png = report.chart ? await chartToPng(echartsRef.current, chartRef.current) : null;
        await exportPdf(payload, { chartPng: png });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setExporting("");
    }
  }

  const visible = editing ? list : list.filter((r) => !r.hidden);

  return (
    <>
      <header className="topbar">
        <div>
          <h1>Reports</h1>
          <p>One-click shop reports from the live PrintSmith data. Date-span reports use the period below.</p>
        </div>
      </header>
      <div className="stage stack">
        <div className="report-toolbar">
          <label>
            Date range
            <select value={period} disabled={busy} onChange={(e) => setPeriod(e.target.value)}>
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={unlimited}
              disabled={busy}
              onChange={(e) => setUnlimited(e.target.checked)}
            />
            All matching records (no max)
          </label>
          <button className={`btn ghost${editing ? " on" : ""}`} onClick={() => setEditing((v) => !v)}>
            {editing ? "Done editing" : "Edit reports"}
          </button>
        </div>
        <div className="report-cards">
          {visible.map((r) => (
            <div key={r.id} className={`report-card-wrap${r.hidden ? " is-hidden" : ""}`}>
              <button
                className={`report-card ${active === r.id ? "on" : ""}`}
                disabled={busy || editing}
                onClick={() => run(r.id)}
              >
                <strong>
                  {r.name}
                  {r.period ? <em className="period-tag">date range</em> : null}
                </strong>
                <span>{r.description}</span>
              </button>
              {editing && (
                <button className="btn ghost hide-btn" onClick={() => toggleHidden(r.id, !r.hidden)}>
                  {r.hidden ? "Show" : "Hide"}
                </button>
              )}
            </div>
          ))}
        </div>
        {busy && <div className="status-line">Running report…</div>}
        {error && <div className="err">{error}</div>}
        {report && (
          <div className="card stack report-result">
            <div className="pending-head">
              <div className="muted">{report.printedOn || ""}</div>
              <div>
                <h2>{report.title}</h2>
                {report.period && <div className="pending-period">{report.period}</div>}
              </div>
              <div className="muted">
                {report.rows?.length || 0} rows
                {report.truncated ? " (capped)" : ""}
              </div>
            </div>
            <p className="muted" style={{ margin: 0 }}>
              {report.summary}
            </p>
            <div className="kpi-row">
              {(report.kpis || []).map((k) => (
                <div className="kpi" key={k.label}>
                  <div className="muted">{k.label}</div>
                  <div>{kpiText(k)}</div>
                </div>
              ))}
            </div>
            {report.chart &&
              uniqueBarRows(report.chartRows || report.rows || [], report.chart).length > 0 && (
                <div ref={chartRef} className="report-chart" />
              )}
            <div className="export-bar">
              <div className="row-actions">
                <span className="label">Export</span>
                <button className="btn ghost" disabled={!!exporting} onClick={() => doExport("excel")}>
                  {exporting === "excel" ? "Excel…" : "Excel"}
                </button>
                <button className="btn ghost" disabled={!!exporting} onClick={() => doExport("pdf")}>
                  {exporting === "pdf" ? "PDF…" : "PDF"}
                </button>
                <button className="btn ghost" disabled={!!exporting} onClick={() => doExport("csv")}>
                  CSV
                </button>
              </div>
            </div>
            {report.layout === "pending-list" ? (
              <DataTable
                columns={report.columns}
                rows={report.rows}
                columnTitles={report.columnTitles}
                groupBy="salesrep"
                groupLabel={(row, rows) => {
                  const overdue = rows.filter((r) => r.overdue).length;
                  const total = rows.reduce((s, r) => s + (Number(r.total) || 0), 0);
                  return `${row.salesrep || "—"} · ${rows.length} invoice${rows.length === 1 ? "" : "s"}${
                    overdue ? ` · ${overdue} past wanted` : ""
                  } · $${total.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
                }}
                rowClassName={(row) => (row.overdue ? "overdue" : "")}
              />
            ) : (
              <div ref={tableRef} />
            )}
          </div>
        )}
      </div>
    </>
  );
}
