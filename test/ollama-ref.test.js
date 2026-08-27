import { test } from "node:test";
import assert from "node:assert/strict";
import { parseOllamaRef } from "../server/llm.js";

test("parses library urls and names", () => {
  assert.equal(parseOllamaRef("qwen2.5-coder:7b"), "qwen2.5-coder:7b");
  assert.equal(parseOllamaRef("https://ollama.com/library/qwen2.5-coder"), "qwen2.5-coder");
  assert.equal(parseOllamaRef("https://ollama.com/library/llama3.1:8b"), "llama3.1:8b");
  assert.equal(parseOllamaRef("ollama pull mistral"), "mistral");
});
