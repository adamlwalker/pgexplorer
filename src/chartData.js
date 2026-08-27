const BAR_LIMIT = 16;

export function uniqueBarRows(rows, chart, { limit = BAR_LIMIT } = {}) {
  if (!chart || chart.kind === "line") return rows || [];
  const x = chart.x;
  const ys = Array.isArray(chart.y) ? chart.y : chart.y ? [chart.y] : [];
  if (!x || !ys.length) return rows || [];

  const map = new Map();
  for (const row of rows || []) {
    const key = String(row?.[x] ?? "").trim() || "(none)";
    if (!map.has(key)) {
      const rec = { [x]: key };
      for (const col of ys) rec[col] = 0;
      map.set(key, rec);
    }
    const rec = map.get(key);
    for (const col of ys) rec[col] += Number(row[col]) || 0;
  }

  const sortCol = ys[0];
  return [...map.values()]
    .sort((a, b) => (Number(b[sortCol]) || 0) - (Number(a[sortCol]) || 0))
    .slice(0, limit);
}

export function shouldDrawChart(rows, chart) {
  const data = uniqueBarRows(rows, chart);
  if (!data.length) return false;
  if (chart?.kind === "line") return data.length >= 2;
  return data.length >= 1;
}
