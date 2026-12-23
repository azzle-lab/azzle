import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  AzzleNanoClient,
  encodeModeParams,
  loadNanoManifest,
  namespacedNanoTaskId,
  normalizeNanoMode,
  parseNanoTaskRef,
  asWorkHash,
  NANO_TASK_STATE_NAMES,
} from "../dist/sdk/nano/index.js";
import { AZZLE_NANO_MCP_TOOLS, AZZLE_NANO_TOOLS } from "../dist/tools/azzle-nano-tools.js";
import { AZZLE_MCP_READ_TOOLS, listedAzzleTools } from "../dist/tools/azzle-tools.js";

test("nano manifest pins Base mainnet addresses", async () => {
  const manifest = loadNanoManifest();
  assert.equal(manifest.chainId, "8453");
  assert.equal(manifest.market, "nano");
  assert.equal(manifest.asset, "USDC");
  assert.match(manifest.taskRegistry, /^0x[0-9a-fA-F]{40}$/);
  assert.equal(manifest.modes.bounty.toLowerCase(), "0x9126607f88bb3f08ed2448dc935d7f3451f6373f");
  assert.equal(manifest.external.usdc.toLowerCase(), "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913");
  const packaged = JSON.parse(await readFile(new URL("../deployments/base-8453-nano.json", import.meta.url), "utf8"));
  assert.equal(packaged.taskRegistry, manifest.taskRegistry);
});

test("nano task refs and mode helpers", () => {
  assert.equal(namespacedNanoTaskId(12), "v2:nano:12");
  assert.deepEqual(parseNanoTaskRef("v2:nano:7"), {
    localId: "7",
    localIdBigInt: 7n,
    id: "v2:nano:7",
  });
  assert.throws(() => parseNanoTaskRef("v2:standard:1"));
  assert.throws(() => parseNanoTaskRef("1"));
  assert.equal(normalizeNanoMode("RedTeam"), "redTeam");
  assert.equal(normalizeNanoMode("ascending-auction"), "ascendingAuction");
  assert.equal(NANO_TASK_STATE_NAMES[8], "MODE");
});

test("mode param encoding matches run_modes_test layouts", () => {
  const bounty = encodeModeParams({ mode: "bounty", submitDeadline: 100, pickDeadline: 200 });
  assert.match(bounty, /^0x[0-9a-f]+$/i);
  assert.equal(bounty.length, 2 + 64 * 2);
  const duel = encodeModeParams({ mode: "duel", submitDeadline: 45 });
  assert.equal(duel.length, 2 + 64);
  const red = encodeModeParams({ mode: "redTeam", buildDeadline: 1, attackDeadline: 2, bugRewardBps: 5000 });
  assert.equal(red.length, 2 + 64 * 3);
  const swarm = encodeModeParams({ mode: "swarm", submitDeadline: 1, reviewDeadline: 2, maxContributors: 2 });
  assert.equal(swarm.length, 2 + 64 * 3);
  assert.match(asWorkHash("bounty-mainnet-smoke"), /^0x[0-9a-f]{64}$/);
});

test("unsigned deposit builder never requires keys", async () => {
  const client = new AzzleNanoClient({ skipSimulation: true });
  const from = "0x1111111111111111111111111111111111111111";
  const batch = await client.prepareDeposit(from, 1_000);
  assert.equal(batch.ok, true);
  assert.equal(batch.chainId, 8453);
  assert.ok(batch.transactions.length >= 1);
  assert.ok(batch.transactions.every((t) => t.data.startsWith("0x") && t.to.startsWith("0x")));
  assert.ok(batch.notes.join(" ").includes("never holds private keys"));
  const post = await client.preparePostTask({
    from,
    mode: "bounty",
    amountUsd6: 100,
    taskDeadline: Math.floor(Date.now() / 1000) + 3600,
    params: { submitDeadline: Math.floor(Date.now() / 1000) + 60, pickDeadline: Math.floor(Date.now() / 1000) + 600 },
  });
  assert.equal(post.action, "nano-postMode");
  assert.equal(post.transactions[0].step, "postMode");
});

test("MCP catalog includes nano tools alongside V2 discovery", () => {
  assert.ok(AZZLE_NANO_TOOLS.length >= 10);
  for (const name of AZZLE_NANO_MCP_TOOLS) {
    assert.ok(AZZLE_MCP_READ_TOOLS.includes(name), name);
  }
  const listed = listedAzzleTools("read").map((t) => t.name);
  assert.ok(listed.includes("azzle_list_open_tasks"));
  assert.ok(listed.includes("azzle_nano_list_open_tasks"));
  assert.ok(listed.includes("azzle_nano_prepare_deposit"));
});

test("Base mainnet nano reads (public RPC or BASE_RPC_URL)", async () => {
  const client = new AzzleNanoClient({
    rpcUrl: process.env.BASE_RPC_URL ?? "https://mainnet.base.org",
  });
  const count = await client.getTaskCount();
  assert.ok(Number.isInteger(count) && count >= 0);
  const quote = await client.quoteTier(100); // 0.0001 USDC NANO floor
  assert.equal(quote.tierName, "NANO");
  assert.equal(quote.percent, true);
  const micro = await client.quoteTier(5_000_000); // $5
  assert.equal(micro.tierName, "MICRO");
  assert.equal(micro.percent, false);
  assert.equal(micro.accessFee, "250000"); // $0.25 MICRO access fee
  const open = await client.listOpenTasks(5);
  assert.ok(Array.isArray(open));
});
