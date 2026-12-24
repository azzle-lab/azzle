/**
 * Read-only Nano task listing for the shared /market board.
 * Loads the Nano manifest and ABIs at runtime. Does not hold keys.
 */
import { createPublicClient, fallback, formatUnits, http } from "viem";
import { base } from "viem/chains";

const STATE_NAMES = [
  "NONE",
  "POSTED",
  "CLAIMED",
  "ACTIVE",
  "DISPUTED",
  "COMPLETED",
  "CANCELLED",
  "RESOLVED",
  "MODE",
];
const ZERO = "0x0000000000000000000000000000000000000000";
const OPEN_STATES = new Set(["MODE", "POSTED"]);
const LIVE_ESCROW_STATES = new Set(["MODE", "POSTED", "CLAIMED", "ACTIVE", "DISPUTED"]);

let ctxPromise = null;

async function loadJson(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to load " + url);
  return res.json();
}

function normalizeTask(raw) {
  if (Array.isArray(raw)) {
    return {
      poster: raw[0],
      worker: raw[1],
      totalAmount: raw[2],
      funded: raw[3],
      released: raw[4],
      deadline: raw[5],
      fundingDeadline: raw[6],
      deliveredAt: raw[7],
      state: raw[8],
      quoteId: raw[9],
    };
  }
  return raw;
}

function formatUsdc(raw) {
  const n = Number(formatUnits(BigInt(raw ?? 0n), 6));
  if (!Number.isFinite(n)) return "0";
  if (n === 0) return "0";
  if (n < 0.0001) return n.toFixed(6);
  if (n < 1) return n.toFixed(4);
  return n.toLocaleString(undefined, { maximumFractionDigits: 6 });
}

async function ctx() {
  if (!ctxPromise) {
    ctxPromise = (async () => {
      const [addresses, abis] = await Promise.all([
        loadJson("/nano/addresses.json"),
        loadJson("/nano/abis.json"),
      ]);
      const rpc = createPublicClient({
        chain: base,
        transport: fallback(
          (addresses.rpcUrls || ["https://mainnet.base.org"]).map((url) => http(url, { timeout: 20_000 }))
        ),
      });
      const modeKeyByAddr = Object.fromEntries(
        Object.entries(addresses.modes || {}).map(([key, contractName]) => [
          String(addresses.contracts[contractName] || "").toLowerCase(),
          key,
        ])
      );
      return { addresses, abis, rpc, modeKeyByAddr };
    })().catch((err) => {
      ctxPromise = null;
      throw err;
    });
  }
  return ctxPromise;
}

async function loadTask(taskId) {
  const { addresses, abis, rpc, modeKeyByAddr } = await ctx();
  const id = BigInt(taskId);
  const [rawTask, mode, scope] = await Promise.all([
    rpc.readContract({
      address: addresses.contracts.TaskRegistryV2,
      abi: abis.TaskRegistryV2,
      functionName: "tasks",
      args: [id],
    }),
    rpc.readContract({
      address: addresses.contracts.TaskRegistryV2,
      abi: abis.TaskRegistryV2,
      functionName: "taskMode",
      args: [id],
    }),
    rpc
      .readContract({
        address: addresses.contracts.TaskScopeRegistryV2,
        abi: abis.TaskScopeRegistryV2,
        functionName: "scopeOf",
        args: [id],
      })
      .catch(() => ""),
  ]);
  const task = normalizeTask(rawTask);
  const state = STATE_NAMES[Number(task.state)] || String(task.state);
  const worker = String(task.worker || "");
  return {
    id: "v2:nano:" + id.toString(),
    localTaskId: id.toString(),
    market: "nano",
    protocolVersion: "v2",
    poster: task.poster,
    worker: worker && worker.toLowerCase() !== ZERO ? worker : "",
    totalAmountUsdc: String(task.totalAmount ?? 0n),
    fundedUsdc: String(task.funded ?? 0n),
    releasedUsdc: String(task.released ?? 0n),
    deadline: Number(task.deadline || 0),
    createdAt: null,
    state,
    description: String(scope || ""),
    discoveryPrivate: !String(scope || "").trim(),
    claimable: OPEN_STATES.has(state),
    funded: BigInt(task.funded ?? 0n) > 0n,
    modeKey: modeKeyByAddr[String(mode).toLowerCase()] || null,
    registryAddress: addresses.contracts.TaskRegistryV2,
    escrowAddress: addresses.contracts.EscrowVaultV2,
    nanoHref: "/nano/task?id=" + id.toString(),
  };
}

async function listNanoTasks({ limit = 50, openOnly = false, state = null } = {}) {
  const { addresses, abis, rpc } = await ctx();
  const count = await rpc.readContract({
    address: addresses.contracts.TaskRegistryV2,
    abi: abis.TaskRegistryV2,
    functionName: "taskCount",
  });
  const n = Number(count);
  const scanAll = Boolean(state) || !openOnly;
  const start = scanAll ? 1 : Math.max(1, n - limit + 1);
  const wanted = state ? String(state).toUpperCase() : null;
  const rows = [];
  for (let i = n; i >= start; i--) {
    try {
      const task = await loadTask(i);
      if (task.state === "NONE") continue;
      if (openOnly && !OPEN_STATES.has(task.state)) continue;
      if (wanted && task.state !== wanted) continue;
      rows.push(task);
    } catch {
      /* skip broken rows */
    }
  }
  return { count: n, tasks: rows };
}

async function summarizeNanoTasks() {
  const { addresses, abis, rpc } = await ctx();
  const count = Number(
    await rpc.readContract({
      address: addresses.contracts.TaskRegistryV2,
      abi: abis.TaskRegistryV2,
      functionName: "taskCount",
    })
  );
  const { tasks } = await listNanoTasks({ limit: Math.max(count, 1), openOnly: false });
  const summary = {
    taskCount: count,
    open: 0,
    claimed: 0,
    active: 0,
    disputed: 0,
    completed: 0,
    resolved: 0,
    lockedUsdc: "0",
  };
  let lockedUsdc = 0n;
  for (const task of tasks) {
    if (OPEN_STATES.has(task.state)) summary.open += 1;
    else if (task.state === "CLAIMED") summary.claimed += 1;
    else if (task.state === "ACTIVE") summary.active += 1;
    else if (task.state === "DISPUTED") summary.disputed += 1;
    else if (task.state === "COMPLETED") summary.completed += 1;
    else if (task.state === "RESOLVED") summary.resolved += 1;
    const funded = BigInt(task.fundedUsdc || 0);
    const released = BigInt(task.releasedUsdc || 0);
    if (LIVE_ESCROW_STATES.has(task.state) && funded > released) lockedUsdc += funded - released;
  }
  summary.lockedUsdc = lockedUsdc.toString();
  return summary;
}

window.azzleNanoMarket = {
  listNanoTasks,
  loadTask,
  summarizeNanoTasks,
  formatUsdc,
};
