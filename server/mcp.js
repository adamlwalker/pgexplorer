import { PROTOCOL_VERSION } from "./config.js";
import { ask, runSelect } from "./agent.js";
import { loadSchema, listTablesBrief } from "./schema.js";
import { loadMapping } from "./mapping.js";
import { listReports, runReport } from "./reports.js";
import { loadAlerts, runAlert, alertHistory } from "./alerts.js";
import { assertSafeSelect } from "./sql.js";

const SERVER_INFO = {
  name: "pgexplorer",
  title: "PG Explorer",
  version: "1.0.0",
};

const TOOLS = [
  {
    name: "ask_data",
    title: "Ask PrintSmith data",
    description: "Natural-language question against the MIS database. Returns SQL, rows, and an insight.",
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string", description: "Plain-English analytics question" },
      },
      required: ["question"],
    },
  },
  {
    name: "run_sql",
    title: "Run read-only SQL",
    description: "Execute a single SELECT/WITH query. Destructive SQL is rejected.",
    inputSchema: {
      type: "object",
      properties: {
        sql: { type: "string" },
        limit: { type: "integer" },
      },
      required: ["sql"],
    },
  },
  {
    name: "list_schema",
    title: "List schema",
    description: "List public tables or describe one table.",
    inputSchema: {
      type: "object",
      properties: {
        table: { type: "string", description: "Optional table name" },
      },
    },
  },
  {
    name: "get_mapping",
    title: "Get domain mapping",
    description: "Return the baked-in PrintSmith mapping (customer, invoice, postage, etc.).",
    inputSchema: { type: "object", additionalProperties: false },
  },
  {
    name: "list_reports",
    title: "List reports",
    description: "Available canned reports.",
    inputSchema: { type: "object", additionalProperties: false },
  },
  {
    name: "run_report",
    title: "Run report",
    description: "Run a canned report by id.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        period: { type: "string", description: "week | month | ytd for date-span reports" },
        unlimited: { type: "boolean", description: "Return all matching rows (no 500 cap)" },
      },
      required: ["id"],
    },
  },
  {
    name: "list_alerts",
    title: "List alerts",
    description: "Saved periodic alerts and last results.",
    inputSchema: { type: "object", additionalProperties: false },
  },
  {
    name: "run_alert",
    title: "Run alert",
    description: "Run one saved alert immediately.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "server_time",
    title: "Server time",
    description: "Current server date and time used for relative queries (past 30 days, etc.).",
    inputSchema: { type: "object", additionalProperties: false },
  },
];

function ok(id, result) {
  return { jsonrpc: "2.0", id, result: { resultType: "complete", ...result } };
}

function err(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function toolResult(id, data, isError = false) {
  const text = typeof data === "string" ? data : JSON.stringify(data, null, 2);
  return ok(id, {
    content: [{ type: "text", text }],
    structuredContent: typeof data === "string" ? { text: data } : data,
    isError,
  });
}

async function callTool(name, args = {}) {
  switch (name) {
    case "ask_data": {
      if (!args.question) throw new Error("question is required");
      return ask(args.question, { skipInsight: false });
    }
    case "run_sql": {
      const sql = assertSafeSelect(args.sql || "");
      return runSelect(sql, { limit: args.limit || 500 });
    }
    case "list_schema": {
      const schema = await loadSchema();
      if (args.table) return schema.tables[args.table] || { error: "unknown table" };
      return { tables: listTablesBrief(schema) };
    }
    case "get_mapping":
      return loadMapping();
    case "list_reports":
      return listReports();
    case "run_report":
      return runReport(args.id, { period: args.period, unlimited: Boolean(args.unlimited) });
    case "list_alerts":
      return { alerts: loadAlerts(), history: alertHistory() };
    case "run_alert": {
      const alert = loadAlerts().find((a) => a.id === args.id);
      if (!alert) throw new Error("unknown alert");
      return runAlert(alert);
    }
    case "server_time":
      return { now: new Date().toISOString(), localDate: new Date().toLocaleString() };
    default:
      throw Object.assign(new Error(`Unknown tool: ${name}`), { protocol: true, code: -32602 });
  }
}

export async function handleMcpMessage(message) {
  if (!message || message.jsonrpc !== "2.0") {
    return err(message?.id ?? null, -32600, "Invalid Request");
  }
  const { id, method, params } = message;
  try {
    if (method === "initialize") {
      return ok(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
      });
    }
    if (method === "notifications/initialized" || method === "notifications/cancelled") {
      return null;
    }
    if (method === "ping") return ok(id, {});
    if (method === "tools/list") {
      return ok(id, { tools: TOOLS });
    }
    if (method === "tools/call") {
      const name = params?.name;
      try {
        const data = await callTool(name, params?.arguments || {});
        return toolResult(id, data, false);
      } catch (e) {
        if (e.protocol) return err(id, e.code || -32602, e.message);
        return toolResult(id, { error: e.message }, true);
      }
    }
    if (method === "resources/list") return ok(id, { resources: [] });
    if (method === "prompts/list") return ok(id, { prompts: [] });
    return err(id, -32601, `Method not found: ${method}`);
  } catch (e) {
    return err(id, -32603, e.message);
  }
}

export function mountMcp(app) {
  app.post("/mcp", async (req, res) => {
    const body = req.body;
    if (Array.isArray(body)) {
      const replies = [];
      for (const msg of body) {
        const reply = await handleMcpMessage(msg);
        if (reply) replies.push(reply);
      }
      return res.json(replies);
    }
    const reply = await handleMcpMessage(body);
    if (!reply) return res.status(202).end();
    res.json(reply);
  });

  app.get("/mcp", (_req, res) => {
    res.json({
      protocolVersion: PROTOCOL_VERSION,
      serverInfo: SERVER_INFO,
      transport: "streamable-http",
      endpoint: "/mcp",
      tools: TOOLS.map((t) => t.name),
    });
  });
}

export { TOOLS, SERVER_INFO };
