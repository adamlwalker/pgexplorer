async function json(path, opts = {}) {
  const method = (opts.method || "GET").toUpperCase();
  const headers = { ...(opts.headers || {}) };
  if (method !== "GET" && method !== "HEAD" && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(path, {
    credentials: "include",
    ...opts,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

export const api = {
  health: () => json("/api/health"),
  config: () => json("/api/config"),
  saveConfig: (body) => json("/api/config", { method: "POST", body: JSON.stringify(body) }),
  testDb: () => json("/api/config/test-db", { method: "POST", body: "{}" }),
  stopService: () => json("/api/service/stop", { method: "POST", body: "{}" }),
  schema: (table) => json(table ? `/api/schema?table=${encodeURIComponent(table)}` : "/api/schema"),
  categories: () => json("/api/sales-categories"),
  mapping: () => json("/api/mapping"),
  setup: () => json("/api/setup"),
  acceptSuggested: () => json("/api/setup/accept-suggested", { method: "POST", body: "{}" }),
  setupAnswer: (body) => json("/api/setup/answer", { method: "POST", body: JSON.stringify(body) }),
  finalize: (mapping) => json("/api/setup/finalize", { method: "POST", body: JSON.stringify({ mapping }) }),
  resetSetup: () => json("/api/setup/reset", { method: "POST", body: "{}" }),
  models: () => json("/api/models"),
  selectModel: (name) => json("/api/models/select", { method: "POST", body: JSON.stringify({ name }) }),
  startOllama: () => json("/api/models/start", { method: "POST", body: "{}" }),
  stopOllama: () => json("/api/models/stop", { method: "POST", body: "{}" }),
  removeModel: (name) => json("/api/models/remove", { method: "POST", body: JSON.stringify({ name }) }),
  runSql: (sql) => json("/api/sql", { method: "POST", body: JSON.stringify({ sql }) }),
  alerts: () => json("/api/alerts"),
  saveAlerts: (alerts) => json("/api/alerts", { method: "PUT", body: JSON.stringify({ alerts }) }),
  runAlert: (id) => json(`/api/alerts/${encodeURIComponent(id)}/run`, { method: "POST", body: "{}" }),
  reports: () => json("/api/reports"),
  runReport: (id, body = {}) =>
    json(`/api/reports/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify(body) }),
  saveReportPrefs: (hidden) => json("/api/reports/prefs", { method: "PUT", body: JSON.stringify({ hidden }) }),
  backup: () => json("/api/backup"),
  useBackupSource: (source) => json("/api/backup/use", { method: "POST", body: JSON.stringify({ source }) }),
  askHistory: () => json("/api/ask-history"),
  clearAskHistory: () => json("/api/ask-history", { method: "DELETE" }),
  rag: () => json("/api/rag"),
};

export function askStream(question, handlers, opts = {}) {
  return streamPost(
    "/api/ask",
    { question, printsmithQuestion: Boolean(opts.printsmithQuestion) },
    handlers
  );
}

export function pullModelStream(name, handlers) {
  return streamPost("/api/models/pull", { name }, handlers);
}

export function snapshotStream(handlers) {
  return streamPost("/api/backup/snapshot", {}, handlers);
}

export function deployStream(id, handlers) {
  return streamPost("/api/backup/deploy", { id }, handlers);
}

function streamPost(path, body, handlers) {
  return fetch(path, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then(async (res) => {
    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || res.statusText);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const chunks = buf.split("\n\n");
      buf = chunks.pop() || "";
      for (const chunk of chunks) {
        const ev = chunk.match(/^event: (.+)$/m)?.[1];
        const dataLine = chunk.match(/^data: (.+)$/m)?.[1];
        if (!ev || !dataLine) continue;
        let data = {};
        try {
          data = JSON.parse(dataLine);
        } catch {
          continue;
        }
        handlers.onEvent?.(ev, data);
        handlers[ev]?.(data);
      }
    }
  });
}
