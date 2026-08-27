import { test } from "node:test";
import assert from "node:assert/strict";
import { compileIntent, parseNameClauses } from "../server/intents.js";
import { loadSuggestedMapping } from "../server/mapping.js";

const mapping = loadSuggestedMapping();

test("high spenders intent", () => {
  const plan = compileIntent(
    "Find all customers who have spent more than $400 in the past 30 days along with invoices",
    mapping
  );
  assert.ok(plan);
  assert.match(plan.sql, /grandtotal/i);
  assert.match(plan.sql, /30 days/i);
});

test("monthly three line intent", () => {
  const plan = compileIntent(
    "Chart monthly spending for 12 months with Sales, Postage, and Outside Sales",
    mapping
  );
  assert.ok(plan);
  assert.deepEqual(plan.chart.y, ["sales", "postage", "outside_sales"]);
});

test("unknown question is not compiled", () => {
  assert.equal(compileIntent("what is the weather", mapping), null);
});

test("parseNameClauses picks exclude lists and ignores metric words", () => {
  const a = parseNameClauses("Not including volvo what customers have a 90 day balance?");
  assert.deepEqual(a.exclude, ["volvo"]);
  const b = parseNameClauses("top 10 this year excluding postage");
  assert.deepEqual(b.exclude, []);
});

test("top customers this year", () => {
  const plan = compileIntent("Who are the top 10 customers by spend this year?", mapping);
  assert.ok(plan);
  assert.match(plan.sql, /LIMIT 10/i);
  assert.match(plan.sql, /date_trunc\('year'/i);
  assert.equal(plan.chart.y[0], "spent");
});

test("top customers by subtotal minus postage", () => {
  const plan = compileIntent(
    "Who are the top 10 customers by subtotal this year subtracting postage?",
    mapping
  );
  assert.ok(plan);
  assert.match(plan.sql, /subtotal/i);
  assert.match(plan.sql, /Postage/i);
  assert.match(plan.sql, /usedsalescategory/i);
  assert.equal(plan.chart.y[0], "net");
  assert.match(plan.title, /postage/i);
});

test("top customers with contacts is a list not a chart", () => {
  const plan = compileIntent(
    "show contact names and contact addresses of our top 8 customers in the past 30 days",
    mapping
  );
  assert.ok(plan);
  assert.equal(plan.chart, null);
  assert.match(plan.sql, /LIMIT 8/i);
  assert.match(plan.sql, /30 days/i);
  assert.match(plan.sql, /contact/i);
  assert.match(plan.sql, /party/i);
  assert.match(plan.sql, /street1/i);
  assert.match(plan.sql, /contact_name/i);
});

test("overdue pending is shop-floor wanted date, not AR aging", () => {
  const plan = compileIntent("Show overdue pending invoices", mapping);
  assert.ok(plan);
  assert.match(plan.sql, /wanteddate/i);
  assert.match(plan.sql, /onpendinglist/i);
});

test("press schedule intent", () => {
  const plan = compileIntent("What's on the press schedule?", mapping);
  assert.ok(plan);
  assert.match(plan.sql, /pressdefinition/i);
});

test("new customers this month", () => {
  const plan = compileIntent("New customers this month", mapping);
  assert.ok(plan);
  assert.match(plan.sql, /accountcreateddate/i);
  assert.match(plan.sql, /walkin/i);
});

test("90 day past due", () => {
  const plan = compileIntent("Which accounts have a 90-day past due balance?", mapping);
  assert.ok(plan);
  assert.match(plan.sql, /balance90day/i);
  assert.doesNotMatch(plan.sql, /NOT LIKE/i);
});

test("90 day past due excluding volvo drops the name filter into SQL", () => {
  for (const q of [
    "Which accounts have a 90-day past due balance that don't have Volvo or VOLVO in the customer name?",
    "Not including volvo what customers have a 90 day balance?",
  ]) {
    const plan = compileIntent(q, mapping);
    assert.ok(plan, q);
    assert.match(plan.sql, /balance90day/i);
    assert.match(plan.sql, /NOT LIKE '%volvo%'/i);
    assert.match(plan.title, /excluding volvo/i);
  }
});

test("counter invoices last 24 hours", () => {
  const plan = compileIntent(
    "Show invoices taken by Counter, Counter2, or Counter3 in the last 24 hours.",
    mapping
  );
  assert.ok(plan);
  assert.match(plan.sql, /counter2/i);
  assert.match(plan.sql, /24 hours/i);
});

test("sales by category this year", () => {
  const plan = compileIntent("Show sales by category this year", mapping);
  assert.ok(plan);
  assert.match(plan.sql, /usedsalescategory/i);
  assert.match(plan.sql, /sc\.name/i);
});

test("open estimates", () => {
  const plan = compileIntent("List open estimates", mapping);
  assert.ok(plan);
  assert.match(plan.sql, /JOIN estimate/i);
  assert.match(plan.sql, /Won/i);
});

test("unpaid invoices", () => {
  const plan = compileIntent("Show unpaid invoices", mapping);
  assert.ok(plan);
  assert.match(plan.sql, /amountdue/i);
});

test("recent invoices", () => {
  const plan = compileIntent("Show the last 15 invoices", mapping);
  assert.ok(plan);
  assert.match(plan.sql, /LIMIT 15/i);
});

test("pending list intent", () => {
  const plan = compileIntent("Show the pending list", mapping);
  assert.ok(plan);
  assert.match(plan.sql, /onpendinglist/i);
  assert.match(plan.sql, /JOIN invoice /i);
  assert.doesNotMatch(plan.sql, /UNION ALL/i);
  assert.doesNotMatch(plan.sql, /JOIN estimate/i);
});

test("last 10 api messages is the REST log, not spend", () => {
  for (const q of ["what are the last 10 api messages?", "what are the last 10 apimessages?", "Show the last 10 API messages"]) {
    const plan = compileIntent(q, mapping);
    assert.ok(plan, q);
    assert.match(plan.sql, /FROM apimessages/i);
    assert.match(plan.sql, /LIMIT 10/i);
    assert.doesNotMatch(plan.sql, /invoicebase/i);
    assert.doesNotMatch(plan.sql, /grandtotal/i);
    assert.equal(plan.chart, null);
  }
});

test("last 10 customers is newest accounts, not top spend", () => {
  const plan = compileIntent("what are the last 10 customers?", mapping);
  assert.ok(plan);
  assert.match(plan.sql, /accountcreateddate/i);
  assert.doesNotMatch(plan.sql, /grandtotal/i);
});

test("last 10 jobs is jobs not invoices spend", () => {
  const plan = compileIntent("last 10 jobs", mapping);
  assert.ok(plan);
  assert.match(plan.sql, /jobbase/i);
  assert.doesNotMatch(plan.sql, /SUM\(/i);
});

test("last 10 journal entries is journal table", () => {
  const plan = compileIntent("last 10 journal entries", mapping);
  assert.ok(plan);
  assert.match(plan.sql, /FROM journal/i);
  assert.doesNotMatch(plan.sql, /grandtotal/i);
});
