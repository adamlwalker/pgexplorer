import { sampleSalesCategories } from "./schema.js";
import { loadSuggestedMapping, loadMapping, saveMapping, resetMapping } from "./mapping.js";
import { DOMAIN_FACTS, CORE_TABLES } from "./printsmith.js";

export async function setupContext() {
  const suggested = loadSuggestedMapping();
  const current = loadMapping();
  let categories = [];
  try {
    categories = await sampleSalesCategories();
  } catch {
    categories = [];
  }
  return {
    questions: [],
    suggested,
    current,
    categories,
    facts: DOMAIN_FACTS,
    coreTables: CORE_TABLES,
    bakedIn: true,
  };
}

export function acceptSuggested() {
  return saveMapping({ ...loadSuggestedMapping(), source: "baked-in" });
}

export function finalizeMapping(draft) {
  return saveMapping({ ...(draft || loadSuggestedMapping()), source: draft?.source || "baked-in" });
}

export function resetSetup() {
  return resetMapping();
}

export async function interpretSetupAnswer() {
  const mapping = loadMapping();
  return {
    mapping,
    summary: "PrintSmith mapping is baked in; interview answers are no longer applied.",
    confidence: 1,
  };
}
