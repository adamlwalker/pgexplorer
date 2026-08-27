import { test } from "node:test";
import assert from "node:assert/strict";
import { handleMcpMessage, TOOLS } from "../server/mcp.js";

test("tools/list returns spec-shaped tools", async () => {
  const res = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal(res.result.resultType, "complete");
  assert.ok(res.result.tools.length >= 8);
  for (const tool of res.result.tools) {
    assert.ok(tool.name);
    assert.equal(typeof tool.inputSchema, "object");
  }
  assert.ok(TOOLS.some((t) => t.name === "ask_data"));
});

test("initialize advertises 2026-07-28", async () => {
  const res = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
  assert.equal(res.result.protocolVersion, "2026-07-28");
  assert.ok(res.result.capabilities.tools);
});

test("unknown method is -32601", async () => {
  const res = await handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "nope" });
  assert.equal(res.error.code, -32601);
});

test("unknown tool is protocol error", async () => {
  const res = await handleMcpMessage({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "not_a_tool", arguments: {} },
  });
  assert.equal(res.error.code, -32602);
});

test("server_time tool", async () => {
  const res = await handleMcpMessage({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "server_time", arguments: {} },
  });
  assert.equal(res.result.isError, false);
  assert.ok(res.result.structuredContent.now);
});
