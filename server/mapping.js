import fs from "node:fs";
import { MAPPING_PATH } from "./config.js";
import { PRINTSMITH_MAPPING, printsmithMapping, printsmithPromptBlock } from "./printsmith.js";

export function loadSuggestedMapping() {
  return printsmithMapping();
}

export function loadMapping() {
  // Shop schema is fixed — always use the baked-in PrintSmith map.
  return printsmithMapping();
}

export function ensureMapping() {
  const current = fs.existsSync(MAPPING_PATH) ? loadMapping() : null;
  if (current?.ready && current?.entities?.invoice && current?.entities?.customer) {
    return current;
  }
  return saveMapping(printsmithMapping());
}

export function saveMapping(mapping) {
  const next = {
    ...PRINTSMITH_MAPPING,
    ...mapping,
    ready: true,
    savedAt: new Date().toISOString(),
  };
  fs.writeFileSync(MAPPING_PATH, JSON.stringify(next, null, 2));
  return next;
}

export function resetMapping() {
  return saveMapping({ ...printsmithMapping(), source: "baked-in" });
}

export function mappingPromptBlock(_mapping) {
  return printsmithPromptBlock();
}
