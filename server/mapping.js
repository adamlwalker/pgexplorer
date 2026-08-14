import fs from "node:fs";
import { MAPPING_PATH, SUGGESTED_MAPPING_PATH } from "./config.js";

export function loadMapping() {
  if (!fs.existsSync(MAPPING_PATH)) return null;
  return JSON.parse(fs.readFileSync(MAPPING_PATH, "utf8"));
}

export function loadSuggestedMapping() {
  return JSON.parse(fs.readFileSync(SUGGESTED_MAPPING_PATH, "utf8"));
}

export function saveMapping(mapping) {
  const next = {
    ...mapping,
    ready: true,
    savedAt: new Date().toISOString(),
  };
  fs.writeFileSync(MAPPING_PATH, JSON.stringify(next, null, 2));
  return next;
}

export function resetMapping() {
  if (fs.existsSync(MAPPING_PATH)) fs.unlinkSync(MAPPING_PATH);
}

export function mappingPromptBlock(mapping) {
  if (!mapping) {
    return "No domain mapping has been confirmed yet. Prefer information_schema-safe guesses and say what you assumed.";
  }

  const e = mapping.entities || {};
  const m = mapping.metrics || {};
  const g = mapping.glossary || {};

  return `
DOMAIN GLOSSARY (you MUST follow this; these words do not mean generic SQL terms):
${Object.entries(g)
  .map(([k, v]) => `- ${k}: ${v}`)
  .join("\n")}

ENTITY MAP:
- customer → table ${e.customer?.table} (id=${e.customer?.idColumn}, name=${e.customer?.nameColumn}, code=${e.customer?.codeColumn})
  filters: ${(e.customer?.filters || []).join(" AND ") || "none"}
- invoice / purchase → table ${e.invoice?.table} alias ${e.invoice?.alias || "i"}
  number=${e.invoice?.numberColumn}, title=${e.invoice?.titleColumn},
  amount=${e.invoice?.amountColumn}, date=${e.invoice?.dateColumn},
  customer FK=${e.invoice?.customerFk}
  posted invoices only: ${e.invoice?.postedJoin}
  filters: ${(e.invoice?.filters || []).join(" AND ")}
- estimates: ${e.estimate?.note || "exclude"}

METRIC SQL FRAGMENTS (use usedsalescategory usc + salescategory sc joined to posted invoices):
- sales: ${m.sales?.sql}  -- ${m.sales?.description}
- postage: ${m.postage?.sql}  -- ${m.postage?.description}
- outside_sales: ${m.outside_sales?.sql}  -- ${m.outside_sales?.description}

JOIN for category breakdown:
${mapping.joins?.invoice_sales_breakdown || ""}
`.trim();
}
