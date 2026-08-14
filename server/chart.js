import { formatDateOnly, formatMonthLabel, looksMonthly } from "./dates.js";

function isNumeric(v) {
  if (v === null || v === undefined || v === "") return false;
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim())) return true;
  return false;
}

function isTimeish(key, value) {
  if (/date|month|period|week|year|day/i.test(key)) return true;
  if (value instanceof Date) return true;
  if (typeof value === "string" && /^\d{4}-\d{2}/.test(value)) return true;
  return false;
}

function moneyAxis(fields) {
  if (fields.some((f) => /sales|postage|amount|total|spent|price|revenue/i.test(f))) {
    return { format: "$,.0f" };
  }
  return {};
}

export function inferChart(rows, hint = {}) {
  if (!rows?.length) return null;
  const keys = Object.keys(rows[0]);
  const sample = rows[0];

  const timeKeys = keys.filter((k) => isTimeish(k, sample[k]));
  const numKeys = keys.filter((k) => isNumeric(sample[k]) && !/id$/i.test(k));
  const jsonKeys = keys.filter((k) => sample[k] && typeof sample[k] === "object" && !Array.isArray(sample[k]));

  const x = hint.x || timeKeys[0] || keys.find((k) => typeof sample[k] === "string" && !jsonKeys.includes(k));
  let y = hint.y || numKeys.filter((k) => k !== x);
  if (!Array.isArray(y)) y = [y];
  y = y.filter(Boolean);

  if (!x || y.length === 0) return null;

  const type = hint.type || (timeKeys.length ? "line" : "bar");
  const monthly = timeKeys.includes(x) && looksMonthly(x, rows.map((r) => r[x]));
  const xIsTime = timeKeys.includes(x);

  const values = rows.map((r) => {
    const o = { ...r };
    if (xIsTime) o[x] = monthly ? formatMonthLabel(r[x]) : formatDateOnly(r[x]);
    else if (r[x] instanceof Date) o[x] = formatDateOnly(r[x]);
    for (const k of y) {
      const n = Number(r[k]);
      o[k] = Number.isFinite(n) ? n : r[k];
    }
    return o;
  });

  const xEnc = xIsTime
    ? {
        field: x,
        type: "ordinal",
        sort: null,
        title: null,
        axis: {
          labelAngle: monthly ? 0 : -35,
          labelPadding: 6,
          tickSize: 0,
          domainColor: "#d3c7b4",
        },
      }
    : { field: x, type: "nominal", title: x };

  const yExtra = moneyAxis(y);

  if (y.length === 1) {
    return {
      $schema: "https://vega.github.io/schema/vega-lite/v5.json",
      title: hint.title || undefined,
      data: { values },
      mark: { type, point: type === "line", tooltip: true },
      encoding: {
        x: xEnc,
        y: { field: y[0], type: "quantitative", title: y[0], ...yExtra },
        tooltip: [
          { field: x },
          { field: y[0], type: "quantitative", ...yExtra },
        ],
      },
      width: "container",
      height: 420,
      autosize: { type: "fit", contains: "padding" },
      background: null,
      config: {
        axis: { labelFont: "IBM Plex Sans", titleFont: "IBM Plex Sans" },
        legend: { labelFont: "IBM Plex Sans", titleFont: "IBM Plex Sans" },
      },
    };
  }

  return {
    $schema: "https://vega.github.io/schema/vega-lite/v5.json",
    title: hint.title || undefined,
    data: { values },
    transform: [{ fold: y, as: ["series", "value"] }],
    mark: { type: type === "bar" ? "bar" : "line", point: type !== "bar", tooltip: true },
    encoding: {
      x: xEnc,
      y: { field: "value", type: "quantitative", title: "Amount", ...yExtra },
      color: { field: "series", type: "nominal", title: null },
      tooltip: [
        { field: x },
        { field: "series" },
        { field: "value", type: "quantitative", ...yExtra },
      ],
    },
    width: "container",
    height: 420,
    autosize: { type: "fit", contains: "padding" },
    background: null,
    config: {
      axis: { labelFont: "IBM Plex Sans", titleFont: "IBM Plex Sans" },
      legend: { labelFont: "IBM Plex Sans", titleFont: "IBM Plex Sans", orient: "top" },
    },
  };
}
