import { test } from "node:test";
import assert from "node:assert/strict";
import {
  tokenize,
  chunkPage,
  buildIndex,
  retrieve,
  displayName,
  cleanText,
} from "../server/rag.js";

test("display names tidy the two shop PDFs", () => {
  assert.equal(displayName("Printsmith User Guide.pdf"), "PrintSmith User Guide");
  assert.equal(displayName("Group_ Quick Print Suite - PSV.pdf"), "Quick Print Suite (PSV)");
});

test("tokenize drops stopwords and keeps printsmith terms", () => {
  const tokens = tokenize("How do I add a job to the pending list?");
  assert.ok(tokens.includes("pending"));
  assert.ok(tokens.includes("list"));
  assert.ok(tokens.includes("job"));
  assert.ok(!tokens.includes("how"));
  assert.ok(!tokens.includes("the"));
});

test("chunkPage splits long pages on line breaks", () => {
  const text = Array.from({ length: 40 }, (_, i) => `Line ${i} about charge definitions and pricing.`).join("\n");
  const chunks = chunkPage({ document: "Guide", page: 12, text }, { maxChars: 180, overlap: 40 });
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((c) => c.page === 12 && c.document === "Guide"));
  assert.equal(chunkPage({ document: "Guide", page: 1, text: "too short" }).length, 0);
});

test("retrieve ranks the pending-list page over unrelated text", () => {
  const index = buildIndex([
    {
      document: "PrintSmith User Guide",
      page: 10,
      text: cleanText(
        "To put an invoice on the pending list, open the invoice and select the On Pending List check box. Pending list jobs wait for production."
      ),
    },
    {
      document: "PrintSmith User Guide",
      page: 80,
      text: "Charge definitions are used to price press work, stock, and bindery. Each charge has a method and a price.",
    },
    {
      document: "Quick Print Suite (PSV)",
      page: 2,
      text: "PrintSmith Vision 8.0 is now available to download from the communities website.",
    },
  ]);
  const hits = retrieve("how do I add a job to the pending list", index, 2);
  assert.ok(hits.length);
  assert.equal(hits[0].page, 10);
  assert.match(hits[0].text, /pending list/i);
});

test("pending-list how-to beats cash-register wording that also says pending list", () => {
  const index = buildIndex([
    {
      document: "PrintSmith User Guide",
      page: 157,
      text: "The Cash Register window lets you pick up invoices. Click Add Invoice. Invoices that are picked up are removed from the pending list and added to account history.",
    },
    {
      document: "PrintSmith User Guide",
      page: 130,
      text: "Pending Documents. When you first create a new document, PrintSmith Vision puts it on the pending list. This list includes all the active invoices and estimates in your shop and is displayed in the Pending Documents window.",
    },
    {
      document: "PrintSmith User Guide",
      page: 80,
      text: "Charge definitions are used to price press work, stock, and bindery.",
    },
  ]);
  const hits = retrieve("how do I add an invoice to the pending list", index, 2);
  assert.ok(hits.some((h) => h.page === 130), "pending-documents page should be in the top hits");
});

test("retrieve returns nothing for empty or stopword-only queries", () => {
  const index = buildIndex([{ document: "Guide", page: 1, text: "Pending list jobs wait for production on the shop floor." }]);
  assert.deepEqual(retrieve("the and or", index, 3), []);
  assert.deepEqual(retrieve("", index, 3), []);
});
