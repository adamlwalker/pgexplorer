import { useMemo, useState } from "react";

function isMoneyField(name) {
  return /total|amount|spent|sales|postage|balance|price|grandtotal/i.test(name);
}

function isNumberLike(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function compare(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (isNumberLike(a) && isNumberLike(b)) return a - b;
  const an = typeof a === "string" && /^-?\d+(\.\d+)?$/.test(a.trim()) ? Number(a) : NaN;
  const bn = typeof b === "string" && /^-?\d+(\.\d+)?$/.test(b.trim()) ? Number(b) : NaN;
  if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
  const ad = parseShopDate(a);
  const bd = parseShopDate(b);
  if (ad && bd) return ad - bd;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

function parseShopDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.getTime();
  const s = String(value || "");
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) return Date.UTC(Number(us[3]), Number(us[1]) - 1, Number(us[2]));
  return null;
}

function formatCell(field, value) {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "object") return JSON.stringify(value);
  if (isMoneyField(field) && isNumberLike(value)) {
    return `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (isNumberLike(value)) {
    return Number.isInteger(value)
      ? value.toLocaleString()
      : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
  return String(value);
}

export default function DataTable({
  columns,
  rows,
  columnTitles = {},
  groupBy = null,
  groupLabel = null,
  rowClassName = null,
}) {
  const [sort, setSort] = useState({ field: null, dir: 1 });
  const [filters, setFilters] = useState({});

  const filtered = useMemo(() => {
    return (rows || []).filter((row) =>
      columns.every((c) => {
        const q = String(filters[c] || "").trim().toLowerCase();
        if (!q) return true;
        return String(row[c] ?? "").toLowerCase().includes(q);
      })
    );
  }, [rows, columns, filters]);

  const sorted = useMemo(() => {
    if (!sort.field) return filtered;
    const copy = filtered.slice();
    copy.sort((a, b) => compare(a[sort.field], b[sort.field]) * sort.dir);
    return copy;
  }, [filtered, sort]);

  const grouped = useMemo(() => {
    if (!groupBy) return [{ key: "", rows: sorted }];
    const order = [];
    const map = new Map();
    for (const row of sorted) {
      const key = row[groupBy] ?? "";
      if (!map.has(key)) {
        map.set(key, []);
        order.push(key);
      }
      map.get(key).push(row);
    }
    return order.map((key) => ({ key, rows: map.get(key) }));
  }, [sorted, groupBy]);

  function toggleSort(field) {
    setSort((prev) => {
      if (prev.field !== field) return { field, dir: 1 };
      if (prev.dir === 1) return { field, dir: -1 };
      return { field: null, dir: 1 };
    });
  }

  const activeFilters = columns.filter((c) => String(filters[c] || "").trim()).length;
  const shown = sorted.length;
  const total = rows?.length || 0;

  return (
    <div className="datatable">
      <div className="datatable-meta muted">
        {shown === total ? `${total} rows` : `${shown} of ${total} rows`}
        {activeFilters ? ` · ${activeFilters} filter${activeFilters === 1 ? "" : "s"}` : ""}
        {sort.field ? ` · sorted by ${columnTitles[sort.field] || sort.field}` : ""}
        {(activeFilters || sort.field) && (
          <button
            className="btn ghost"
            style={{ marginLeft: 8, padding: "2px 8px", fontSize: 12 }}
            onClick={() => {
              setFilters({});
              setSort({ field: null, dir: 1 });
            }}
          >
            Clear
          </button>
        )}
      </div>
      <div className="table-wrap datatable-wrap">
        <table className="data">
          <thead>
            <tr>
              {columns.map((c) => {
                const on = sort.field === c;
                return (
                  <th
                    key={c}
                    className={`sortable ${on ? "sorted" : ""} ${isMoneyField(c) ? "num" : ""}`}
                    onClick={() => toggleSort(c)}
                  >
                    {columnTitles[c] || c}
                    <span className="sort-mark">{on ? (sort.dir === 1 ? " ▲" : " ▼") : " ▾"}</span>
                  </th>
                );
              })}
            </tr>
            <tr className="filter-row">
              {columns.map((c) => (
                <th key={c}>
                  <input
                    value={filters[c] || ""}
                    onChange={(e) => setFilters((prev) => ({ ...prev, [c]: e.target.value }))}
                    placeholder="Filter"
                    onClick={(e) => e.stopPropagation()}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grouped.map((group) => (
              <GroupRows
                key={String(group.key)}
                group={group}
                columns={columns}
                groupBy={groupBy}
                groupLabel={groupLabel}
                rowClassName={rowClassName}
              />
            ))}
            {!shown && (
              <tr>
                <td colSpan={columns.length} className="muted">
                  No rows match those filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function GroupRows({ group, columns, groupBy, groupLabel, rowClassName }) {
  const rows = group.rows;
  const showHead = Boolean(groupBy && rows[0]);
  return (
    <>
      {showHead && (
        <tr className="group-head">
          <td colSpan={columns.length}>
            {groupLabel ? groupLabel(rows[0], rows) : group.key || "—"}
          </td>
        </tr>
      )}
      {rows.map((row, i) => (
        <tr key={i} className={rowClassName ? rowClassName(row) : undefined}>
          {columns.map((c) => (
            <td key={c} className={isMoneyField(c) ? "num" : undefined}>
              {formatCell(c, row[c])}
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
