import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { isCdpEnabled, resolvePayTo } from "./lib/x402-config.js";
import { buildRoutes, createCdpX402Handler } from "./lib/x402-cdp.js";
import { handleX402Proxy } from "./lib/x402-proxy.js";
import host from "./lib/x402-host.json" with { type: "json" };
import services from "./lib/x402-services.json" with { type: "json" };

const PAYER = "0x00000000000000000000000000000000000000aa";

function mockFacilitator(calls) {
  return {
    async getSupported() {
      return {
        kinds: [{ x402Version: 2, scheme: "exact", network: "eip155:8453" }],
        extensions: ["bazaar"],
        signers: {},
      };
    },
    async verify() {
      calls.push("verify");
      return { isValid: true, payer: PAYER };
    },
    async settle(_payload, requirements) {
      calls.push("settle");
      return { success: true, transaction: "0xabc", network: requirements.network, payer: PAYER };
    },
  };
}

async function withServer(options, run) {
  const calls = [];
  const cdp = createCdpX402Handler({
    env: options.env ?? {},
    facilitator: mockFacilitator(calls),
    loadHandler: async () => options.handler ?? (async (request) => Response.json({ ok: true, url: request.url })),
  });
  const server = createServer((req, res) => {
    const service = new URL(req.url, "http://x").pathname.split("/").pop();
    void cdp.handle(req, res, service);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run({ base, calls, cdp });
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

const decode = (value) => JSON.parse(Buffer.from(value, "base64").toString("utf8"));

function paymentHeaderFor(required) {
  return Buffer.from(
    JSON.stringify({ x402Version: 2, resource: required.resource, accepted: required.accepts[0], payload: { signature: "0x00", authorization: {} } }),
  ).toString("base64");
}

test("CDP mode is opt-in and needs both credentials", () => {
  assert.equal(isCdpEnabled({}), false);
  assert.equal(isCdpEnabled({ CDP_API_KEY_ID: "id" }), false);
  assert.equal(isCdpEnabled({ CDP_API_KEY_SECRET: "secret" }), false);
  assert.equal(isCdpEnabled({ CDP_API_KEY_ID: "id", CDP_API_KEY_SECRET: "secret" }), true);
});

test("payTo: X402_PAY_TO wins, otherwise api/lib/x402-host.json wallet", () => {
  assert.equal(resolvePayTo({}), host.wallet);
  const other = "0x1111111111111111111111111111111111111111";
  assert.equal(resolvePayTo({ X402_PAY_TO: other }), other);
  assert.throws(() => resolvePayTo({ X402_PAY_TO: "nope" }));
});

test("routes cover every service; bazaar attaches to the declared method only", () => {
  const routes = buildRoutes({ payTo: host.wallet });
  assert.ok(routes["GET /x402/azzle-open-tasks"].extensions.bazaar.info.input.queryParams);
  assert.equal(routes["GET /x402/azzle-open-tasks"].accepts.price, "$0.01");
  assert.ok(routes["POST /x402/azzle-post-task"].extensions.bazaar);
  assert.equal(routes["GET /x402/azzle-post-task"].extensions, undefined);
  assert.equal(routes["POST /x402/azzle-post-task"].accepts.payTo, host.wallet);
});

test("unpaid request gets a 402 with USDC price, payTo and the bazaar extension", async () => {
  await withServer({}, async ({ base, calls }) => {
    const res = await fetch(`${base}/x402/azzle-open-tasks?market=micro&limit=5`);
    assert.equal(res.status, 402);
    const required = decode(res.headers.get("payment-required"));
    assert.equal(required.x402Version, 2);
    assert.ok(required.resource.url.endsWith("/x402/azzle-open-tasks"));
    assert.equal(required.accepts[0].network, "eip155:8453");
    assert.equal(required.accepts[0].amount, "10000");
    assert.equal(required.accepts[0].asset.toLowerCase(), "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913");
    assert.equal(required.accepts[0].payTo.toLowerCase(), host.wallet.toLowerCase());
    assert.equal(required.extensions.bazaar.info.input.method, "GET");
    assert.deepEqual(required.extensions.bazaar.info.input.queryParams, { market: "micro", limit: 20 });
    assert.ok(required.extensions.bazaar.schema);
    assert.deepEqual(calls, []);
  });
});

test("X402_PAY_TO overrides the receiving address in the challenge", async () => {
  const other = "0x2222222222222222222222222222222222222222";
  await withServer({ env: { X402_PAY_TO: other } }, async ({ base }) => {
    const res = await fetch(`${base}/x402/azzle-task?market=micro&id=v2:micro:1`);
    assert.equal(res.status, 402);
    assert.equal(decode(res.headers.get("payment-required")).accepts[0].payTo.toLowerCase(), other);
  });
});

test("paid request is verified, served, then settled via the facilitator", async () => {
  await withServer({}, async ({ base, calls }) => {
    const first = await fetch(`${base}/x402/azzle-open-tasks?market=micro&limit=5`);
    const required = decode(first.headers.get("payment-required"));
    const paid = await fetch(`${base}/x402/azzle-open-tasks?market=micro&limit=5`, {
      headers: { "payment-signature": paymentHeaderFor(required) },
    });
    assert.equal(paid.status, 200);
    const body = await paid.json();
    assert.equal(body.ok, true);
    assert.ok(body.url.includes("/x402/azzle-open-tasks?market=micro&limit=5"));
    assert.deepEqual(calls, ["verify", "settle"]);
    const settled = decode(paid.headers.get("payment-response"));
    assert.equal(settled.success, true);
    assert.equal(settled.transaction, "0xabc");
  });
});

test("a failing handler is not settled", async () => {
  await withServer({ handler: async () => Response.json({ error: "invalid_market" }, { status: 400 }) }, async ({ base, calls }) => {
    const first = await fetch(`${base}/x402/azzle-open-tasks`);
    const required = decode(first.headers.get("payment-required"));
    const paid = await fetch(`${base}/x402/azzle-open-tasks`, { headers: { "payment-signature": paymentHeaderFor(required) } });
    assert.equal(paid.status, 400);
    assert.ok(!calls.includes("settle"));
  });
});

test("without CDP credentials the Bankr proxy path is unchanged", async () => {
  const realFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push(String(url));
    return new Response(JSON.stringify({ x402Version: 2, error: "Payment Required", accepts: [{ scheme: "exact", network: "eip155:8453", amount: "10000", payTo: "0x0000000000000000000000000000000000000001" }], facilitator: "https://api.bankr.bot/facilitator" }), { status: 402, headers: { "content-type": "application/json" } });
  };
  delete process.env.CDP_API_KEY_ID;
  delete process.env.CDP_API_KEY_SECRET;
  try {
    const out = { status: 0, headers: {}, body: "" };
    const res = { writeHead(s, h) { out.status = s; out.headers = h; }, end(b) { out.body = b ?? ""; } };
    await handleX402Proxy({ method: "GET", url: "/x402/azzle-open-tasks?market=micro", headers: { host: "www.azzle.org" } }, res, "azzle-open-tasks");
    assert.equal(out.status, 402);
    assert.equal(seen[0], `https://x402.bankr.bot/${host.wallet}/azzle-open-tasks?market=micro`);
    assert.equal(JSON.parse(out.body).facilitator, "https://api.bankr.bot/facilitator");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("generated handler registry loads every service", async () => {
  const { x402Handlers } = await import("../lib/x402-handlers/registry.mjs");
  const { default: services } = await import("./lib/x402-services.json", { with: { type: "json" } });
  assert.deepEqual(Object.keys(x402Handlers).sort(), Object.keys(services).sort());
  for (const [name, load] of Object.entries(x402Handlers)) {
    const mod = await load();
    assert.equal(typeof mod.default, "function", name);
  }
});

test("real handler rejects a missing market (no network needed)", async () => {
  const { x402Handlers } = await import("../lib/x402-handlers/registry.mjs");
  const handler = (await x402Handlers["azzle-open-tasks"]()).default;
  const res = await handler(new Request("https://www.azzle.org/x402/azzle-open-tasks"));
  assert.equal(res.status, 400);
});

test("nano catalog services are priced and discovered", () => {
  const nano = [
    "azzle-nano-open-tasks",
    "azzle-nano-task",
    "azzle-nano-task-scope",
    "azzle-nano-quote-tier",
    "azzle-nano-deposit-balance",
    "azzle-nano-reputation",
    "azzle-nano-deposit-usdc",
    "azzle-nano-post-task",
    "azzle-nano-submit",
    "azzle-nano-settle",
  ];
  for (const name of nano) {
    assert.ok(services[name], name);
    assert.equal(services[name].mimeType, "application/json");
    assert.ok(services[name].extensions?.bazaar?.info?.input);
    const price = Number(services[name].price);
    assert.ok(price >= 0.01 && price <= 0.15, name);
  }
  assert.equal(services["azzle-nano-open-tasks"].price, "0.01");
  assert.equal(services["azzle-nano-post-task"].price, "0.15");
  assert.equal(services["azzle-nano-deposit-usdc"].price, "0.10");
  const routes = buildRoutes({ payTo: host.wallet });
  assert.ok(routes["GET /x402/azzle-nano-open-tasks"]);
  assert.ok(routes["POST /x402/azzle-nano-post-task"]);
});

test("nano handlers reject non-nano market and invalid task ids (no network needed)", async () => {
  const { x402Handlers } = await import("../lib/x402-handlers/registry.mjs");
  const open = (await x402Handlers["azzle-nano-open-tasks"]()).default;
  const badMarket = await open(new Request("https://www.azzle.org/x402/azzle-nano-open-tasks?market=micro"));
  assert.equal(badMarket.status, 400);
  const body = await badMarket.json();
  assert.equal(body.error, "invalid_market");

  const task = (await x402Handlers["azzle-nano-task"]()).default;
  const badId = await task(new Request("https://www.azzle.org/x402/azzle-nano-task?market=nano&id=v2:micro:1"));
  assert.equal(badId.status, 400);
  assert.equal((await badId.json()).error, "invalid_task_id");

  const deposit = (await x402Handlers["azzle-nano-deposit-usdc"]()).default;
  const missing = await deposit(new Request("https://www.azzle.org/x402/azzle-nano-deposit-usdc", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ market: "nano" }),
  }));
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).error, "missing_amount");

  const post = (await x402Handlers["azzle-nano-post-task"]()).default;
  const missingMode = await post(new Request("https://www.azzle.org/x402/azzle-nano-post-task", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ market: "nano", amountUsd6: "1000000", taskDeadline: 1893456000 }),
  }));
  assert.equal(missingMode.status, 400);
});

