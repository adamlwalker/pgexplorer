import fs from "node:fs";
import { ASK_HISTORY_PATH } from "./config.js";

const MAX = 5;

export function loadAskHistory() {
  if (!fs.existsSync(ASK_HISTORY_PATH)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(ASK_HISTORY_PATH, "utf8"));
    const questions = Array.isArray(data) ? data : data.questions;
    return (questions || []).map((q) => String(q || "").trim()).filter(Boolean).slice(0, MAX);
  } catch {
    return [];
  }
}

export function mergeAskHistory(existing, question, max = MAX) {
  const text = String(question || "").trim();
  if (!text) return (existing || []).slice(0, max);
  return [text, ...(existing || []).filter((q) => q !== text)].slice(0, max);
}

export function rememberAsk(question) {
  const next = mergeAskHistory(loadAskHistory(), question);
  fs.writeFileSync(ASK_HISTORY_PATH, JSON.stringify({ questions: next, savedAt: new Date().toISOString() }, null, 2));
  return next;
}

export function clearAskHistory() {
  fs.writeFileSync(ASK_HISTORY_PATH, JSON.stringify({ questions: [], savedAt: new Date().toISOString() }, null, 2));
  return [];
}
