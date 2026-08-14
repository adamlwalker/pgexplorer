async function json(path, opts) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

export const api = {
  health: () => json("/api/health"),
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
  runSql: (sql) => json("/api/sql", { method: "POST", body: JSON.stringify({ sql }) }),
};

export function askStream(question, handlers) {
  return fetch("/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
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
