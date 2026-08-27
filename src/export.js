function slug(title) {
  const base = String(title || "pgexplorer-export")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  const day = new Date().toISOString().slice(0, 10);
  return `${base || "pgexplorer-export"}-${day}`;
}

function flatten(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") return JSON.stringify(value);
  return value;
}

function columnsOf(result) {
  return result.columns?.length ? result.columns : Object.keys(result.rows?.[0] || {});
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function chartToPng(view, chartEl) {
  try {
    if (view?.getDataURL) {
      return view.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: "#fff8ee" });
    }
  } catch {
    // fall through
  }
  try {
    if (view?.toImageURL) return await view.toImageURL("png", 2);
  } catch {
    // fall through
  }
  const canvas = chartEl?.querySelector("canvas");
  return canvas ? canvas.toDataURL("image/png") : null;
}

export function exportCsv(result) {
  const columns = columnsOf(result);
  const esc = (v) => {
    const s = String(flatten(v) ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    columns.map(esc).join(","),
    ...result.rows.map((row) => columns.map((c) => esc(row[c])).join(",")),
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  downloadBlob(blob, `${slug(result.title)}.csv`);
}

export function exportJson(result) {
  const payload = {
    title: result.title,
    exportedAt: new Date().toISOString(),
    insight: result.insight || null,
    sql: result.sql || null,
    rowCount: result.rowCount ?? result.rows?.length ?? 0,
    columns: columnsOf(result),
    rows: result.rows,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  downloadBlob(blob, `${slug(result.title)}.json`);
}

function spreadsheetMl(result) {
  const columns = columnsOf(result);
  const xmlEsc = (s) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const typeOf = (v) => (typeof v === "number" && Number.isFinite(v) ? "Number" : "String");

  const header = columns
    .map((c) => `<Cell ss:StyleID="header"><Data ss:Type="String">${xmlEsc(c)}</Data></Cell>`)
    .join("");

  const body = result.rows
    .map((row) => {
      const cells = columns
        .map((c) => {
          const raw = row[c];
          const value = flatten(raw);
          return `<Cell><Data ss:Type="${typeOf(raw)}">${xmlEsc(value)}</Data></Cell>`;
        })
        .join("");
      return `<Row>${cells}</Row>`;
    })
    .join("");

  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="header">
      <Font ss:Bold="1"/>
      <Interior ss:Color="#E8DFD0" ss:Pattern="Solid"/>
    </Style>
  </Styles>
  <Worksheet ss:Name="Results">
    <Table>
      <Row>${header}</Row>
      ${body}
    </Table>
  </Worksheet>
  <Worksheet ss:Name="Query">
    <Table>
      <Row><Cell><Data ss:Type="String">Title</Data></Cell><Cell><Data ss:Type="String">${xmlEsc(result.title || "")}</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">Exported</Data></Cell><Cell><Data ss:Type="String">${new Date().toISOString()}</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">Rows</Data></Cell><Cell><Data ss:Type="Number">${result.rows.length}</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">Insight</Data></Cell><Cell><Data ss:Type="String">${xmlEsc(result.insight || "")}</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">SQL</Data></Cell><Cell><Data ss:Type="String">${xmlEsc(result.sql || "")}</Data></Cell></Row>
    </Table>
  </Worksheet>
</Workbook>`;
}

async function exportXlsxWithExcelJs(result) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "PG Explorer";
  wb.created = new Date();

  const columns = columnsOf(result);
  const sheet = wb.addWorksheet("Results", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = columns.map((name) => ({
    header: name,
    key: name,
    width: Math.min(42, Math.max(12, name.length + 4)),
  }));
  sheet.getRow(1).font = { bold: true, color: { argb: "FF1A1916" } };
  sheet.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFE8DFD0" },
  };

  for (const row of result.rows) {
    const out = {};
    for (const c of columns) {
      const v = row[c];
      out[c] = v !== null && typeof v === "object" ? JSON.stringify(v) : v;
    }
    sheet.addRow(out);
  }

  const meta = wb.addWorksheet("Query");
  meta.columns = [
    { header: "Field", key: "field", width: 16 },
    { header: "Value", key: "value", width: 100 },
  ];
  meta.addRows([
    { field: "Title", value: result.title || "" },
    { field: "Exported", value: new Date().toISOString() },
    { field: "Rows", value: result.rows.length },
    { field: "Insight", value: result.insight || "" },
    { field: "SQL", value: result.sql || "" },
  ]);

  const buf = await wb.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buf], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    `${slug(result.title)}.xlsx`
  );
}

export async function exportExcel(result) {
  try {
    await exportXlsxWithExcelJs(result);
  } catch {
    const xml = spreadsheetMl(result);
    downloadBlob(new Blob([xml], { type: "application/vnd.ms-excel" }), `${slug(result.title)}.xls`);
  }
}

export async function exportPdf(result, { chartPng } = {}) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;

  const columns = columnsOf(result);
  const landscape = columns.length > 5;
  const doc = new jsPDF({
    orientation: landscape ? "landscape" : "portrait",
    unit: "pt",
    format: "letter",
  });

  const pageW = doc.internal.pageSize.getWidth();
  const margin = 36;
  let y = 40;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(154, 52, 18);
  doc.text("PG EXPLORER", margin, y);
  y += 16;

  doc.setTextColor(26, 25, 22);
  doc.setFontSize(16);
  doc.text(result.title || "Query result", margin, y, { maxWidth: pageW - margin * 2 });
  y += 18;

  if (chartPng) {
    const imgW = pageW - margin * 2;
    const imgH = landscape ? 220 : 240;
    try {
      doc.addImage(chartPng, "PNG", margin, y, imgW, imgH);
      y += imgH + 14;
    } catch {
      // skip a bad image rather than fail the whole export
    }
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(74, 70, 62);
  doc.text(
    `${result.rows.length} rows  ·  exported ${new Date().toLocaleString()}`,
    margin,
    y
  );
  y += 14;

  if (result.insight) {
    doc.setTextColor(26, 25, 22);
    doc.setFontSize(10);
    const insight = doc.splitTextToSize(result.insight, pageW - margin * 2);
    doc.text(insight, margin, y);
    y += insight.length * 13 + 8;
  }

  autoTable(doc, {
    startY: y,
    head: [columns],
    body: result.rows.map((row) => columns.map((c) => flatten(row[c]))),
    styles: {
      fontSize: columns.length > 8 ? 7 : 8,
      cellPadding: 3,
      overflow: "linebreak",
      textColor: [26, 25, 22],
      lineColor: [211, 199, 180],
      lineWidth: 0.3,
    },
    headStyles: {
      fillColor: [232, 223, 208],
      textColor: [26, 25, 22],
      fontStyle: "bold",
    },
    alternateRowStyles: { fillColor: [255, 248, 238] },
    margin: { left: margin, right: margin },
    didDrawPage: (data) => {
      const page = doc.internal.getNumberOfPages();
      doc.setFontSize(8);
      doc.setTextColor(107, 102, 92);
      doc.text("PG Explorer  ·  internal", margin, doc.internal.pageSize.getHeight() - 16);
      doc.text(
        `Page ${page}`,
        pageW - margin,
        doc.internal.pageSize.getHeight() - 16,
        { align: "right" }
      );
      return data;
    },
  });

  if (result.sql) {
    doc.addPage();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(26, 25, 22);
    doc.text("SQL", margin, 48);
    doc.setFont("courier", "normal");
    doc.setFontSize(8);
    const sqlLines = doc.splitTextToSize(result.sql, pageW - margin * 2);
    doc.text(sqlLines, margin, 68);
  }

  doc.save(`${slug(result.title)}.pdf`);
}

export async function exportChartPng(result, png) {
  if (!png) throw new Error("No chart to export");
  const res = await fetch(png);
  const blob = await res.blob();
  downloadBlob(blob, `${slug(result.title)}-chart.png`);
}
