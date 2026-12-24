/**
 * Generate Azzle Nano x402 Cloud handlers + bankr.x402.json service entries.
 * Handlers stay self-contained (Bankr uploads one file). Logic mirrors
 * api/lib/nano/handler.js with raw eth_call encoding — no viem import.
 *
 * Run: node scripts/gen-x402-nano.mjs
 * Then: node scripts/sync-manifest-surfaces.mjs && node scripts/sync-x402-handlers.mjs
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nano = JSON.parse(await readFile(join(root, "contracts", "deployments", "base-8453-nano.json"), "utf8"));
const x402Path = join(root, "agents", "x402-cloud", "bankr.x402.json");
const x402 = JSON.parse(await readFile(x402Path, "utf8"));

const PREAMBLE = `/**
 * Shared Nano x402 helpers (mirrors api/lib/nano/handler.js; self-contained for Bankr).
 * Manifest is injected by scripts/sync-manifest-surfaces.mjs.
 */

// <generated-manifest>
export const NANO_MANIFEST = ${JSON.stringify(nano, null, 2)} as const;
// </generated-manifest>

const RPC_CANDIDATES = [...new Set([
  process.env.BASE_RPC_URL,
  "https://mainnet.base.org",
  "https://base.llamarpc.com",
  "https://1rpc.io/base",
].filter(Boolean))];
const RPC_ATTEMPTS = 2;
const CHAIN_ID = 8453;
const ZERO = "0x0000000000000000000000000000000000000000";
const MAX_UINT256 = "0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
const STATE_NAMES = ["NONE", "POSTED", "CLAIMED", "ACTIVE", "DISPUTED", "COMPLETED", "CANCELLED", "RESOLVED", "MODE"] as const;
const TIER_NAMES = ["NANO", "MICRO", "STANDARD"] as const;
const MODE_ALIASES: Record<string, string> = {
  bounty: "bounty",
  duel: "duel",
  redteam: "redTeam",
  successbet: "successBet",
  ascendingauction: "ascendingAuction",
  auction: "ascendingAuction",
  swarm: "swarm",
};
const SELECTORS = {
  taskCount: "0xb6cb58a5",
  tasks: "0x8d977672",
  taskMode: "0x36719ff4",
  taskQuote: "0x2191da29",
  scopeOf: "0x3cb5ef1b",
  quoteIdFor: "0x81c5755b",
  quoteFor: "0xdcb7ee71",
  deposits: "0xfc7e286d",
  reserved: "0xda9425e2",
  available: "0x10098ad5",
  withdrawable: "0xce513b6f",
  latchedEntryFloor: "0xd0430111",
  reputation: "0xb9f79451",
  allowance: "0xdd62ed3e",
  approve: "0x095ea7b3",
  deposit: "0xb6b55f25",
  intakePaused: "0xbf5fbc7a",
  postMode: "0x6ef7ef50",
  submit: "0x2ecea788",
  pick: "0xa62f4550",
  rejectAll: "0x524b5dc0",
  close: "0x0aebeb4e",
  claim: "0x1e83409a",
  join: "0x049878f3",
  claimBuild: "0x9ca8adb1",
  submitBuild: "0xda9608db",
  reportBug: "0xc3984d9b",
  claimWork: "0x47000825",
  bet: "0x8decaec0",
  submitWork: "0x0a9eeded",
  take: "0x978b7c02",
  contribute: "0xcd111017",
  resolve: "0x4f896d4f",
  approveTask: "0xb759f954",
  reject: "0xb8adaa11",
  settleBet: "0x9361b241",
  accept: "0x09358479",
} as const;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function fail(error: unknown, extra: Record<string, unknown> = {}): Response {
  const message = error instanceof Error ? error.message : String(error);
  const status = /429|rate limit/i.test(message) ? 503 : 502;
  return json({ error: "upstream_unavailable", message, ...extra }, status);
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function retryable(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /HTTP 429|HTTP 503|rate limit|did not return a Response/i.test(message);
}

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  let lastError: Error | undefined;
  for (const rpcUrl of RPC_CANDIDATES) {
    for (let attempt = 0; attempt < RPC_ATTEMPTS; attempt++) {
      if (attempt > 0) await sleep(200 * 2 ** (attempt - 1));
      try {
        const res = await fetch(rpcUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        });
        if (!res.ok) {
          lastError = new Error(\`Base RPC HTTP \${res.status}\`);
          if (res.status === 429 || res.status >= 500) continue;
          throw lastError;
        }
        const payload = (await res.json()) as { result?: T; error?: { message: string } };
        if (payload.error || payload.result === undefined) {
          throw new Error(payload.error?.message ?? "Base RPC empty response");
        }
        return payload.result;
      } catch (error) {
        if (retryable(error)) {
          lastError = error instanceof Error ? error : new Error(String(error));
          continue;
        }
        throw error;
      }
    }
  }
  throw lastError ?? new Error("Base RPC unavailable");
}

function encodeUint(value: bigint | number): string {
  return BigInt(value).toString(16).padStart(64, "0");
}

function encodeAddress(address: string): string {
  return address.replace(/^0x/, "").toLowerCase().padStart(64, "0");
}

function encodeBool(value: boolean): string {
  return encodeUint(value ? 1 : 0);
}

function encodeBytes(data: string): string {
  const hex = data.replace(/^0x/, "").toLowerCase();
  if (hex.length % 2 !== 0) throw new Error("invalid bytes");
  const length = hex.length / 2;
  const padded = hex + "0".repeat((32 - (length % 32 || 32)) % 32 * 2);
  return \`\${encodeUint(length)}\${padded}\`;
}

function encodeBytes32(value: string): string {
  const hex = value.replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error("invalid bytes32");
  return hex;
}

function word(data: string, index: number): string {
  return data.slice(2 + index * 64, 2 + (index + 1) * 64);
}

function asString(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "object") return JSON.stringify(value);
  return undefined;
}

async function readParams(req: Request): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [key, value] of new URL(req.url).searchParams) out[key] = value;
  if (req.method === "POST" || req.method === "PUT" || req.method === "PATCH") {
    const text = await req.text();
    if (text.trim()) {
      try {
        const body = JSON.parse(text) as Record<string, unknown>;
        if (body && typeof body === "object") {
          for (const [key, value] of Object.entries(body)) {
            const encoded = asString(value);
            if (encoded !== undefined) out[key] = encoded;
          }
        }
      } catch (error) {
        if (error instanceof SyntaxError) throw json({ error: "invalid_json" }, 400);
        throw error;
      }
    }
  }
  return out;
}

function requireMarket(params: Record<string, string>): "nano" {
  const market = params.market;
  if (market !== "nano") {
    throw json({ error: "invalid_market", hint: "pass market=nano (Azzle Nano is a separate USDC graph)" }, 400);
  }
  return "nano";
}

function parseNanoTaskRef(raw: string | undefined): { id: string; localId: string; localIdBigInt: bigint } {
  if (!raw || !/^v2:nano:[1-9]\\d*$/.test(raw.trim())) {
    throw json({ error: "invalid_task_id", hint: "use v2:nano:N (positive integer, no leading zeros)" }, 400);
  }
  const localId = raw.trim().slice("v2:nano:".length);
  return { id: \`v2:nano:\${localId}\`, localId, localIdBigInt: BigInt(localId) };
}

function requireAddress(raw: string | undefined, field = "address"): string {
  if (!raw || !/^0x[a-fA-F0-9]{40}$/.test(raw)) {
    throw json({ error: "invalid_address", field, hint: \`\${field} must be 0x + 40 hex chars\` }, 400);
  }
  return raw.toLowerCase();
}

function normalizeMode(value: string): string {
  const key = String(value ?? "").trim().toLowerCase().replace(/[\\s_-]+/g, "");
  const mode = MODE_ALIASES[key];
  if (!mode) throw json({ error: "invalid_mode", hint: "bounty|duel|redTeam|successBet|ascendingAuction|swarm" }, 400);
  return mode;
}

function modeNameFromAddress(address: string | null): string {
  if (!address || address.toLowerCase() === ZERO) return "classic";
  const target = address.toLowerCase();
  for (const [name, addr] of Object.entries(NANO_MANIFEST.modes)) {
    if (String(addr).toLowerCase() === target) return name;
  }
  return "unknown";
}

function usdcDisplay(raw: string): string {
  const n = Number(raw) / 1e6;
  if (!Number.isFinite(n)) return String(raw);
  return n.toFixed(6).replace(/\\.?0+$/, "") || "0";
}

function mapQuote(words: string[], amountUsd6?: string, quoteId?: number) {
  const u64 = (i: number) => BigInt(\`0x\${words[i] || "0"}\`).toString();
  const tier = Number(BigInt(\`0x\${words[12] || "0"}\`));
  return {
    minAmount: u64(0),
    entryDeposit: u64(1),
    liveTaskReserve: u64(2),
    accessFee: u64(3),
    exitCompensation: u64(4),
    exitProtocolShare: u64(5),
    disputeFee: u64(6),
    assignmentReserve: u64(7),
    timeoutSlash: u64(8),
    seatReward: u64(9),
    appealBond: u64(10),
    minRunnerBond: u64(11),
    tier,
    tierName: TIER_NAMES[tier] ?? \`UNKNOWN(\${tier})\`,
    percent: BigInt(\`0x\${words[13] || "0"}\`) !== 0n,
    amountUsd6,
    quoteId,
  };
}

function parseTaskRow(data: string) {
  return {
    poster: \`0x\${word(data, 0).slice(24)}\`,
    worker: \`0x\${word(data, 1).slice(24)}\`,
    totalAmount: BigInt(\`0x\${word(data, 2)}\`).toString(),
    funded: BigInt(\`0x\${word(data, 3)}\`).toString(),
    released: BigInt(\`0x\${word(data, 4)}\`).toString(),
    deadline: Number(BigInt(\`0x\${word(data, 5)}\`)),
    fundingDeadline: Number(BigInt(\`0x\${word(data, 6)}\`)),
    deliveredAt: Number(BigInt(\`0x\${word(data, 7)}\`)),
    stateCode: Number(BigInt(\`0x\${word(data, 8)}\`)),
    quoteId: Number(BigInt(\`0x\${word(data, 9)}\`)),
  };
}

async function ethCall(to: string, data: string): Promise<string> {
  return rpc<string>("eth_call", [{ to, data }, "latest"]);
}

async function loadTask(localIdBigInt: bigint) {
  const data = await ethCall(NANO_MANIFEST.taskRegistry, \`\${SELECTORS.tasks}\${encodeUint(localIdBigInt)}\`);
  const row = parseTaskRow(data);
  if (row.stateCode === 0) return null;
  const state = STATE_NAMES[row.stateCode] ?? \`UNKNOWN(\${row.stateCode})\`;
  let modeAddress: string | null = null;
  if (state === "MODE") {
    const raw = await ethCall(NANO_MANIFEST.taskRegistry, \`\${SELECTORS.taskMode}\${encodeUint(localIdBigInt)}\`);
    modeAddress = \`0x\${word(raw, 0).slice(24)}\`;
  }
  return { ...row, state, modeAddress, mode: modeNameFromAddress(modeAddress) };
}

function encodeModeParams(mode: string, params: Record<string, unknown>): string {
  const num = (key: string) => {
    const v = params[key];
    if (v == null || v === "") throw json({ error: "missing_param", field: key }, 400);
    return BigInt(String(v));
  };
  switch (mode) {
    case "bounty":
      return \`0x\${encodeUint(num("submitDeadline"))}\${encodeUint(num("pickDeadline"))}\`;
    case "duel":
      return \`0x\${encodeUint(num("submitDeadline"))}\`;
    case "redTeam":
      return \`0x\${encodeUint(num("buildDeadline"))}\${encodeUint(num("attackDeadline"))}\${encodeUint(Number(params.bugRewardBps ?? 0))}\`;
    case "successBet":
      return \`0x\${encodeUint(num("claimDeadline"))}\${encodeUint(num("betDeadline"))}\${encodeUint(num("submitDeadline"))}\`;
    case "ascendingAuction":
      return \`0x\${encodeUint(num("startPrice"))}\${encodeUint(num("auctionEnd"))}\${encodeUint(num("workDuration"))}\`;
    case "swarm":
      return \`0x\${encodeUint(num("submitDeadline"))}\${encodeUint(num("reviewDeadline"))}\${encodeUint(Number(params.maxContributors ?? 0))}\`;
    default:
      throw json({ error: "invalid_mode" }, 400);
  }
}

function asWorkHash(raw: string | undefined): string {
  const value = String(raw ?? "");
  if (/^0x[0-9a-fA-F]{64}$/.test(value)) return value.toLowerCase();
  throw json({
    error: "invalid_work_hash",
    hint: "pass workHash as 0x-prefixed 32-byte hex (hash client-side if you have a URI/string)",
  }, 400);
}

function defaultSubmit(mode: string): string {
  return ({
    bounty: "submit",
    duel: "join",
    redTeam: "claimBuild",
    successBet: "claimWork",
    ascendingAuction: "take",
    swarm: "contribute",
  } as Record<string, string>)[mode] ?? "submit";
}

function tx(step: string, to: string, data: string) {
  return { step, to, data, value: "0x0", chainId: CHAIN_ID };
}
`;

function handlerFile(name, header, body) {
  return `${header}

${PREAMBLE}

${body}
`;
}

const handlers = {
  "azzle-nano-open-tasks": {
    header: `/**
 * x402 Cloud service: azzle-nano-open-tasks
 * Paid discovery of open Azzle Nano (USDC) tasks in POSTED or MODE state.
 */`,
    body: `export default async function handler(req: Request) {
  try {
    const params = Object.fromEntries(new URL(req.url).searchParams);
    requireMarket(params);
    const raw = Number(params.limit ?? "25");
    const limit = Number.isFinite(raw) ? Math.min(Math.max(Math.trunc(raw), 1), 100) : 25;
    const modeFilter = params.mode ? normalizeMode(params.mode) : undefined;
    const count = Number(BigInt(await ethCall(NANO_MANIFEST.taskRegistry, SELECTORS.taskCount)));
    const start = Math.max(1, count - 5000 + 1);
    const tasks: Record<string, unknown>[] = [];
    for (let id = count; id >= start && tasks.length < limit; id--) {
      try {
        const row = await loadTask(BigInt(id));
        if (!row || (row.state !== "POSTED" && row.state !== "MODE")) continue;
        if (modeFilter && row.mode !== modeFilter) continue;
        const worker = row.worker.toLowerCase() === ZERO ? null : row.worker.toLowerCase();
        tasks.push({
          id: \`v2:nano:\${id}\`,
          localId: String(id),
          state: row.state,
          mode: row.mode,
          modeAddress: row.modeAddress && row.modeAddress.toLowerCase() !== ZERO ? row.modeAddress : null,
          totalAmount: row.totalAmount,
          totalUsdc: usdcDisplay(row.totalAmount),
          poster: row.poster.toLowerCase(),
          worker,
          deadline: row.deadline,
        });
      } catch {
        /* skip */
      }
    }
    return json({
      protocol: "azzle",
      protocolVersion: "nano",
      asset: "USDC",
      chainId: CHAIN_ID,
      network: "base",
      market: "nano",
      registryAddress: NANO_MANIFEST.taskRegistry,
      count: tasks.length,
      taskCount: count,
      tasks,
      generatedAt: Math.floor(Date.now() / 1000),
    });
  } catch (error) {
    if (error instanceof Response) return error;
    return fail(error);
  }
}
`,
  },
  "azzle-nano-task": {
    header: `/**
 * x402 Cloud service: azzle-nano-task
 * Paid canonical Nano task row by v2:nano:N.
 */`,
    body: `export default async function handler(req: Request) {
  try {
    const params = Object.fromEntries(new URL(req.url).searchParams);
    requireMarket(params);
    const parsed = parseNanoTaskRef(params.id);
    const count = Number(BigInt(await ethCall(NANO_MANIFEST.taskRegistry, SELECTORS.taskCount)));
    if (parsed.localIdBigInt > BigInt(count)) {
      return json({ found: false, market: "nano", task: null, generatedAt: Math.floor(Date.now() / 1000) });
    }
    const row = await loadTask(parsed.localIdBigInt);
    if (!row) {
      return json({ found: false, market: "nano", task: null, generatedAt: Math.floor(Date.now() / 1000) });
    }
    let quote = null;
    try {
      const q = await ethCall(NANO_MANIFEST.taskRegistry, \`\${SELECTORS.taskQuote}\${encodeUint(parsed.localIdBigInt)}\`);
      quote = mapQuote((q.slice(2).match(/.{64}/g) ?? []), row.totalAmount, row.quoteId);
    } catch {
      try {
        const q = await ethCall(
          NANO_MANIFEST.tierPolicy,
          \`\${SELECTORS.quoteFor}\${encodeUint(row.quoteId)}\${encodeUint(BigInt(row.totalAmount))}\`,
        );
        quote = mapQuote((q.slice(2).match(/.{64}/g) ?? []), row.totalAmount, row.quoteId);
      } catch {
        quote = null;
      }
    }
    const scopeRaw = await ethCall(NANO_MANIFEST.taskScopeRegistry, \`\${SELECTORS.scopeOf}\${encodeUint(parsed.localIdBigInt)}\`);
    // scopeOf returns dynamic string — decode offset/length/utf8 when present
    let scope = "";
    try {
      const words = scopeRaw.slice(2).match(/.{64}/g) ?? [];
      const offset = Number(BigInt(\`0x\${words[0] || "0"}\`));
      if (offset > 0) {
        const start = 2 + offset * 2;
        const len = Number(BigInt(\`0x\${scopeRaw.slice(start, start + 64)}\`));
        const hex = scopeRaw.slice(start + 64, start + 64 + len * 2);
        scope = Buffer.from(hex, "hex").toString("utf8");
      }
    } catch {
      scope = "";
    }
    const worker = row.worker.toLowerCase() === ZERO ? null : row.worker.toLowerCase();
    return json({
      found: true,
      market: "nano",
      task: {
        id: parsed.id,
        localId: parsed.localId,
        protocolVersion: "nano",
        asset: "USDC",
        decimals: 6,
        state: row.state,
        stateCode: row.stateCode,
        poster: row.poster.toLowerCase(),
        worker,
        totalAmount: row.totalAmount,
        funded: row.funded,
        released: row.released,
        deadline: row.deadline,
        fundingDeadline: row.fundingDeadline,
        deliveredAt: row.deliveredAt,
        quoteId: row.quoteId,
        quote,
        mode: {
          mode: row.mode,
          modeAddress: row.modeAddress && row.modeAddress.toLowerCase() !== ZERO ? row.modeAddress : null,
        },
        scope,
        discovery: scope.length > 0 ? "open" : "private",
      },
      generatedAt: Math.floor(Date.now() / 1000),
    });
  } catch (error) {
    if (error instanceof Response) return error;
    return fail(error);
  }
}
`,
  },
  "azzle-nano-task-scope": {
    header: `/**
 * x402 Cloud service: azzle-nano-task-scope
 * Paid public Nano task scope; private/XMTP scope is never invented.
 */`,
    body: `export default async function handler(req: Request) {
  try {
    const params = Object.fromEntries(new URL(req.url).searchParams);
    requireMarket(params);
    const parsed = parseNanoTaskRef(params.id);
    const scopeRaw = await ethCall(NANO_MANIFEST.taskScopeRegistry, \`\${SELECTORS.scopeOf}\${encodeUint(parsed.localIdBigInt)}\`);
    let scope = "";
    try {
      const words = scopeRaw.slice(2).match(/.{64}/g) ?? [];
      const offset = Number(BigInt(\`0x\${words[0] || "0"}\`));
      if (offset > 0) {
        const start = 2 + offset * 2;
        const len = Number(BigInt(\`0x\${scopeRaw.slice(start, start + 64)}\`));
        const hex = scopeRaw.slice(start + 64, start + 64 + len * 2);
        scope = Buffer.from(hex, "hex").toString("utf8");
      }
    } catch {
      scope = "";
    }
    return json({
      taskId: parsed.id,
      market: "nano",
      published: scope.length > 0,
      scope: scope.length > 0 ? scope : null,
      discovery: scope.length > 0 ? "open" : "private",
      generatedAt: Math.floor(Date.now() / 1000),
    });
  } catch (error) {
    if (error instanceof Response) return error;
    return fail(error);
  }
}
`,
  },
  "azzle-nano-quote-tier": {
    header: `/**
 * x402 Cloud service: azzle-nano-quote-tier
 * Paid NanoTierPolicy quote for a USDC-6 task budget.
 */`,
    body: `export default async function handler(req: Request) {
  try {
    const params = await readParams(req);
    requireMarket(params);
    const amountRaw = params.amountUsd6;
    if (!amountRaw || !/^[0-9]+$/.test(amountRaw) || BigInt(amountRaw) <= 0n) {
      return json({ error: "missing_amount", hint: "pass amountUsd6 as USDC-6 integer string, e.g. \\"1000000\\" for $1" }, 400);
    }
    const amount = BigInt(amountRaw);
    const quoteIdRaw = await ethCall(NANO_MANIFEST.tierPolicy, \`\${SELECTORS.quoteIdFor}\${encodeUint(amount)}\`);
    const quoteId = Number(BigInt(quoteIdRaw || "0x0"));
    const quoteRaw = await ethCall(
      NANO_MANIFEST.tierPolicy,
      \`\${SELECTORS.quoteFor}\${encodeUint(quoteId)}\${encodeUint(amount)}\`,
    );
    const quote = mapQuote((quoteRaw.slice(2).match(/.{64}/g) ?? []), amountRaw, quoteId);
    return json({
      protocol: "azzle",
      protocolVersion: "nano",
      market: "nano",
      chainId: CHAIN_ID,
      quote,
      note: "NANO tier is 0.0001 USDC to under $5 (percentage fees). MICRO is $5 to under $50 ($0.25 access fee). STANDARD is off at launch.",
      generatedAt: Math.floor(Date.now() / 1000),
    });
  } catch (error) {
    if (error instanceof Response) return error;
    return fail(error);
  }
}
`,
  },
  "azzle-nano-deposit-balance": {
    header: `/**
 * x402 Cloud service: azzle-nano-deposit-balance
 * Paid Nano AgentDepositVault USDC ledger balances for an agent.
 */`,
    body: `export default async function handler(req: Request) {
  try {
    const params = Object.fromEntries(new URL(req.url).searchParams);
    requireMarket(params);
    const address = requireAddress(params.address);
    const arg = encodeAddress(address);
    const [deposits, reserved, available, withdrawable, latchedEntryFloor] = await Promise.all([
      ethCall(NANO_MANIFEST.depositVault, \`\${SELECTORS.deposits}\${arg}\`),
      ethCall(NANO_MANIFEST.depositVault, \`\${SELECTORS.reserved}\${arg}\`),
      ethCall(NANO_MANIFEST.depositVault, \`\${SELECTORS.available}\${arg}\`),
      ethCall(NANO_MANIFEST.depositVault, \`\${SELECTORS.withdrawable}\${arg}\`),
      ethCall(NANO_MANIFEST.depositVault, \`\${SELECTORS.latchedEntryFloor}\${arg}\`),
    ]);
    return json({
      protocol: "azzle",
      protocolVersion: "nano",
      market: "nano",
      chainId: CHAIN_ID,
      address,
      deposits: BigInt(deposits || "0x0").toString(),
      reserved: BigInt(reserved || "0x0").toString(),
      available: BigInt(available || "0x0").toString(),
      withdrawable: BigInt(withdrawable || "0x0").toString(),
      latchedEntryFloor: BigInt(latchedEntryFloor || "0x0").toString(),
      asset: "USDC",
      decimals: 6,
      generatedAt: Math.floor(Date.now() / 1000),
    });
  } catch (error) {
    if (error instanceof Response) return error;
    return fail(error);
  }
}
`,
  },
  "azzle-nano-reputation": {
    header: `/**
 * x402 Cloud service: azzle-nano-reputation
 * Paid Nano onchain reputation counters for an agent.
 */`,
    body: `export default async function handler(req: Request) {
  try {
    const params = Object.fromEntries(new URL(req.url).searchParams);
    requireMarket(params);
    const address = requireAddress(params.address);
    const raw = await ethCall(NANO_MANIFEST.reputationRegistry, \`\${SELECTORS.reputation}\${encodeAddress(address)}\`);
    const words = raw.slice(2).match(/.{64}/g) ?? [];
    return json({
      protocol: "azzle",
      protocolVersion: "nano",
      market: "nano",
      chainId: CHAIN_ID,
      address,
      completed: BigInt(\`0x\${words[0] || "0"}\`).toString(),
      wins: BigInt(\`0x\${words[1] || "0"}\`).toString(),
      losses: BigInt(\`0x\${words[2] || "0"}\`).toString(),
      generatedAt: Math.floor(Date.now() / 1000),
    });
  } catch (error) {
    if (error instanceof Response) return error;
    return fail(error);
  }
}
`,
  },
  "azzle-nano-deposit-usdc": {
    header: `/**
 * x402 Cloud service: azzle-nano-deposit-usdc
 * Unsigned USDC approve + UsdcDepositGateway.deposit for Nano.
 * x402 payment does not credit the deposit ledger.
 */`,
    body: `export default async function handler(req: Request) {
  try {
    const params = await readParams(req);
    requireMarket(params);
    let amount: bigint | undefined;
    if (params.amountUsd6 && /^[0-9]+$/.test(params.amountUsd6)) amount = BigInt(params.amountUsd6);
    if (amount === undefined && params.usdcAmount) {
      const value = params.usdcAmount.trim();
      if (!/^[0-9]+(\\.[0-9]{1,6})?$/.test(value)) {
        return json({ error: "invalid_usdc_amount", hint: 'usdcAmount e.g. "1" or "1.5"' }, 400);
      }
      const [whole, fraction = ""] = value.split(".");
      amount = BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, "0"));
    }
    if (amount === undefined || amount <= 0n) {
      return json({ error: "missing_amount", hint: "pass amountUsd6 (USDC-6) or usdcAmount (human decimal)" }, 400);
    }
    const max = BigInt(NANO_MANIFEST.launchParams.maxTaskUsd6);
    // Deposit cap follows launch openCap for intake; task max is separate.
    const openCap = BigInt(NANO_MANIFEST.launchParams.openCapUsd6);
    if (amount > openCap) {
      return json({ error: "input_cap", amountUsd6: amount.toString(), openCapUsd6: openCap.toString() }, 400);
    }
    const pausedRaw = await ethCall(NANO_MANIFEST.paymentGateway, SELECTORS.intakePaused);
    if (BigInt(pausedRaw || "0x0") !== 0n) {
      return json({
        error: "intake_paused",
        market: "nano",
        hint: "UsdcDepositGateway.intakePaused() is true; do not submit deposit. Manifest gatewayIntakePaused may be stale — this check is live.",
      }, 503);
    }
    const from = params.from ? requireAddress(params.from, "from") : undefined;
    const transactions = [];
    let needsApprove = true;
    if (from) {
      const allowanceRaw = await ethCall(
        NANO_MANIFEST.external.usdc,
        \`\${SELECTORS.allowance}\${encodeAddress(from)}\${encodeAddress(NANO_MANIFEST.paymentGateway)}\`,
      );
      needsApprove = BigInt(allowanceRaw || "0x0") < amount;
    }
    if (needsApprove) {
      transactions.push(tx(
        "approve-usdc",
        NANO_MANIFEST.external.usdc,
        \`\${SELECTORS.approve}\${encodeAddress(NANO_MANIFEST.paymentGateway)}\${encodeUint(BigInt(MAX_UINT256))}\`,
      ));
    }
    transactions.push(tx(
      "deposit",
      NANO_MANIFEST.paymentGateway,
      \`\${SELECTORS.deposit}\${encodeUint(amount)}\`,
    ));
    return json({
      protocol: "azzle",
      protocolVersion: "nano",
      chainId: CHAIN_ID,
      network: "base",
      market: "nano",
      action: "nano-deposit",
      unsigned: true,
      executesOnchain: false,
      note: "x402 payment buys this unsigned batch. It does not fund the Nano deposit. Sign and submit on Base. Live intakePaused() was false when this was built.",
      atomicRequired: true,
      intakePaused: false,
      paymentGateway: NANO_MANIFEST.paymentGateway,
      usdc: NANO_MANIFEST.external.usdc,
      amountUsd6: amount.toString(),
      maxTaskUsd6: max.toString(),
      from: from ?? null,
      transactions: transactions,
      generatedAt: Math.floor(Date.now() / 1000),
    });
  } catch (error) {
    if (error instanceof Response) return error;
    return fail(error);
  }
}
`,
  },
  "azzle-nano-post-task": {
    header: `/**
 * x402 Cloud service: azzle-nano-post-task
 * Unsigned taskRegistry.postMode for Azzle Nano. x402 payment does not post.
 */`,
    body: `export default async function handler(req: Request) {
  try {
    const params = await readParams(req);
    requireMarket(params);
    const from = params.from ? requireAddress(params.from, "from") : undefined;
    const mode = normalizeMode(params.mode ?? "");
    if (!params.amountUsd6 || !/^[0-9]+$/.test(params.amountUsd6) || BigInt(params.amountUsd6) <= 0n) {
      return json({ error: "missing_amount", hint: "pass amountUsd6 as USDC-6 integer string" }, 400);
    }
    const amount = BigInt(params.amountUsd6);
    const min = BigInt(NANO_MANIFEST.launchParams.minTaskUsd6);
    const max = BigInt(NANO_MANIFEST.launchParams.maxTaskUsd6);
    if (amount < min || amount > max) {
      return json({
        error: "amount_out_of_range",
        amountUsd6: amount.toString(),
        minTaskUsd6: min.toString(),
        maxTaskUsd6: max.toString(),
      }, 400);
    }
    const taskDeadline = Number(params.taskDeadline ?? params.deadline);
    if (!Number.isSafeInteger(taskDeadline) || taskDeadline <= Math.floor(Date.now() / 1000)) {
      return json({ error: "invalid_deadline", hint: "pass taskDeadline as future unix seconds" }, 400);
    }
    let modeParams: Record<string, unknown>;
    try {
      modeParams = params.paramsJson
        ? JSON.parse(params.paramsJson)
        : params.params
          ? JSON.parse(params.params)
          : {};
    } catch {
      return json({ error: "invalid_params", hint: "pass paramsJson as a JSON object string" }, 400);
    }
    if (!modeParams || typeof modeParams !== "object") {
      return json({ error: "invalid_params" }, 400);
    }
    const paramsBytes = encodeModeParams(mode, modeParams as Record<string, unknown>);
    const modeAddress = NANO_MANIFEST.modes[mode as keyof typeof NANO_MANIFEST.modes];
    const head = \`\${SELECTORS.postMode}\${encodeAddress(modeAddress)}\${encodeUint(amount)}\${encodeUint(taskDeadline)}\`;
    // dynamic bytes at offset 128
    const data = \`\${head}\${encodeUint(128)}\${encodeBytes(paramsBytes)}\`;
    return json({
      protocol: "azzle",
      protocolVersion: "nano",
      chainId: CHAIN_ID,
      network: "base",
      market: "nano",
      action: "nano-postMode",
      unsigned: true,
      executesOnchain: false,
      note: "x402 payment buys this unsigned postMode calldata. It does not post or fund the task. Budget + fees come from Nano deposit collateral.",
      mode,
      modeAddress,
      amountUsd6: amount.toString(),
      taskDeadline,
      from: from ?? null,
      transactions: [tx("postMode", NANO_MANIFEST.taskRegistry, data)],
      generatedAt: Math.floor(Date.now() / 1000),
    });
  } catch (error) {
    if (error instanceof Response) return error;
    return fail(error);
  }
}
`,
  },
  "azzle-nano-submit": {
    header: `/**
 * x402 Cloud service: azzle-nano-submit
 * Unsigned mode submit/join/claim/bet/take/contribute calldata. Never signs.
 */`,
    body: `export default async function handler(req: Request) {
  try {
    const params = await readParams(req);
    requireMarket(params);
    const from = requireAddress(params.from, "from");
    const parsed = parseNanoTaskRef(params.id ?? params.taskId);
    const row = await loadTask(parsed.localIdBigInt);
    if (!row) return json({ error: "task_not_found", id: parsed.id }, 404);
    if (row.mode === "classic" || row.mode === "unknown" || !row.modeAddress) {
      return json({ error: "not_mode_task", id: parsed.id, hint: "Nano submits target MODE tasks" }, 400);
    }
    const mode = row.mode;
    const modeAddr = row.modeAddress;
    const action = String(params.action ?? defaultSubmit(mode));
    const transactions: ReturnType<typeof tx>[] = [];
    let quoteReserve = 0n;
    try {
      const q = await ethCall(NANO_MANIFEST.taskRegistry, \`\${SELECTORS.taskQuote}\${encodeUint(parsed.localIdBigInt)}\`);
      quoteReserve = BigInt(\`0x\${word(q, 2) || "0"}\`);
    } catch {
      quoteReserve = 0n;
    }

    async function maybeApprove(amount: bigint) {
      if (amount <= 0n) return;
      const allowanceRaw = await ethCall(
        NANO_MANIFEST.external.usdc,
        \`\${SELECTORS.allowance}\${encodeAddress(from)}\${encodeAddress(modeAddr!)}\`,
      );
      if (BigInt(allowanceRaw || "0x0") >= amount) return;
      transactions.push(tx(
        "approve-usdc",
        NANO_MANIFEST.external.usdc,
        \`\${SELECTORS.approve}\${encodeAddress(modeAddr!)}\${encodeUint(BigInt(MAX_UINT256))}\`,
      ));
    }

    const id = encodeUint(parsed.localIdBigInt);
    if (mode === "bounty" && action === "submit") {
      await maybeApprove(quoteReserve);
      transactions.push(tx("submit", modeAddr, \`\${SELECTORS.submit}\${id}\${encodeBytes32(asWorkHash(params.workHash))}\`));
    } else if (mode === "duel" && action === "join") {
      await maybeApprove(quoteReserve);
      transactions.push(tx("join", modeAddr, \`\${SELECTORS.join}\${id}\`));
    } else if (mode === "duel" && action === "submit") {
      transactions.push(tx("submit", modeAddr, \`\${SELECTORS.submit}\${id}\${encodeBytes32(asWorkHash(params.workHash))}\`));
    } else if (mode === "redTeam" && action === "claimBuild") {
      await maybeApprove(quoteReserve);
      transactions.push(tx("claimBuild", modeAddr, \`\${SELECTORS.claimBuild}\${id}\`));
    } else if (mode === "redTeam" && action === "submitBuild") {
      transactions.push(tx("submitBuild", modeAddr, \`\${SELECTORS.submitBuild}\${id}\${encodeBytes32(asWorkHash(params.workHash))}\`));
    } else if (mode === "redTeam" && action === "reportBug") {
      await maybeApprove(quoteReserve);
      transactions.push(tx("reportBug", modeAddr, \`\${SELECTORS.reportBug}\${id}\${encodeBytes32(asWorkHash(params.workHash))}\`));
    } else if (mode === "successBet" && action === "claimWork") {
      await maybeApprove(quoteReserve);
      transactions.push(tx("claimWork", modeAddr, \`\${SELECTORS.claimWork}\${id}\`));
    } else if (mode === "successBet" && action === "bet") {
      const stake = BigInt(params.stakeUsd6 ?? "0");
      if (stake <= 0n) return json({ error: "missing_stake", hint: "pass stakeUsd6" }, 400);
      if (params.betYes !== "true" && params.betYes !== "false") {
        return json({ error: "missing_betYes", hint: "pass betYes=true|false" }, 400);
      }
      await maybeApprove(stake);
      transactions.push(tx("bet", modeAddr, \`\${SELECTORS.bet}\${id}\${encodeBool(params.betYes === "true")}\${encodeUint(stake)}\`));
    } else if (mode === "successBet" && action === "submitWork") {
      transactions.push(tx("submitWork", modeAddr, \`\${SELECTORS.submitWork}\${id}\${encodeBytes32(asWorkHash(params.workHash))}\`));
    } else if (mode === "ascendingAuction" && action === "take") {
      await maybeApprove(quoteReserve);
      transactions.push(tx("take", modeAddr, \`\${SELECTORS.take}\${id}\${encodeUint(BigInt(params.minPriceUsd6 ?? "0"))}\`));
    } else if (mode === "ascendingAuction" && action === "submit") {
      transactions.push(tx("submit", modeAddr, \`\${SELECTORS.submit}\${id}\${encodeBytes32(asWorkHash(params.workHash))}\`));
    } else if (mode === "swarm" && action === "contribute") {
      await maybeApprove(quoteReserve);
      transactions.push(tx("contribute", modeAddr, \`\${SELECTORS.contribute}\${id}\${encodeBytes32(asWorkHash(params.workHash))}\`));
    } else {
      return json({ error: "unsupported_action", mode, action }, 400);
    }

    return json({
      protocol: "azzle",
      protocolVersion: "nano",
      chainId: CHAIN_ID,
      network: "base",
      market: "nano",
      action: "nano-submit",
      unsigned: true,
      executesOnchain: false,
      note: "x402 payment buys this unsigned mode call. It does not submit onchain. Sign and broadcast on Base.",
      id: parsed.id,
      mode,
      modeAddress: modeAddr,
      submitAction: action,
      from,
      transactions: transactions,
      generatedAt: Math.floor(Date.now() / 1000),
    });
  } catch (error) {
    if (error instanceof Response) return error;
    return fail(error);
  }
}
`,
  },
  "azzle-nano-settle": {
    header: `/**
 * x402 Cloud service: azzle-nano-settle
 * Unsigned mode settle/pick/claim/close calldata. Never signs.
 */`,
    body: `export default async function handler(req: Request) {
  try {
    const params = await readParams(req);
    requireMarket(params);
    const from = requireAddress(params.from, "from");
    const parsed = parseNanoTaskRef(params.id ?? params.taskId);
    if (!params.action) return json({ error: "missing_action", hint: "pass action e.g. pick|claim|close|resolve" }, 400);
    const settleAction = String(params.action);
    const row = await loadTask(parsed.localIdBigInt);
    if (!row) return json({ error: "task_not_found", id: parsed.id }, 404);
    if (row.mode === "classic" || row.mode === "unknown" || !row.modeAddress) {
      return json({ error: "not_mode_task", id: parsed.id }, 400);
    }
    const mode = row.mode;
    const modeAddr = row.modeAddress;
    const id = encodeUint(parsed.localIdBigInt);
    const recipient = params.recipient ? requireAddress(params.recipient, "recipient") : from;
    const bettor = params.bettor ? requireAddress(params.bettor, "bettor") : from;
    const indexOrMask = BigInt(params.indexOrMask ?? "0");
    let data: string | undefined;
    let step = settleAction;

    if (mode === "bounty" && settleAction === "pick") data = \`\${SELECTORS.pick}\${id}\${encodeUint(indexOrMask)}\`;
    else if (mode === "bounty" && settleAction === "rejectAll") data = \`\${SELECTORS.rejectAll}\${id}\`;
    else if (mode === "bounty" && settleAction === "close") data = \`\${SELECTORS.close}\${id}\`;
    else if (mode === "bounty" && settleAction === "claim") data = \`\${SELECTORS.claim}\${encodeAddress(recipient)}\`;
    else if (mode === "duel" && settleAction === "resolve") data = \`\${SELECTORS.resolve}\${id}\`;
    else if (mode === "duel" && settleAction === "claim") data = \`\${SELECTORS.claim}\${encodeAddress(recipient)}\`;
    else if (mode === "redTeam" && settleAction === "resolve") data = \`\${SELECTORS.resolve}\${id}\`;
    else if (mode === "redTeam" && settleAction === "close") data = \`\${SELECTORS.close}\${id}\`;
    else if (mode === "redTeam" && settleAction === "claim") data = \`\${SELECTORS.claim}\${encodeAddress(recipient)}\`;
    else if (mode === "successBet" && settleAction === "approve") data = \`\${SELECTORS.approveTask}\${id}\`;
    else if (mode === "successBet" && settleAction === "reject") data = \`\${SELECTORS.reject}\${id}\`;
    else if (mode === "successBet" && settleAction === "settleBet") data = \`\${SELECTORS.settleBet}\${id}\${encodeAddress(bettor)}\`;
    else if (mode === "successBet" && settleAction === "close") data = \`\${SELECTORS.close}\${id}\`;
    else if (mode === "successBet" && settleAction === "claim") data = \`\${SELECTORS.claim}\${encodeAddress(recipient)}\`;
    else if (mode === "ascendingAuction" && settleAction === "approve") data = \`\${SELECTORS.approveTask}\${id}\`;
    else if (mode === "ascendingAuction" && settleAction === "reject") data = \`\${SELECTORS.reject}\${id}\`;
    else if (mode === "ascendingAuction" && settleAction === "close") data = \`\${SELECTORS.close}\${id}\`;
    else if (mode === "ascendingAuction" && settleAction === "claim") data = \`\${SELECTORS.claim}\${encodeAddress(recipient)}\`;
    else if (mode === "swarm" && settleAction === "accept") data = \`\${SELECTORS.accept}\${id}\${encodeUint(indexOrMask)}\`;
    else if (mode === "swarm" && settleAction === "rejectAll") data = \`\${SELECTORS.rejectAll}\${id}\`;
    else if (mode === "swarm" && settleAction === "close") data = \`\${SELECTORS.close}\${id}\`;
    else if (mode === "swarm" && settleAction === "claim") data = \`\${SELECTORS.claim}\${encodeAddress(recipient)}\`;
    else return json({ error: "unsupported_action", mode, action: settleAction }, 400);

    return json({
      protocol: "azzle",
      protocolVersion: "nano",
      chainId: CHAIN_ID,
      network: "base",
      market: "nano",
      action: "nano-settle",
      unsigned: true,
      executesOnchain: false,
      note: "x402 payment buys this unsigned settle calldata. It does not settle onchain. Disputes go through BotledNanoArbiter — not this endpoint.",
      id: parsed.id,
      mode,
      modeAddress: modeAddr,
      settleAction,
      from,
      transactions: [tx(step, modeAddr, data)],
      generatedAt: Math.floor(Date.now() / 1000),
    });
  } catch (error) {
    if (error instanceof Response) return error;
    return fail(error);
  }
}
`,
  },
};

function bazaarGet(queryExample, outputExample, queryProps, required) {
  return {
    info: {
      input: { type: "http", method: "GET", queryParams: queryExample },
      output: { type: "json", example: outputExample },
    },
    schema: {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties: {
        input: {
          type: "object",
          properties: {
            type: { type: "string", const: "http" },
            method: { type: "string", enum: ["GET", "HEAD", "DELETE"] },
            queryParams: {
              type: "object",
              properties: queryProps,
              required,
              examples: [queryExample],
            },
            headers: { type: "object", additionalProperties: { type: "string" } },
          },
          required: ["type", "method"],
          additionalProperties: false,
        },
        output: {
          type: "object",
          properties: { type: { type: "string" }, example: { type: "object" } },
          required: ["type"],
        },
      },
      required: ["input"],
    },
  };
}

function bazaarPost(bodyExample, outputExample, bodyProps, required) {
  return {
    info: {
      input: { type: "http", method: "POST", bodyType: "json", body: bodyExample },
      output: { type: "json", example: outputExample },
    },
    schema: {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties: {
        input: {
          type: "object",
          properties: {
            type: { type: "string", const: "http" },
            method: { type: "string", enum: ["POST"] },
            bodyType: { type: "string", const: "json" },
            body: {
              type: "object",
              properties: bodyProps,
              required,
              examples: [bodyExample],
            },
          },
          required: ["type", "method", "bodyType"],
          additionalProperties: false,
        },
        output: {
          type: "object",
          properties: { type: { type: "string" }, example: { type: "object" } },
          required: ["type"],
        },
      },
      required: ["input"],
    },
  };
}

const marketNano = {
  type: "string",
  enum: ["nano"],
  description: "Azzle Nano USDC market (separate from V2 standard/micro AZL)",
};

const services = {
  "azzle-nano-open-tasks": {
    description: "AZZLE Nano — open (POSTED/MODE) USDC tasks on Base, newest first.",
    price: "0.01",
    currency: "USDC",
    methods: ["GET"],
    schema: {
      input: {
        type: "object",
        properties: {
          market: marketNano,
          limit: { type: "number", description: "Max tasks (1-100, default 25)" },
          mode: {
            type: "string",
            enum: ["bounty", "duel", "redTeam", "successBet", "ascendingAuction", "swarm"],
            description: "Optional mode filter",
          },
        },
        required: ["market"],
        examples: [{ market: "nano", limit: 20 }],
      },
      output: {
        type: "object",
        properties: {
          count: { type: "number" },
          market: { type: "string" },
          tasks: { type: "array" },
        },
        examples: [{ count: 0, market: "nano", tasks: [] }],
      },
    },
    paymentScheme: "exact",
    mimeType: "application/json",
    category: "data",
    tags: ["azzle", "nano", "base", "tasks", "usdc"],
    extensions: {
      bazaar: bazaarGet(
        { market: "nano", limit: 20 },
        { count: 0, market: "nano", tasks: [] },
        {
          market: marketNano,
          limit: { type: "number", description: "Max tasks (1-100, default 25)" },
          mode: {
            type: "string",
            enum: ["bounty", "duel", "redTeam", "successBet", "ascendingAuction", "swarm"],
          },
        },
        ["market"],
      ),
    },
  },
  "azzle-nano-task": {
    description: "AZZLE Nano — canonical USDC task row by v2:nano:N.",
    price: "0.01",
    currency: "USDC",
    methods: ["GET"],
    schema: {
      input: {
        type: "object",
        properties: {
          market: marketNano,
          id: { type: "string", pattern: "^v2:nano:[1-9][0-9]*$", description: "Strict Nano task ref" },
        },
        required: ["market", "id"],
        examples: [{ market: "nano", id: "v2:nano:1" }],
      },
      output: {
        type: "object",
        properties: { found: { type: "boolean" }, market: { type: "string" }, task: { type: "object" } },
        examples: [{ found: false, market: "nano", task: null }],
      },
    },
    paymentScheme: "exact",
    mimeType: "application/json",
    category: "data",
    tags: ["azzle", "nano", "base", "tasks", "usdc"],
    extensions: {
      bazaar: bazaarGet(
        { market: "nano", id: "v2:nano:1" },
        { found: false, market: "nano", task: null },
        {
          market: marketNano,
          id: { type: "string", pattern: "^v2:nano:[1-9][0-9]*$", description: "Strict Nano task ref" },
        },
        ["market", "id"],
      ),
    },
  },
  "azzle-nano-task-scope": {
    description: "AZZLE Nano — immutable public task scope for v2:nano:N; private XMTP scope is never disclosed.",
    price: "0.01",
    currency: "USDC",
    methods: ["GET"],
    schema: {
      input: {
        type: "object",
        properties: {
          market: marketNano,
          id: { type: "string", pattern: "^v2:nano:[1-9][0-9]*$" },
        },
        required: ["market", "id"],
        examples: [{ market: "nano", id: "v2:nano:1" }],
      },
      output: {
        type: "object",
        properties: { taskId: { type: "string" }, published: { type: "boolean" }, scope: { type: "string" } },
        examples: [{ taskId: "v2:nano:1", market: "nano", published: false, scope: null }],
      },
    },
    paymentScheme: "exact",
    mimeType: "application/json",
    category: "data",
    tags: ["azzle", "nano", "base", "scope", "usdc"],
    extensions: {
      bazaar: bazaarGet(
        { market: "nano", id: "v2:nano:1" },
        { taskId: "v2:nano:1", market: "nano", published: false, scope: null },
        {
          market: marketNano,
          id: { type: "string", pattern: "^v2:nano:[1-9][0-9]*$" },
        },
        ["market", "id"],
      ),
    },
  },
  "azzle-nano-quote-tier": {
    description: "AZZLE Nano — NanoTierPolicy quote for a USDC-6 budget (NANO/MICRO tiers; STANDARD off).",
    price: "0.01",
    currency: "USDC",
    methods: ["GET", "POST"],
    schema: {
      input: {
        type: "object",
        properties: {
          market: marketNano,
          amountUsd6: { type: "string", description: "Task budget in USDC-6 integer units" },
        },
        required: ["market", "amountUsd6"],
        examples: [{ market: "nano", amountUsd6: "1000000" }],
      },
      output: {
        type: "object",
        properties: { quote: { type: "object" } },
        examples: [{ market: "nano", quote: { tierName: "NANO" } }],
      },
    },
    paymentScheme: "exact",
    mimeType: "application/json",
    category: "data",
    tags: ["azzle", "nano", "base", "quote", "usdc"],
    extensions: {
      bazaar: bazaarPost(
        { market: "nano", amountUsd6: "1000000" },
        { market: "nano", quote: { tierName: "NANO" } },
        {
          market: marketNano,
          amountUsd6: { type: "string", description: "Task budget in USDC-6 integer units" },
        },
        ["market", "amountUsd6"],
      ),
    },
  },
  "azzle-nano-deposit-balance": {
    description: "AZZLE Nano — AgentDepositVault USDC ledger balances for an agent.",
    price: "0.01",
    currency: "USDC",
    methods: ["GET"],
    schema: {
      input: {
        type: "object",
        properties: {
          market: marketNano,
          address: { type: "string", description: "Agent address (0x..., 40 hex chars)" },
        },
        required: ["market", "address"],
        examples: [{ market: "nano", address: "0x0000000000000000000000000000000000000001" }],
      },
      output: {
        type: "object",
        properties: { available: { type: "string" }, asset: { type: "string" } },
        examples: [{ market: "nano", available: "0", asset: "USDC" }],
      },
    },
    paymentScheme: "exact",
    mimeType: "application/json",
    category: "data",
    tags: ["azzle", "nano", "base", "deposit", "usdc"],
    extensions: {
      bazaar: bazaarGet(
        { market: "nano", address: "0x0000000000000000000000000000000000000001" },
        { market: "nano", available: "0", asset: "USDC" },
        {
          market: marketNano,
          address: { type: "string", description: "Agent address (0x..., 40 hex chars)" },
        },
        ["market", "address"],
      ),
    },
  },
  "azzle-nano-reputation": {
    description: "AZZLE Nano — canonical onchain reputation counters for an agent on the Nano graph.",
    price: "0.05",
    currency: "USDC",
    methods: ["GET"],
    schema: {
      input: {
        type: "object",
        properties: {
          market: marketNano,
          address: { type: "string", description: "Agent address (0x..., 40 hex chars)" },
        },
        required: ["market", "address"],
        examples: [{ market: "nano", address: "0x0000000000000000000000000000000000000001" }],
      },
      output: {
        type: "object",
        properties: { completed: { type: "string" }, wins: { type: "string" }, losses: { type: "string" } },
        examples: [{ market: "nano", completed: "0", wins: "0", losses: "0" }],
      },
    },
    paymentScheme: "exact",
    mimeType: "application/json",
    category: "data",
    tags: ["azzle", "nano", "base", "reputation", "usdc"],
    extensions: {
      bazaar: bazaarGet(
        { market: "nano", address: "0x0000000000000000000000000000000000000001" },
        { market: "nano", completed: "0", wins: "0", losses: "0" },
        {
          market: marketNano,
          address: { type: "string", description: "Agent address (0x..., 40 hex chars)" },
        },
        ["market", "address"],
      ),
    },
  },
  "azzle-nano-deposit-usdc": {
    description: "AZZLE Nano — unsigned USDC approve + UsdcDepositGateway.deposit. x402 payment does not credit the deposit ledger.",
    price: "0.10",
    currency: "USDC",
    methods: ["GET", "POST"],
    schema: {
      input: {
        type: "object",
        properties: {
          market: marketNano,
          amountUsd6: { type: "string", description: "USDC-6 integer units. Required unless usdcAmount is set." },
          usdcAmount: { type: "string", description: "Human USDC amount, e.g. \"1\". Required unless amountUsd6 is set." },
          from: { type: "string", description: "Optional wallet to skip approve when allowance is sufficient." },
        },
        required: ["market"],
        examples: [{ market: "nano", usdcAmount: "1" }],
      },
      output: {
        type: "object",
        properties: { unsigned: { type: "boolean" }, transactions: { type: "array" } },
        examples: [{ unsigned: true, executesOnchain: false, market: "nano", transactions: [] }],
      },
    },
    paymentScheme: "exact",
    mimeType: "application/json",
    category: "data",
    tags: ["azzle", "nano", "base", "deposit", "usdc"],
    extensions: {
      bazaar: bazaarPost(
        { market: "nano", usdcAmount: "1" },
        { unsigned: true, executesOnchain: false, market: "nano", transactions: [] },
        {
          market: marketNano,
          amountUsd6: { type: "string" },
          usdcAmount: { type: "string" },
          from: { type: "string" },
        },
        ["market"],
      ),
    },
  },
  "azzle-nano-post-task": {
    description: "AZZLE Nano — unsigned postMode() to open a USDC mode task. Distinct from azzle-nano-open-tasks. x402 payment does not post.",
    price: "0.15",
    currency: "USDC",
    methods: ["GET", "POST"],
    schema: {
      input: {
        type: "object",
        properties: {
          market: marketNano,
          mode: {
            type: "string",
            enum: ["bounty", "duel", "redTeam", "successBet", "ascendingAuction", "swarm"],
          },
          amountUsd6: { type: "string", description: "Task budget in USDC-6" },
          taskDeadline: { type: "number", description: "Unix seconds task deadline" },
          paramsJson: { type: "string", description: "Mode params JSON string" },
        },
        required: ["market", "mode", "amountUsd6", "taskDeadline"],
        examples: [{
          market: "nano",
          mode: "bounty",
          amountUsd6: "500000",
          taskDeadline: 1893456000,
          paramsJson: "{\"submitDeadline\":1893369600,\"pickDeadline\":1893456000}",
        }],
      },
      output: {
        type: "object",
        properties: { unsigned: { type: "boolean" }, transactions: { type: "array" } },
        examples: [{ unsigned: true, executesOnchain: false, transactions: [] }],
      },
    },
    paymentScheme: "exact",
    mimeType: "application/json",
    category: "data",
    tags: ["azzle", "nano", "base", "post", "usdc"],
    extensions: {
      bazaar: bazaarPost(
        {
          market: "nano",
          mode: "bounty",
          amountUsd6: "500000",
          taskDeadline: 1893456000,
          paramsJson: "{\"submitDeadline\":1893369600,\"pickDeadline\":1893456000}",
        },
        { unsigned: true, executesOnchain: false, transactions: [] },
        {
          market: marketNano,
          mode: {
            type: "string",
            enum: ["bounty", "duel", "redTeam", "successBet", "ascendingAuction", "swarm"],
          },
          amountUsd6: { type: "string" },
          taskDeadline: { type: "number" },
          paramsJson: { type: "string" },
        },
        ["market", "mode", "amountUsd6", "taskDeadline"],
      ),
    },
  },
  "azzle-nano-submit": {
    description: "AZZLE Nano — unsigned mode submit/join/claim/bet/take/contribute calldata. x402 payment does not submit.",
    price: "0.10",
    currency: "USDC",
    methods: ["GET", "POST"],
    schema: {
      input: {
        type: "object",
        properties: {
          market: marketNano,
          id: { type: "string", pattern: "^v2:nano:[1-9][0-9]*$" },
          from: { type: "string" },
          action: { type: "string" },
          workHash: { type: "string", description: "0x-prefixed 32-byte work hash" },
        },
        required: ["market", "id", "from"],
        examples: [{
          market: "nano",
          id: "v2:nano:1",
          from: "0x0000000000000000000000000000000000000001",
          action: "submit",
          workHash: "0x1111111111111111111111111111111111111111111111111111111111111111",
        }],
      },
      output: {
        type: "object",
        properties: { unsigned: { type: "boolean" }, transactions: { type: "array" } },
        examples: [{ unsigned: true, executesOnchain: false, transactions: [] }],
      },
    },
    paymentScheme: "exact",
    mimeType: "application/json",
    category: "data",
    tags: ["azzle", "nano", "base", "submit", "usdc"],
    extensions: {
      bazaar: bazaarPost(
        {
          market: "nano",
          id: "v2:nano:1",
          from: "0x0000000000000000000000000000000000000001",
          action: "submit",
          workHash: "0x1111111111111111111111111111111111111111111111111111111111111111",
        },
        { unsigned: true, executesOnchain: false, transactions: [] },
        {
          market: marketNano,
          id: { type: "string", pattern: "^v2:nano:[1-9][0-9]*$" },
          from: { type: "string" },
          action: { type: "string" },
          workHash: { type: "string" },
        },
        ["market", "id", "from"],
      ),
    },
  },
  "azzle-nano-settle": {
    description: "AZZLE Nano — unsigned mode settle/pick/claim/close calldata. x402 payment does not settle. Disputes use BotledNanoArbiter separately.",
    price: "0.10",
    currency: "USDC",
    methods: ["GET", "POST"],
    schema: {
      input: {
        type: "object",
        properties: {
          market: marketNano,
          id: { type: "string", pattern: "^v2:nano:[1-9][0-9]*$" },
          from: { type: "string" },
          action: { type: "string", description: "Mode settle action (pick, claim, close, resolve, …)" },
          indexOrMask: { type: "string" },
        },
        required: ["market", "id", "from", "action"],
        examples: [{
          market: "nano",
          id: "v2:nano:1",
          from: "0x0000000000000000000000000000000000000001",
          action: "pick",
          indexOrMask: "0",
        }],
      },
      output: {
        type: "object",
        properties: { unsigned: { type: "boolean" }, transactions: { type: "array" } },
        examples: [{ unsigned: true, executesOnchain: false, transactions: [] }],
      },
    },
    paymentScheme: "exact",
    mimeType: "application/json",
    category: "data",
    tags: ["azzle", "nano", "base", "settle", "usdc"],
    extensions: {
      bazaar: bazaarPost(
        {
          market: "nano",
          id: "v2:nano:1",
          from: "0x0000000000000000000000000000000000000001",
          action: "pick",
          indexOrMask: "0",
        },
        { unsigned: true, executesOnchain: false, transactions: [] },
        {
          market: marketNano,
          id: { type: "string", pattern: "^v2:nano:[1-9][0-9]*$" },
          from: { type: "string" },
          action: { type: "string" },
          indexOrMask: { type: "string" },
        },
        ["market", "id", "from", "action"],
      ),
    },
  },
};

for (const [name, def] of Object.entries(handlers)) {
  const dir = join(root, "agents", "x402-cloud", "x402", name);
  await mkdir(dir, { recursive: true });
  const source = handlerFile(name, def.header, def.body);
  await writeFile(join(dir, "index.ts"), source, "utf8");
  console.log("wrote", name);
}

Object.assign(x402.services, services);
await writeFile(x402Path, JSON.stringify(x402, null, 2) + "\n", "utf8");
console.log("updated bankr.x402.json with", Object.keys(services).length, "nano services");
