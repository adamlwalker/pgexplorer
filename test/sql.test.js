import { test } from "node:test";
import assert from "node:assert/strict";
import { assertSafeSelect, extractSql } from "../server/sql.js";

test("allows select and with", () => {
  assert.equal(assertSafeSelect("SELECT 1"), "SELECT 1");
  assert.match(assertSafeSelect("WITH x AS (SELECT 1) SELECT * FROM x"), /WITH/i);
});

test("rejects destructive sql", () => {
  assert.throws(() => assertSafeSelect("DELETE FROM account"), /SELECT|forbidden/i);
  assert.throws(() => assertSafeSelect("DROP TABLE account"), /SELECT|forbidden/i);
  assert.throws(() => assertSafeSelect("SELECT 1; SELECT 2"), /single/i);
  assert.throws(() => assertSafeSelect("UPDATE account SET title='x'"), /SELECT|forbidden/i);
  assert.throws(() => assertSafeSelect("SELECT * FROM account; DROP TABLE account"), /single|forbidden/i);
});

test("extracts fenced sql", () => {
  assert.match(extractSql("```sql\nSELECT 1\n```"), /SELECT 1/);
});
