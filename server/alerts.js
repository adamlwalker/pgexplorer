import fs from "node:fs";
import { Cron } from "croner";
import { ALERTS_PATH } from "./config.js";
import { query } from "./db.js";

const jobs = new Map();
const history = new Map();
const listeners = new Set();

export function loadAlerts() {
  if (!fs.existsSync(ALERTS_PATH)) return [];
  return JSON.parse(fs.readFileSync(ALERTS_PATH, "utf8"));
}

export function saveAlerts(alerts) {
  fs.writeFileSync(ALERTS_PATH, JSON.stringify(alerts, null, 2));
  restartScheduler();
  return alerts;
}

export function subscribeAlerts(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(event) {
  for (const fn of listeners) {
    try {
      fn(event);
    } catch {
      // ignore
    }
  }
}

export async function runAlert(alert) {
  const started = new Date().toISOString();
  let rows = [];
  if (alert.kind === "counter_invoices") {
    const names = (alert.params?.names || ["counter", "counter2", "counter3"]).map((n) => n.toLowerCase());
    const hours = Number(alert.params?.hours || 24);
    const res = await query(
      `
      SELECT i.invoicenumber, i.invoicecreated, i.takenby, i.name AS title, i.grandtotal
      FROM invoicebase i
      JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false
      WHERE COALESCE(i.voided, false) = false
        AND COALESCE(i.isdeleted, false) = false
        AND i.invoicecreated >= NOW() - ($1 || ' hours')::interval
        AND LOWER(COALESCE(i.takenby, '')) = ANY($2::text[])
      ORDER BY i.invoicecreated DESC
      `,
      [String(hours), names]
    );
    rows = res.rows;
  } else if (alert.kind === "past_due_90") {
    const exclude = alert.params?.excludeNameContains || "KEYWORD";
    const res = await query(
      `
      SELECT a.title, a.accountid, a.balance, a.balance90day, a.phonemain, a.lastinvoicedate, a.lastpaymentdate
      FROM account a
      WHERE COALESCE(a.isdeleted, false) = false
        AND COALESCE(a.balance90day, 0) > 0
        AND a.title NOT ILIKE $1
      ORDER BY a.balance90day DESC
      `,
      [`%${exclude}%`]
    );
    rows = res.rows;
  } else if (alert.kind === "sql") {
    const res = await query(alert.params.sql);
    rows = res.rows;
  } else {
    throw new Error(`Unknown alert kind: ${alert.kind}`);
  }

  const result = {
    id: alert.id,
    name: alert.name,
    ranAt: started,
    count: rows.length,
    rows,
    fired: rows.length > 0,
  };
  history.set(alert.id, result);
  if (result.fired) emit(result);
  return result;
}

export function alertHistory() {
  return [...history.values()].sort((a, b) => (a.ranAt < b.ranAt ? 1 : -1));
}

export function restartScheduler() {
  for (const job of jobs.values()) job.stop();
  jobs.clear();
  for (const alert of loadAlerts()) {
    if (!alert.enabled || !alert.cron) continue;
    try {
      const job = new Cron(alert.cron, { name: alert.id, protect: true }, () => {
        runAlert(alert).catch((err) => {
          history.set(alert.id, {
            id: alert.id,
            name: alert.name,
            ranAt: new Date().toISOString(),
            count: 0,
            rows: [],
            fired: false,
            error: err.message,
          });
        });
      });
      jobs.set(alert.id, job);
    } catch (err) {
      history.set(alert.id, {
        id: alert.id,
        name: alert.name,
        ranAt: new Date().toISOString(),
        error: `Invalid cron: ${err.message}`,
        fired: false,
        count: 0,
        rows: [],
      });
    }
  }
}
