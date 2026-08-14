import { loadSchema, sampleSalesCategories } from "./schema.js";
import { loadSuggestedMapping, loadMapping, saveMapping, mappingPromptBlock } from "./mapping.js";
import { chat, parseJsonLoose } from "./llm.js";

const QUESTIONS = [
  {
    id: "customer",
    prompt:
      "When you say “customer”, what is that in this database? Is it `account`, `contact`, or something else? What column is the customer’s display name?",
  },
  {
    id: "invoice",
    prompt:
      "A purchase / invoice is stored in `invoicebase`, but that table also holds estimates and templates. How should we identify a real posted invoice (vs an estimate), and which date is the sale date — `pickupdate`, `invoicecreated`, or `ordereddate`? Which amount is “spent” — `grandtotal` or `subtotal`?",
  },
  {
    id: "postage",
    prompt:
      "“Postage” means money customers spent on postage through us. I see a sales category named Postage (marked nonsale) on `usedsalescategory`. Is that the right definition, or is postage `invoicebase.shipprice` / `shipcharges`?",
  },
  {
    id: "outside_sales",
    prompt:
      "What does “outside sales” mean here? Candidates I can see: brokered/outsourced work (`Brokered Printing`, `Outside Bindery`), or something else. Which categories should count?",
  },
  {
    id: "sales",
    prompt:
      "For a chart of Sales vs Postage vs Outside Sales, what should the Sales line include? Suggested: in-house product sales — all `usedsalescategory` amounts that are not nonsale and not the outside/brokered categories.",
  },
];

export async function setupContext() {
  const schema = await loadSchema();
  const categories = await sampleSalesCategories();
  const suggested = loadSuggestedMapping();
  const current = loadMapping();
  return {
    questions: QUESTIONS,
    suggested,
    current,
    categories,
    tableCount: schema.tableNames.length,
    coreTables: ["account", "invoicebase", "invoice", "estimate", "salescategory", "usedsalescategory"],
  };
}

export async function interpretSetupAnswer({ questionId, answer, draft }) {
  const suggested = loadSuggestedMapping();
  const schema = await loadSchema();
  const categories = await sampleSalesCategories();
  const question = QUESTIONS.find((q) => q.id === questionId);

  const sys = `You update a domain-mapping JSON for a PrintSmith MIS Postgres database.
Return ONLY JSON: { "mappingPatch": { ...partial mapping... }, "summary": "one sentence", "confidence": 0-1 }

Current draft mapping:
${JSON.stringify(draft || suggested, null, 2)}

Suggested defaults:
${mappingPromptBlock(suggested)}

Sales categories currently used (name, nonsale, shipping, amount):
${categories.map((c) => `- ${c.name} nonsale=${c.nonsale} shipping=${c.shipping} amount=${c.amount}`).join("\n")}

Relevant tables: ${schema.tableNames.filter((n) => /account|invoice|sales|postage|charge|contact/.test(n)).join(", ")}
`;

  const { text } = await chat({
    messages: [
      { role: "system", content: sys },
      {
        role: "user",
        content: `Question: ${question?.prompt}\nUser answer: ${answer}`,
      },
    ],
    format: "json",
    temperature: 0.1,
  });

  let parsed;
  try {
    parsed = parseJsonLoose(text);
  } catch {
    parsed = { mappingPatch: {}, summary: text.slice(0, 280), confidence: 0.3 };
  }
  const next = deepMerge(draft || suggested, parsed.mappingPatch || {});
  return { mapping: next, summary: parsed.summary, confidence: parsed.confidence ?? 0.5 };
}

export function acceptSuggested() {
  const suggested = loadSuggestedMapping();
  return saveMapping({ ...suggested, source: "suggested" });
}

export function finalizeMapping(draft) {
  return saveMapping({ ...draft, source: draft?.source || "interview" });
}

function deepMerge(a, b) {
  if (Array.isArray(b)) return b;
  if (b && typeof b === "object") {
    const out = { ...(a || {}) };
    for (const [k, v] of Object.entries(b)) out[k] = deepMerge(a?.[k], v);
    return out;
  }
  return b === undefined ? a : b;
}
