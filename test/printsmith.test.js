import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PRINTSMITH_MAPPING,
  printsmithPromptBlock,
  CORE_TABLES,
  DOMAIN_FACTS,
} from "../server/printsmith.js";
import { loadMapping, loadSuggestedMapping, mappingPromptBlock } from "../server/mapping.js";
import { pickDefaultModel } from "../server/llm.js";

test("baked-in mapping is ready and names the real tables", () => {
  assert.equal(PRINTSMITH_MAPPING.ready, true);
  assert.equal(PRINTSMITH_MAPPING.entities.customer.table, "account");
  assert.equal(PRINTSMITH_MAPPING.entities.invoice.table, "invoicebase");
  assert.equal(PRINTSMITH_MAPPING.entities.invoice.dateColumn, "pickupdate");
  assert.equal(PRINTSMITH_MAPPING.entities.invoice.amountColumn, "grandtotal");
});

test("catalog is compact and mentions the shop rules", () => {
  const text = printsmithPromptBlock();
  assert.ok(text.length < 16000, `catalog too large for phi4 (${text.length})`);
  assert.match(text, /apimessages/);
  assert.match(text, /pickupdate/);
  assert.match(text, /grandtotal/);
  assert.match(text, /Brokered Printing/);
  assert.match(text, /invoicebase i INNER JOIN invoice/);
  assert.match(text, /parentjob_id/);
  assert.match(text, /depositentry/);
  assert.match(text, /accountcreateddate/);
  assert.match(text, /CASE WHEN/);
  assert.match(text, /PostgreSQL 9\.3/);
  assert.match(PRINTSMITH_MAPPING.metrics.sales.sql, /CASE WHEN/);
  assert.doesNotMatch(PRINTSMITH_MAPPING.metrics.sales.sql, /FILTER/);
});

test("loadMapping is always ready without an interview", () => {
  const mapping = loadMapping();
  assert.equal(mapping.ready, true);
  assert.equal(loadSuggestedMapping().entities.customer.nameColumn, "title");
  assert.match(mappingPromptBlock(mapping), /PRINTSMITH MIS/);
});

test("core tables and domain facts are present", () => {
  assert.ok(CORE_TABLES.includes("account"));
  assert.ok(CORE_TABLES.includes("usedsalescategory"));
  assert.ok(CORE_TABLES.includes("apimessages"));
  assert.ok(DOMAIN_FACTS.some((f) => /invoice/i.test(f.term)));
});

test("pickDefaultModel prefers phi4", () => {
  const name = pickDefaultModel(
    [{ name: "llama3:8b" }, { name: "phi4-mini:latest" }, { name: "qwen2.5-coder:7b" }],
    ""
  );
  assert.equal(name, "phi4-mini:latest");
});

test("pickDefaultModel keeps an installed configured model", () => {
  assert.equal(
    pickDefaultModel([{ name: "phi4-mini:latest" }, { name: "qwen2.5-coder:7b" }], "qwen2.5-coder:7b"),
    "qwen2.5-coder:7b"
  );
});
