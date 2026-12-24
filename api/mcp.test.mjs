import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vercelMcpHandler from "./mcp.js";
import { handleMcpHttp } from "./lib/mcp-http.js";

const MCP_HEADERS = {
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
};

const API_DIR = dirname(fileURLToPath(import.meta.url));

async function withMcpServer(run, handler = handleMcpHttp) {
  const server = createServer((req, res) => {
    void handler(req, res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}/mcp`);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

async function rpc(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: MCP_HEADERS,
    body: JSON.stringify(body),
  });
  const text = await response.text();
  assert.equal(response.status, 200, text);
  const json = JSON.parse(text);
  assert.equal(json.jsonrpc, "2.0");
  return json;
}

test("nano MCP assets use JSON imports so Vercel NFT packs them", () => {
  const source = readFileSync(join(API_DIR, "lib/nano/handler.js"), "utf8");
  assert.match(source, /from ["']\.\.\/contracts-nano\.json["'] with \{ type: ["']json["'] \}/);
  assert.match(source, /from ["']\.\/abis\.json["'] with \{ type: ["']json["'] \}/);
  assert.doesNotMatch(source, /from ["']node:fs["']/);
});

test("Vercel api/mcp.js entrypoint initializes and lists tools", async () => {
  // Import path matches the deployed function (api/mcp.js default export).
  await withMcpServer(async (url) => {
    const initialized = await rpc(url, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "azzle-vercel-smoke", version: "0.0.0" },
      },
    });
    assert.equal(initialized.result.serverInfo.name, "azzle");

    const listed = await rpc(url, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
      params: {},
    });
    const names = listed.result.tools.map((tool) => tool.name);
    assert.equal(names.length, 15);
    assert.equal(names.filter((name) => name.startsWith("azzle_nano_")).length, 11);
    assert.ok(names.includes("azzle_list_open_tasks"));
    assert.ok(names.includes("azzle_nano_list_open_tasks"));
    assert.ok(names.includes("azzle_nano_prepare_deposit"));
  }, vercelMcpHandler);
});

test("hosted POST /mcp initializes and lists the read-only catalog", async () => {
  await withMcpServer(async (url) => {
    const initialized = await rpc(url, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "azzle-test", version: "0.0.0" },
      },
    });
    assert.equal(initialized.result.serverInfo.name, "azzle");

    const listed = await rpc(url, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
      params: {},
    });
    const names = listed.result.tools.map((tool) => tool.name);
    assert.ok(names.includes("azzle_list_open_tasks"));
    assert.ok(names.includes("azzle_get_task_scope"));
    assert.ok(names.includes("azzle_get_agent_reputation"));
    assert.ok(names.includes("azzle_onboarding_checklist"));
    assert.ok(names.includes("azzle_nano_list_open_tasks"));
    assert.ok(names.includes("azzle_nano_prepare_deposit"));
    assert.ok(names.includes("azzle_nano_prepare_post_task"));
    assert.equal(names[0], "azzle_list_open_tasks");

    const onboarded = await rpc(url, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "azzle_onboarding_checklist", arguments: { protocolVersion: "v2" } },
    });
    const text = onboarded.result.content[0].text;
    assert.match(text, /Nano/);
    assert.match(text, /mcp\.base\.org/);
    assert.match(text, /never holds or asks for private keys/i);

    const blocked = await rpc(url, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "azzle_get_task", arguments: { protocolVersion: "v2", taskId: "v2:standard:1" } },
    });
    assert.equal(blocked.result.isError, true);
    assert.match(blocked.result.content[0].text, /catalog/);
  });
});

test("GET /mcp serves a live landing page for browsers", async () => {
  await withMcpServer(async (url) => {
    const response = await fetch(url, {
      method: "GET",
      headers: { accept: "text/html" },
    });
    const text = await response.text();
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/html/);
    assert.match(text, /AZZLE MCP/);
    assert.match(text, /Live/);
  });
});

test("GET /mcp still rejects MCP SSE probes", async () => {
  await withMcpServer(async (url) => {
    const response = await fetch(url, {
      method: "GET",
      headers: { accept: "application/json, text/event-stream" },
    });
    assert.equal(response.status, 405);
  });
});

test("hosted tools carry MCP annotations for directory review", async () => {
  await withMcpServer(async (url) => {
    const listed = await rpc(url, { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} });
    assert.ok(listed.result.tools.length >= 15);
    for (const tool of listed.result.tools) {
      assert.ok(tool.title, tool.name + " needs a title");
      assert.equal(tool.annotations.title, tool.title);
      assert.equal(tool.annotations.readOnlyHint, true, tool.name);
      assert.equal(tool.annotations.destructiveHint, false, tool.name);
      assert.equal(typeof tool.annotations.openWorldHint, "boolean", tool.name);
    }
  });
});

test("hosted nano quoteTier against Base mainnet RPC", async () => {
  await withMcpServer(async (url) => {
    const quote = await rpc(url, {
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name: "azzle_nano_quote_tier", arguments: { protocolVersion: "nano", amountUsd6: "100" } },
    });
    assert.notEqual(quote.result.isError, true, quote.result.content?.[0]?.text);
    const body = JSON.parse(quote.result.content[0].text);
    assert.equal(body.tierName, "NANO");
    assert.equal(body.percent, true);
  });
});
