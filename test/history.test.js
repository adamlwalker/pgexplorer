import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeAskHistory } from "../server/history.js";

test("newest question moves to the front and is unique", () => {
  const next = mergeAskHistory(["older", "oldest"], "newer");
  assert.deepEqual(next, ["newer", "older", "oldest"]);
  assert.deepEqual(mergeAskHistory(["a", "b", "c"], "b"), ["b", "a", "c"]);
});

test("keeps only five questions", () => {
  const next = mergeAskHistory(["1", "2", "3", "4", "5"], "0");
  assert.deepEqual(next, ["0", "1", "2", "3", "4"]);
});
