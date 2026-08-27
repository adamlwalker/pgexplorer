import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config.js";
import { chat } from "./llm.js";

const INDEX_VERSION = 1;
const CACHE_PATH = path.join(ROOT, "data", "rag-index.json");
const K1 = 1.2;
const B = 0.75;
const DEFAULT_K = 8;

const STOP = new Set(`
  a an the and or of to in on for is are be as at by with from that this it its
  you your we our if into about can how what when where which who do does did
  will than then them they their there these those was were been being not no
  so such just also only more most some any all each other own over after before
  out up down off via per using use used please tell me i
`.trim().split(/\s+/));

let memoryIndex = null;
let indexPromise = null;

export function documentsDir() {
  const extra = process.resourcesPath && path.join(process.resourcesPath, "documents");
  if (extra && fs.existsSync(extra)) return extra;
  return path.join(ROOT, "documents");
}

export function displayName(filename) {
  let name = String(filename || "")
    .replace(/\.pdf$/i, "")
    .replace(/^Group_\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (/printsmith user guide/i.test(name)) return "PrintSmith User Guide";
  if (/quick print suite/i.test(name)) return "Quick Print Suite (PSV)";
  return name || filename;
}

export function cleanText(text) {
  return String(text || "")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function stem(token) {
  if (token.length <= 3) return token;
  if (token.endsWith("ies") && token.length > 5) return `${token.slice(0, -3)}y`;
  if (/(xes|zes|ses|ches|shes)$/.test(token) && token.length > 5) return token.slice(0, -2);
  if (token.endsWith("s") && !token.endsWith("ss") && !token.endsWith("us") && token.length > 4) {
    return token.slice(0, -1);
  }
  return token;
}

export function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP.has(t))
    .map(stem);
}

function expandQuery(tokens) {
  const set = new Set(tokens);
  const extra = [];
  if (set.has("pending") && (set.has("list") || set.has("document"))) {
    extra.push("document", "pending");
  }
  return extra.length ? [...tokens, ...extra] : tokens;
}