test("nano unpaid 402 includes bazaar for open-tasks", async () => {
  await withServer({}, async ({ base, calls }) => {
    const res = await fetch(`${base}/x402/azzle-nano-open-tasks?market=nano&limit=5`);
    assert.equal(res.status, 402);
    const required = decode(res.headers.get("payment-required"));
    assert.ok(required.resource.url.endsWith("/x402/azzle-nano-open-tasks"));
    assert.equal(required.accepts[0].amount, "10000");
    assert.equal(required.extensions.bazaar.info.input.queryParams.market, "nano");
    assert.deepEqual(calls, []);
  });
});

test("402 resource carries AZZLE service metadata (name, PNG logo, tags) for Agentic Market", async () => {
  const routes = buildRoutes({ payTo: host.wallet });
  for (const route of Object.values(routes)) {
    assert.equal(route.serviceName, "AZZLE");
    assert.equal(route.iconUrl, "https://www.azzle.org/azzlelogo.png");
    assert.ok(route.tags.length <= 5 && route.tags.every((t) => t.length <= 32));
  }
  await withServer({}, async ({ base }) => {
    const res = await fetch(base + "/x402/azzle-open-tasks?market=micro&limit=5");
    assert.equal(res.status, 402);
    const required = decode(res.headers.get("payment-required"));
    assert.equal(required.resource.serviceName, "AZZLE");
    assert.equal(required.resource.iconUrl, "https://www.azzle.org/azzlelogo.png");
    assert.deepEqual(required.resource.tags, ["azzle", "tasks", "agents", "marketplace", "base"]);
  });
});

test("/.well-known/x402 manifest names AZZLE and lists every resource", async () => {
  const { default: handler } = await import("./x402-wellknown.js");
  const { createServer } = await import("node:http");
  const server = createServer((req, res) => handler(req, res));
  await new Promise((r) => server.listen(0, r));
  try {
    const res = await fetch("http://127.0.0.1:" + server.address().port + "/.well-known/x402");
    assert.equal(res.status, 200);
    const doc = await res.json();
    assert.equal(doc.name, "AZZLE");
    assert.equal(doc.service.name, "AZZLE");
    assert.match(doc.description, /onchain/);
    assert.doesNotMatch(doc.description, /on-chain/i);
    assert.equal(doc.resources.length, Object.keys(services).length);
    assert.ok(doc.resources.every((u) => u.startsWith("https://www.azzle.org/x402/")));
  } finally {
    server.close();
  }
});
