import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { exportCsv, exportExcel, exportPdf } from "../export.js";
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
  if (k.money || k.label.toLowerCase().includes("total") && typeof k.value === "number") {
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

export default function ReportsView() {
  const [list, setList] = useState([]);
  const [active, setActive] = useState(null);
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState("");
  const tableRef = useRef(null);
  const chartRef = useRef(null);
  const tabulatorRef = useRef(null);

  useEffect(() => {
    api.reports().then(setList).catch((err) => setError(err.message));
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
          hozAlign: /total|sales|balance|amount|price|days|spend/.test(field) ? "right" : "left",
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
    const rows = report.chartRows || report.rows || [];
    if (!rows.length) return undefined;
    let chart;
    import("echarts").then((echarts) => {
      chart = echarts.init(chartRef.current);
      const xField = report.chart.x;
      const isBar = report.chart.kind === "bar";
      const x = (isBar ? rows.slice(0, 20) : rows).map((r) => r[xField]);
      const series = (report.chart.y || []).map((y) => ({
        name: y,
        type: isBar ? "bar" : "line",
        data: (isBar ? rows.slice(0, 20) : rows.slice(0, 40)).map((r) => Number(r[y]) || 0),
        itemStyle: { color: "#9a3412" },
        lineStyle: { color: "#9a3412" },
      }));
      chart.setOption({
        color: ["#9a3412", "#3f6b4b", "#c2410c"],
        tooltip: {
          trigger: "axis",
          valueFormatter: (v) => formatChartValue(v, report.chart?.unit),
        },
        grid: { left: 56, right: 16, top: 28, bottom: 72 },
        legend: { show: (report.chart.y || []).length > 1, top: 0 },
        xAxis: { type: "category", data: x, axisLabel: { rotate: isBar ? 30 : 0 } },
        yAxis: { type: "value" },
        series,
      });
    });
    return () => chart?.dispose();
  }, [report]);

  async function run(id) {
    setBusy(true);
    setError("");
    setActive(id);
    try {
      setReport(await api.runReport(id));
    } catch (err) {
      setError(err.message);
      setReport(null);
    } finally {
      setBusy(false);
    }
  }

  async function doExport(kind) {
    if (!report?.rows?.length) return;
    setExporting(kind);
    try {
      const payload = exportPayload(report);
      if (kind === "csv") exportCsv(payload);
      else if (kind === "excel") await exportExcel(payload);
      else if (kind === "pdf") await exportPdf(payload);
    } catch (err) {
      setError(err.message);
    } finally {
      setExporting("");
    }
  }

  return (
    <>
      <header className="topbar">
        <div>
          <h1>Reports</h1>
          <p>One-click shop reports. Pending list is the same query as the Crystal print.</p>
        </div>
      </header>
      <div className="stage stack">
        <div className="report-cards">
          {list.map((r) => (
            <button
              key={r.id}
              className={`report-card ${active === r.id ? "on" : ""}`}
              disabled={busy}
              onClick={() => run(r.id)}
            >
              <strong>{r.name}</strong>
              <span>{r.description}</span>
            </button>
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
              <div className="muted">{report.rows?.length || 0} rows</div>
            </div>
            <p className="muted" style={{ margin: 0 }}>{report.summary}</p>
            <div className="kpi-row">
              {(report.kpis || []).map((k) => (
                <div className="kpi" key={k.label}>
                  <div className="muted">{k.label}</div>
                  <div>{kpiText(k)}</div>
                </div>
              ))}
            </div>
            {report.chart && (report.chartRows || report.rows)?.length > 0 && (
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