export function chunkPage({ document, page, text }, { maxChars = 1400, overlap = 180 } = {}) {
  const cleaned = cleanText(text);
  if (cleaned.length < 40) return [];
  if (cleaned.length <= maxChars) return [{ document, page, text: cleaned }];
  const parts = [];
  let start = 0;
  while (start < cleaned.length) {
    let end = Math.min(cleaned.length, start + maxChars);
    if (end < cleaned.length) {
      const breakAt = cleaned.lastIndexOf("\n", end);
      if (breakAt > start + maxChars * 0.55) end = breakAt;
    }
    const slice = cleaned.slice(start, end).trim();
    if (slice.length >= 40) parts.push({ document, page, text: slice });
    if (end >= cleaned.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return parts;
}

export function buildIndex(chunks, files = []) {
  const tf = [];
  const df = new Map();
  const docLen = [];
  for (const chunk of chunks) {
    const tokens = tokenize(chunk.text);
    docLen.push(tokens.length);
    const counts = new Map();
    for (const t of tokens) counts.set(t, (counts.get(t) || 0) + 1);
    tf.push(counts);
    for (const t of counts.keys()) df.set(t, (df.get(t) || 0) + 1);
  }
  const totalLen = docLen.reduce((a, b) => a + b, 0);
  return {
    chunks,
    files,
    tf,
    df,
    docLen,
    avgdl: docLen.length ? totalLen / docLen.length : 0,
  };
}

function queryNgrams(tokens) {
  const grams = [];
  for (let n = 2; n <= 3; n++) {
    for (let i = 0; i + n <= tokens.length; i++) grams.push(tokens.slice(i, i + n).join(" "));
  }
  return grams;
}

function bm25Score(terms, index, i) {
  const N = index.chunks.length;
  const dl = index.docLen[i] || 0;
  const avgdl = index.avgdl || 1;
  let score = 0;
  for (const term of terms) {
    const df = index.df.get(term) || 0;
    if (!df) continue;
    const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
    const tf = index.tf[i].get(term) || 0;
    const denom = tf + K1 * (1 - B + B * (dl / avgdl));
    score += idf * ((tf * (K1 + 1)) / (denom || 1));
  }
  return score;
}

export function retrieve(query, index, k = DEFAULT_K) {
  const qTokens = expandQuery(tokenize(query));
  if (!qTokens.length || !index?.chunks?.length) return [];
  const N = index.chunks.length;
  const unique = [...new Set(qTokens)];
  const rare = unique.filter((t) => (index.df.get(t) || 0) / N < 0.28);
  const terms = rare.length ? rare : unique;
  const phrases = queryNgrams(unique);
  const scored = index.chunks.map((chunk, i) => {
    let score = bm25Score(terms, index, i);
    const lower = chunk.text.toLowerCase();
    for (const phrase of phrases) {
      if (lower.includes(phrase)) score += 3.4 * phrase.split(" ").length;
    }
    const head = lower.slice(0, 220);
    for (const term of terms) {
      if (head.includes(term)) score += 2.4;
    }
    if (/user guide/i.test(chunk.document)) score *= 1.12;
    else if (/quick print suite/i.test(chunk.document)) score *= 0.88;
    return { ...chunk, score };
  });
  const ranked = scored.filter((h) => h.score > 0).sort((a, b) => b.score - a.score);
  const picked = [];
  const seenPages = new Set();
  for (const hit of ranked) {
    const key = `${hit.document}:${hit.page}`;
    if (seenPages.has(key) && picked.length >= Math.min(3, k)) continue;
    seenPages.add(key);
    picked.push(hit);
    if (picked.length >= k) break;
  }
  return picked;
}

function listPdfFiles() {
  const dir = documentsDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.toLowerCase().endsWith(".pdf") && !name.startsWith("."))
    .sort()
    .map((name) => {
      const full = path.join(dir, name);
      const st = fs.statSync(full);
      return { name, full, size: st.size, mtimeMs: st.mtimeMs };
    });
}

function cacheMatches(cache, files) {
  if (!cache || cache.version !== INDEX_VERSION || !Array.isArray(cache.files) || !Array.isArray(cache.chunks)) {
    return false;
  }
  if (cache.files.length !== files.length) return false;
  return files.every((f, i) => {
    const c = cache.files[i];
    return c && c.name === f.name && c.size === f.size && Math.abs((c.mtimeMs || 0) - f.mtimeMs) < 1;
  });
}

async function extractPdfPages(filePath) {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const data = new Uint8Array(fs.readFileSync(filePath));
  const pdf = await getDocumentProxy(data);
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  const pages = Array.isArray(text) ? text : [text];
  return { totalPages, pages };
}

async function buildFromPdfs(files, onProgress) {
  const chunks = [];
  const meta = [];
  for (const file of files) {
    onProgress?.(`Reading ${displayName(file.name)}…`);
    const { totalPages, pages } = await extractPdfPages(file.full);
    const document = displayName(file.name);
    let kept = 0;
    pages.forEach((pageText, idx) => {
      const made = chunkPage({ document, page: idx + 1, text: pageText });
      kept += made.length;
      chunks.push(...made);
    });
    meta.push({
      name: file.name,
      displayName: document,
      size: file.size,
      mtimeMs: file.mtimeMs,
      pages: totalPages,
      chunks: kept,
    });
  }
  return { files: meta, chunks };
}

function writeCache(payload) {
  fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
  fs.writeFileSync(CACHE_PATH, JSON.stringify(payload));
}

function readCache() {
  try {
    return JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"));
  } catch {
    return null;
  }
}

export async function ensureIndex({ onProgress } = {}) {
  if (memoryIndex) return memoryIndex;
  if (indexPromise) return indexPromise;
  indexPromise = (async () => {
    const files = listPdfFiles();
    if (!files.length) {
      throw new Error(`No PDF manuals found in ${documentsDir()}`);
    }
    const cache = readCache();
    if (cacheMatches(cache, files)) {
      memoryIndex = buildIndex(cache.chunks, cache.files);
      return memoryIndex;
    }
    const built = await buildFromPdfs(files, onProgress);
    writeCache({
      version: INDEX_VERSION,
      builtAt: new Date().toISOString(),
      files: built.files,
      chunks: built.chunks,
    });
    memoryIndex = buildIndex(built.chunks, built.files);
    return memoryIndex;
  })().catch((err) => {
    memoryIndex = null;
    throw err;
  }).finally(() => {
    indexPromise = null;
  });
  return indexPromise;
}

export function ragStatus() {
  if (!memoryIndex) {
    const files = listPdfFiles();
    return {
      ready: false,
      documents: files.map((f) => ({ name: displayName(f.name), file: f.name })),
      chunks: 0,
    };
  }
  return {
    ready: true,
    documents: memoryIndex.files.map((f) => ({
      name: f.displayName || displayName(f.name),
      file: f.name,
      pages: f.pages,
      chunks: f.chunks,
    })),
    chunks: memoryIndex.chunks.length,
  };
}

export async function warmupRag() {
  const index = await ensureIndex();
  return ragStatus();
}

function excerpt(text, n = 280) {
  const t = cleanText(text);
  return t.length <= n ? t : `${t.slice(0, n).trim()}…`;
}

const SYSTEM = `You are a PrintSmith Vision assistant for a print shop. Answer using ONLY the manual excerpts provided.
Rules:
- If the excerpts do not contain the answer, say you do not have that in the manuals. Do not guess.
- Never write SQL. Never query or mention the shop database. Never invent menu names or clicks.
- Cite sources as [document p. N] after the claim they support.
- Write for a counter person: short paragraphs, numbered steps for procedures.`;

export async function askDocs(question, { onEvent } = {}) {
  const emit = (type, data) => {
    if (onEvent) onEvent(type, data);
  };

  emit("status", { message: "Loading PrintSmith manuals…" });
  const index = await ensureIndex({
    onProgress: (message) => emit("status", { message }),
  });

  emit("status", { message: "Searching the manuals…" });
  const hits = retrieve(question, index, DEFAULT_K);
  const sources = hits.map((h) => ({
    document: h.document,
    page: h.page,
    excerpt: excerpt(h.text),
  }));

  emit("plan", {
    title: "PrintSmith manuals",
    sql: "",
    chart: null,
    model: "",
    mode: "docs",
  });
  emit("result", {
    columns: [],
    rows: [],
    rowCount: 0,
    chart: null,
    sources,
    mode: "docs",
  });

  if (!hits.length) {
    const payload = {
      title: "PrintSmith manuals",
      sql: "",
      columns: [],
      rows: [],
      rowCount: 0,
      chart: null,
      insight:
        "I could not find that in the PrintSmith manuals on this server. Try a different wording, or uncheck “Ask a PrintSmith question” to query shop data.",
      model: "docs",
      mode: "docs",
      sources: [],
    };
    emit("done", payload);
    return payload;
  }

  emit("status", { message: "Answering from the manuals…" });
  const context = hits
    .map((h, i) => `[${i + 1}] ${h.document}, page ${h.page}\n${h.text}`)
    .join("\n\n");
  const { text, model } = await chat({
    messages: [
      { role: "system", content: SYSTEM },
      {
        role: "user",
        content: `QUESTION:\n${question}\n\nMANUAL EXCERPTS:\n${context}`,
      },
    ],
    temperature: 0.15,
  });

  const payload = {
    title: "PrintSmith manuals",
    sql: "",
    columns: [],
    rows: [],
    rowCount: 0,
    chart: null,
    insight: (text || "").trim() || "The model returned an empty answer.",
    model,
    mode: "docs",
    sources,
  };
  emit("done", payload);
  return payload;
}
