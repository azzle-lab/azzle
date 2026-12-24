/**
 * Hosted MCP Nano helpers (viem). Reads + unsigned tx builders. No private keys.
 *
 * Manifest/ABI JSON must be static imports (same as the rest of api/). Runtime fs
 * reads of those paths are not reliably packed into the Vercel function bundle and
 * previously crashed /api/mcp with FUNCTION_INVOCATION_FAILED on every request.
 */
import {
  createPublicClient,
  encodeFunctionData,
  getAddress,
  http,
  isAddress,
  keccak256,
  maxUint256,
  stringToBytes,
  encodeAbiParameters,
  parseAbiParameters,
} from "viem";
import { base } from "viem/chains";
import manifest from "../contracts-nano.json" with { type: "json" };
import abis from "./abis.json" with { type: "json" };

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
const TIER_NAMES = ["NANO", "MICRO", "STANDARD"];
const ZERO = "0x0000000000000000000000000000000000000000";

const MODE_ALIASES = {
  bounty: "bounty",
  duel: "duel",
  redteam: "redTeam",
  successbet: "successBet",
  ascendingauction: "ascendingAuction",
  auction: "ascendingAuction",
  swarm: "swarm",
};

function rpcClient() {
  return createPublicClient({
    chain: base,
    transport: http(process.env.BASE_RPC_URL ?? "https://mainnet.base.org"),
  });
}

function requireAddress(value) {
  if (!isAddress(value)) throw new Error(`Invalid EVM address: ${value}`);
  return getAddress(value);
}

function parseNanoTaskRef(raw) {
  if (typeof raw !== "string") throw new Error("Nano task id must be v2:nano:N.");
  const value = raw.trim();
  const match = value.match(/^v2:nano:([1-9]\d*)$/);
  if (!match) throw new Error("Invalid nano task id. Use v2:nano:N.");
  return { localId: match[1], localIdBigInt: BigInt(match[1]), id: `v2:nano:${match[1]}` };
}

function normalizeMode(value) {
  const key = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
  const mode = MODE_ALIASES[key];
  if (!mode) throw new Error(`Unknown nano mode '${value}'`);
  return mode;
}

function modeNameFromAddress(address) {
  if (!address || address.toLowerCase() === ZERO) return "classic";
  const target = address.toLowerCase();
  for (const [name, addr] of Object.entries(manifest.modes)) {
    if (addr.toLowerCase() === target) return name;
  }
  return "unknown";
}

function mapQuote(raw, amountUsd6, quoteId) {
  const tier = Number(raw.tier ?? raw[12] ?? 0);
  return {
    minAmount: String(raw.minAmount ?? raw[0]),
    entryDeposit: String(raw.entryDeposit ?? raw[1]),
    liveTaskReserve: String(raw.liveTaskReserve ?? raw[2]),
    accessFee: String(raw.accessFee ?? raw[3]),
    exitCompensation: String(raw.exitCompensation ?? raw[4]),
    exitProtocolShare: String(raw.exitProtocolShare ?? raw[5]),
    disputeFee: String(raw.disputeFee ?? raw[6]),
    assignmentReserve: String(raw.assignmentReserve ?? raw[7]),
    timeoutSlash: String(raw.timeoutSlash ?? raw[8]),
    seatReward: String(raw.seatReward ?? raw[9]),
    appealBond: String(raw.appealBond ?? raw[10]),
    minRunnerBond: String(raw.minRunnerBond ?? raw[11]),
    tier,
    tierName: TIER_NAMES[tier] ?? `UNKNOWN(${tier})`,
    percent: Boolean(raw.percent ?? raw[13]),
    amountUsd6: amountUsd6 != null ? String(amountUsd6) : undefined,
    quoteId,
  };
}

function usdcDisplay(raw) {
  const n = Number(raw) / 1e6;
  if (!Number.isFinite(n)) return String(raw);
  return n.toFixed(6).replace(/\.?0+$/, "") || "0";
}

function asWorkHash(raw) {
  const value = String(raw ?? "");
  if (/^0x[0-9a-fA-F]{64}$/.test(value)) return value.toLowerCase();
  return keccak256(stringToBytes(value));
}

function encodeModeParams(mode, params) {
  switch (mode) {
    case "bounty":
      return encodeAbiParameters(parseAbiParameters("uint64, uint64"), [
        BigInt(params.submitDeadline),
        BigInt(params.pickDeadline),
      ]);
    case "duel":
      return encodeAbiParameters(parseAbiParameters("uint64"), [BigInt(params.submitDeadline)]);
    case "redTeam":
      return encodeAbiParameters(parseAbiParameters("uint64, uint64, uint16"), [
        BigInt(params.buildDeadline),
        BigInt(params.attackDeadline),
        Number(params.bugRewardBps),
      ]);
    case "successBet":
      return encodeAbiParameters(parseAbiParameters("uint64, uint64, uint64"), [
        BigInt(params.claimDeadline),
        BigInt(params.betDeadline),
        BigInt(params.submitDeadline),
      ]);
    case "ascendingAuction":
      return encodeAbiParameters(parseAbiParameters("uint128, uint64, uint64"), [
        BigInt(params.startPrice),
        BigInt(params.auctionEnd),
        BigInt(params.workDuration),
      ]);
    case "swarm":
      return encodeAbiParameters(parseAbiParameters("uint64, uint64, uint8"), [
        BigInt(params.submitDeadline),
        BigInt(params.reviewDeadline),
        Number(params.maxContributors),
      ]);
    default:
      throw new Error(`Unsupported mode ${mode}`);
  }
}

function abiFn(contract, name) {
  const item = (abis[contract] || []).find((f) => f.type === "function" && f.name === name);
  if (!item) throw new Error(`ABI missing ${contract}.${name}`);
  return item;
}

function tx(step, to, data, value = "0x0") {
  return { step, to: getAddress(to), data, value, chainId: 8453 };
}

async function simulateBatch(client, from, transactions) {
  const results = [];
  let ok = true;
  for (const item of transactions) {
    try {
      const returnData = await client.call({
        account: from,
        to: item.to,
        data: item.data,
        value: item.value === "0x0" ? 0n : BigInt(item.value),
      });
      results.push({ step: item.step, to: item.to, success: true, returnData: returnData.data ?? "0x" });
    } catch (err) {
      ok = false;
      results.push({
        step: item.step,
        to: item.to,
        success: false,
        error: err?.shortMessage ?? err?.message ?? String(err),
      });
    }
  }
  return { ok, results };
}

function batch(action, from, transactions, simulation, notes) {
  return {
    ok: true,
    action,
    chainId: 8453,
    from,
    transactions,
    simulation,
    notes: [
      ...notes,
      "Unsigned calldata only — sign elsewhere. Azzle MCP never holds private keys.",
    ],
  };
}

export async function nanoListOpenTasks({ limit = 25, mode } = {}) {
  const client = rpcClient();
  const cap = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const total = Number(
    await client.readContract({
      address: manifest.taskRegistry,
      abi: abis.TaskRegistryV2,
      functionName: "taskCount",
    })
  );
  const out = [];
  const start = Math.max(1, total - 5000 + 1);
  for (let id = total; id >= start && out.length < cap; id--) {
    try {
      const row = await client.readContract({
        address: manifest.taskRegistry,
        abi: abis.TaskRegistryV2,
        functionName: "tasks",
        args: [BigInt(id)],
      });
      const stateCode = Number(row.state ?? row[8]);
      const state = STATE_NAMES[stateCode] ?? `UNKNOWN(${stateCode})`;
      if (state !== "POSTED" && state !== "MODE") continue;
      let modeAddress = null;
      if (state === "MODE") {
        modeAddress = await client.readContract({
          address: manifest.taskRegistry,
          abi: abis.TaskRegistryV2,
          functionName: "taskMode",
          args: [BigInt(id)],
        });
      }
      const modeName = modeNameFromAddress(modeAddress);
      if (mode) {
        const want = normalizeMode(mode);
        if (modeName !== want) continue;
      }
      const totalAmount = String(row.totalAmount ?? row[2]);
      const worker = String(row.worker ?? row[1]);
      out.push({
        id: `v2:nano:${id}`,
        localId: String(id),
        state,
        mode: modeName,
        modeAddress: modeAddress && modeAddress.toLowerCase() !== ZERO ? getAddress(modeAddress) : null,
        totalAmount,
        totalUsdc: usdcDisplay(totalAmount),
        poster: String(row.poster ?? row[0]).toLowerCase(),
        worker: !worker || worker.toLowerCase() === ZERO ? null : worker.toLowerCase(),
        deadline: Number(row.deadline ?? row[5]),
      });
    } catch {
      /* skip */
    }
  }
  return out;
}

export async function nanoGetTask(taskId) {
  const parsed = parseNanoTaskRef(taskId);
  const client = rpcClient();
  const total = Number(
    await client.readContract({
      address: manifest.taskRegistry,
      abi: abis.TaskRegistryV2,
      functionName: "taskCount",
    })
  );
  if (parsed.localIdBigInt > BigInt(total) || parsed.localIdBigInt === 0n) return null;
  const row = await client.readContract({
    address: manifest.taskRegistry,
    abi: abis.TaskRegistryV2,
    functionName: "tasks",
    args: [parsed.localIdBigInt],
  });
  const stateCode = Number(row.state ?? row[8]);
  if (stateCode === 0) return null;
  const state = STATE_NAMES[stateCode] ?? `UNKNOWN(${stateCode})`;
  const quoteId = Number(row.quoteId ?? row[9] ?? 0);
  const totalAmount = String(row.totalAmount ?? row[2]);
  let quote = null;
  try {
    const q = await client.readContract({
      address: manifest.taskRegistry,
      abi: abis.TaskRegistryV2,
      functionName: "taskQuote",
      args: [parsed.localIdBigInt],
    });
    quote = mapQuote(q, totalAmount, quoteId);
  } catch {
    try {
      const q = await client.readContract({
        address: manifest.tierPolicy,
        abi: abis.NanoTierPolicy,
        functionName: "quoteFor",
        args: [quoteId, BigInt(totalAmount)],
      });
      quote = mapQuote(q, totalAmount, quoteId);
    } catch {
      quote = null;
    }
  }
  let modeAddress = ZERO;
  if (state === "MODE") {
    modeAddress = await client.readContract({
      address: manifest.taskRegistry,
      abi: abis.TaskRegistryV2,
      functionName: "taskMode",
      args: [parsed.localIdBigInt],
    });
  }
  const modeName = modeNameFromAddress(modeAddress);
  const scope = String(
    await client.readContract({
      address: manifest.taskScopeRegistry,
      abi: abis.TaskScopeRegistryV2,
      functionName: "scopeOf",
      args: [parsed.localIdBigInt],
    })
  );
  const worker = String(row.worker ?? row[1]);
  return {
    id: parsed.id,
    localId: parsed.localId,
    protocolVersion: "nano",
    asset: "USDC",
    decimals: 6,
    state,
    stateCode,
    poster: String(row.poster ?? row[0]).toLowerCase(),
    worker: !worker || worker.toLowerCase() === ZERO ? null : worker.toLowerCase(),
    totalAmount,
    funded: String(row.funded ?? row[3]),
    released: String(row.released ?? row[4]),
    deadline: Number(row.deadline ?? row[5]),
    fundingDeadline: Number(row.fundingDeadline ?? row[6]),
    deliveredAt: Number(row.deliveredAt ?? row[7]),
    quoteId,
    quote,
    mode: {
      mode: modeName,
      modeAddress: modeAddress && modeAddress.toLowerCase() !== ZERO ? getAddress(modeAddress) : null,
      data: await readModeDetail(client, modeName, parsed.localIdBigInt),
    },
    scope,
    discovery: scope.length > 0 ? "open" : "private",
  };
}

async function readModeDetail(client, mode, taskId) {
  try {
    if (mode === "bounty") {
      const b = await client.readContract({
        address: manifest.modes.bounty,
        abi: abis.BountyMode,
        functionName: "bounties",
        args: [taskId],
      });
      const count = Number(
        await client.readContract({
          address: manifest.modes.bounty,
          abi: abis.BountyMode,
          functionName: "submissionCount",
          args: [taskId],
        })
      );
      const submissions = [];
      for (let i = 0; i < Math.min(count, 16); i++) {
        const s = await client.readContract({
          address: manifest.modes.bounty,
          abi: abis.BountyMode,
          functionName: "submission",
          args: [taskId, BigInt(i)],
        });
        submissions.push({
          index: i,
          worker: String(s.worker ?? s[0]).toLowerCase(),
          viaVault: Boolean(s.viaVault ?? s[1]),
          workHash: String(s.workHash ?? s[2]),
        });
      }
      return {
        poster: String(b.poster ?? b[0]).toLowerCase(),
        submitDeadline: Number(b.submitDeadline ?? b[1]),
        pickDeadline: Number(b.pickDeadline ?? b[2]),
        status: Number(b.status ?? b[4]),
        amount: String(b.amount ?? b[5]),
        bond: String(b.bond ?? b[6]),
        submissionCount: count,
        submissions,
      };
    }
    if (mode === "swarm") {
      const s = await client.readContract({
        address: manifest.modes.swarm,
        abi: abis.SwarmMode,
        functionName: "swarms",
        args: [taskId],
      });
      return {
        poster: String(s.poster ?? s[0]).toLowerCase(),
        status: Number(s.status ?? s[1]),
        maxContributors: Number(s.maxContributors ?? s[2]),
        submitDeadline: Number(s.submitDeadline ?? s[3]),
        reviewDeadline: Number(s.reviewDeadline ?? s[4]),
        bond: String(s.bond ?? s[6]),
        amount: String(s.amount ?? s[7]),
      };
    }
    if (mode === "ascendingAuction") {
      const a = await client.readContract({
        address: manifest.modes.ascendingAuction,
        abi: abis.AscendingAuctionMode,
        functionName: "auctions",
        args: [taskId],
      });
      let currentPrice = null;
      try {
        currentPrice = String(
          await client.readContract({
            address: manifest.modes.ascendingAuction,
            abi: abis.AscendingAuctionMode,
            functionName: "currentPrice",
            args: [taskId],
          })
        );
      } catch {
        currentPrice = null;
      }
      return {
        poster: String(a.poster ?? a[0]).toLowerCase(),
        worker: String(a.worker ?? a[1]).toLowerCase(),
        status: Number(a.status ?? a[3]),
        auctionEnd: Number(a.auctionEnd ?? a[5]),
        bond: String(a.bond ?? a[10]),
        startPrice: String(a.startPrice ?? a[11]),
        maxAmount: String(a.maxAmount ?? a[12]),
        agreedPrice: String(a.agreedPrice ?? a[13]),
        currentPrice,
      };
    }
    if (mode === "duel" || mode === "redTeam" || mode === "successBet") {
      return { note: `Use azzle_nano_get_task via SDK for full ${mode} fields; registry mode address is set.` };
    }
  } catch (err) {
    return { error: err?.message ?? String(err) };
  }
  return {};
}

export async function nanoGetTaskScope(taskId) {
  const parsed = parseNanoTaskRef(taskId);
  const client = rpcClient();
  const scope = String(
    await client.readContract({
      address: manifest.taskScopeRegistry,
      abi: abis.TaskScopeRegistryV2,
      functionName: "scopeOf",
      args: [parsed.localIdBigInt],
    })
  );
  return { taskId: parsed.id, scope, discovery: scope.length > 0 ? "open" : "private" };
}

export async function nanoQuoteTier(amountUsd6) {
  const client = rpcClient();
  const amount = BigInt(amountUsd6);
  const quoteId = Number(
    await client.readContract({
      address: manifest.tierPolicy,
      abi: abis.NanoTierPolicy,
      functionName: "quoteIdFor",
      args: [amount],
    })
  );
  const quote = await client.readContract({
    address: manifest.tierPolicy,
    abi: abis.NanoTierPolicy,
    functionName: "quoteFor",
    args: [quoteId, amount],
  });
  return mapQuote(quote, amount.toString(), quoteId);
}

export async function nanoGetDepositBalance(address) {
  const agent = requireAddress(address);
  const client = rpcClient();
  const [deposits, reserved, available, withdrawable, latchedEntryFloor] = await Promise.all([
    client.readContract({ address: manifest.depositVault, abi: abis.AgentDepositVaultV2, functionName: "deposits", args: [agent] }),
    client.readContract({ address: manifest.depositVault, abi: abis.AgentDepositVaultV2, functionName: "reserved", args: [agent] }),
    client.readContract({ address: manifest.depositVault, abi: abis.AgentDepositVaultV2, functionName: "available", args: [agent] }),
    client.readContract({ address: manifest.depositVault, abi: abis.AgentDepositVaultV2, functionName: "withdrawable", args: [agent] }),
    client.readContract({ address: manifest.depositVault, abi: abis.AgentDepositVaultV2, functionName: "latchedEntryFloor", args: [agent] }),
  ]);
  return {
    address: agent.toLowerCase(),
    deposits: deposits.toString(),
    reserved: reserved.toString(),
    available: available.toString(),
    withdrawable: withdrawable.toString(),
    latchedEntryFloor: latchedEntryFloor.toString(),
    asset: "USDC",
    decimals: 6,
  };
}

export async function nanoGetReputation(address) {
  const agent = requireAddress(address);
  const client = rpcClient();
  const row = await client.readContract({
    address: manifest.reputationRegistry,
    abi: abis.ReputationRegistryV2,
    functionName: "reputation",
    args: [agent],
  });
  return {
    address: agent.toLowerCase(),
    completed: String(row.completed ?? row[0]),
    wins: String(row.wins ?? row[1]),
    losses: String(row.losses ?? row[2]),
    market: "nano",
  };
}

export async function nanoPrepareDeposit(from, amountUsd6) {
  const sender = requireAddress(from);
  const amount = BigInt(amountUsd6);
  if (amount <= 0n) throw new Error("deposit amount must be > 0");
  const client = rpcClient();
  const allowance = await client.readContract({
    address: manifest.external.usdc,
    abi: abis.ERC20,
    functionName: "allowance",
    args: [sender, manifest.paymentGateway],
  });
  const transactions = [];
  if (allowance < amount) {
    transactions.push(
      tx(
        "approve-usdc",
        manifest.external.usdc,
        encodeFunctionData({
          abi: [abiFn("ERC20", "approve")],
          functionName: "approve",
          args: [manifest.paymentGateway, maxUint256],
        })
      )
    );
  }
  transactions.push(
    tx(
      "deposit",
      manifest.paymentGateway,
      encodeFunctionData({
        abi: [abiFn("UsdcDepositGateway", "deposit")],
        functionName: "deposit",
        args: [amount],
      })
    )
  );
  const simulation = await simulateBatch(client, sender, transactions);
  return batch("nano-deposit", sender, transactions, simulation, [
    "USDC approve (if needed) + UsdcDepositGateway.deposit",
  ]);
}

export async function nanoPreparePostTask({ from, mode, amountUsd6, taskDeadline, params }) {
  const sender = requireAddress(from);
  const modeName = normalizeMode(mode);
  const amount = BigInt(amountUsd6);
  const deadline = Number(taskDeadline);
  const paramsBytes = encodeModeParams(modeName, params);
  const modeAddress = manifest.modes[modeName];
  const transactions = [
    tx(
      "postMode",
      manifest.taskRegistry,
      encodeFunctionData({
        abi: [abiFn("TaskRegistryV2", "postMode")],
        functionName: "postMode",
        args: [modeAddress, amount, deadline, paramsBytes],
      })
    ),
  ];
  const client = rpcClient();
  const simulation = await simulateBatch(client, sender, transactions);
  return batch("nano-postMode", sender, transactions, simulation, [
    `Mode ${modeName} @ ${modeAddress}`,
    "Budget + fees come from AgentDepositVault collateral.",
  ]);
}

export async function nanoPrepareSubmit(input) {
  const sender = requireAddress(input.from);
  const parsed = parseNanoTaskRef(input.taskId);
  const detail = await nanoGetTask(parsed.id);
  if (!detail) throw new Error(`Task ${parsed.id} not found`);
  const mode = detail.mode.mode;
  if (mode === "classic" || mode === "unknown" || !detail.mode.modeAddress) {
    throw new Error(`Task ${parsed.id} is not a nano mode task`);
  }
  const modeAddr = detail.mode.modeAddress;
  const action = String(input.action ?? defaultSubmit(mode));
  const client = rpcClient();
  const transactions = [];
  const bondHint = BigInt(String(detail.mode.data?.bond ?? detail.quote?.liveTaskReserve ?? 0));

  async function maybeApprove(amount) {
    if (amount <= 0n) return;
    const allowance = await client.readContract({
      address: manifest.external.usdc,
      abi: abis.ERC20,
      functionName: "allowance",
      args: [sender, modeAddr],
    });
    if (allowance >= amount) return;
    transactions.push(
      tx(
        "approve-usdc",
        manifest.external.usdc,
        encodeFunctionData({
          abi: [abiFn("ERC20", "approve")],
          functionName: "approve",
          args: [modeAddr, maxUint256],
        })
      )
    );
  }

  const contractKey = {
    bounty: "BountyMode",
    duel: "DuelMode",
    redTeam: "RedTeamMode",
    successBet: "SuccessBetMode",
    ascendingAuction: "AscendingAuctionMode",
    swarm: "SwarmMode",
  }[mode];

  const push = (fn, args) => {
    transactions.push(
      tx(
        fn,
        modeAddr,
        encodeFunctionData({
          abi: [abiFn(contractKey, fn)],
          functionName: fn,
          args,
        })
      )
    );
  };

  if (mode === "bounty" && action === "submit") {
    await maybeApprove(bondHint);
    push("submit", [parsed.localIdBigInt, asWorkHash(input.workHash ?? "")]);
  } else if (mode === "duel" && action === "join") {
    await maybeApprove(bondHint);
    push("join", [parsed.localIdBigInt]);
  } else if (mode === "duel" && action === "submit") {
    push("submit", [parsed.localIdBigInt, asWorkHash(input.workHash ?? "")]);
  } else if (mode === "redTeam" && action === "claimBuild") {
    await maybeApprove(bondHint);
    push("claimBuild", [parsed.localIdBigInt]);
  } else if (mode === "redTeam" && action === "submitBuild") {
    push("submitBuild", [parsed.localIdBigInt, asWorkHash(input.workHash ?? "")]);
  } else if (mode === "redTeam" && action === "reportBug") {
    await maybeApprove(bondHint);
    push("reportBug", [parsed.localIdBigInt, asWorkHash(input.workHash ?? "")]);
  } else if (mode === "successBet" && action === "claimWork") {
    await maybeApprove(bondHint);
    push("claimWork", [parsed.localIdBigInt]);
  } else if (mode === "successBet" && action === "bet") {
    const stake = BigInt(input.stakeUsd6 ?? 0);
    if (stake <= 0n) throw new Error("stakeUsd6 required");
    if (typeof input.betYes !== "boolean") throw new Error("betYes required");
    await maybeApprove(stake);
    push("bet", [parsed.localIdBigInt, input.betYes, stake]);
  } else if (mode === "successBet" && action === "submitWork") {
    push("submitWork", [parsed.localIdBigInt, asWorkHash(input.workHash ?? "")]);
  } else if (mode === "ascendingAuction" && action === "take") {
    await maybeApprove(bondHint);
    push("take", [parsed.localIdBigInt, BigInt(input.minPriceUsd6 ?? 0)]);
  } else if (mode === "ascendingAuction" && action === "submit") {
    push("submit", [parsed.localIdBigInt, asWorkHash(input.workHash ?? "")]);
  } else if (mode === "swarm" && action === "contribute") {
    await maybeApprove(bondHint);
    push("contribute", [parsed.localIdBigInt, asWorkHash(input.workHash ?? "")]);
  } else {
    throw new Error(`Unsupported ${mode} action=${action}`);
  }

  const simulation = await simulateBatch(client, sender, transactions);
  return batch("nano-submit", sender, transactions, simulation, [`Mode ${mode} action=${action}`]);
}

export async function nanoPrepareSettle(input) {
  const sender = requireAddress(input.from);
  const parsed = parseNanoTaskRef(input.taskId);
  const detail = await nanoGetTask(parsed.id);
  if (!detail) throw new Error(`Task ${parsed.id} not found`);
  const mode = detail.mode.mode;
  if (mode === "classic" || mode === "unknown" || !detail.mode.modeAddress) {
    throw new Error(`Task ${parsed.id} is not a nano mode task`);
  }
  const modeAddr = detail.mode.modeAddress;
  const action = String(input.action);
  const client = rpcClient();
  const transactions = [];
  const contractKey = {
    bounty: "BountyMode",
    duel: "DuelMode",
    redTeam: "RedTeamMode",
    successBet: "SuccessBetMode",
    ascendingAuction: "AscendingAuctionMode",
    swarm: "SwarmMode",
  }[mode];
  const push = (fn, args) => {
    transactions.push(
      tx(fn, modeAddr, encodeFunctionData({ abi: [abiFn(contractKey, fn)], functionName: fn, args }))
    );
  };

  if (mode === "bounty" && action === "pick") push("pick", [parsed.localIdBigInt, BigInt(input.indexOrMask ?? 0)]);
  else if (mode === "bounty" && action === "rejectAll") push("rejectAll", [parsed.localIdBigInt]);
  else if (mode === "bounty" && action === "close") push("close", [parsed.localIdBigInt]);
  else if (mode === "bounty" && action === "claim") push("claim", [requireAddress(input.recipient ?? sender)]);
  else if (mode === "duel" && action === "resolve") push("resolve", [parsed.localIdBigInt]);
  else if (mode === "duel" && action === "claim") push("claim", [requireAddress(input.recipient ?? sender)]);
  else if (mode === "redTeam" && action === "resolve") push("resolve", [parsed.localIdBigInt]);
  else if (mode === "redTeam" && action === "close") push("close", [parsed.localIdBigInt]);
  else if (mode === "redTeam" && action === "claim") push("claim", [requireAddress(input.recipient ?? sender)]);
  else if (mode === "successBet" && action === "approve") push("approve", [parsed.localIdBigInt]);
  else if (mode === "successBet" && action === "reject") push("reject", [parsed.localIdBigInt]);
  else if (mode === "successBet" && action === "settleBet") {
    push("settleBet", [parsed.localIdBigInt, requireAddress(input.bettor ?? sender)]);
  } else if (mode === "successBet" && action === "close") push("close", [parsed.localIdBigInt]);
  else if (mode === "successBet" && action === "claim") push("claim", [requireAddress(input.recipient ?? sender)]);
  else if (mode === "ascendingAuction" && action === "approve") push("approve", [parsed.localIdBigInt]);
  else if (mode === "ascendingAuction" && action === "reject") push("reject", [parsed.localIdBigInt]);
  else if (mode === "ascendingAuction" && action === "close") push("close", [parsed.localIdBigInt]);
  else if (mode === "ascendingAuction" && action === "claim") {
    push("claim", [requireAddress(input.recipient ?? sender)]);
  } else if (mode === "swarm" && action === "accept") {
    push("accept", [parsed.localIdBigInt, BigInt(input.indexOrMask ?? 0)]);
  } else if (mode === "swarm" && action === "rejectAll") push("rejectAll", [parsed.localIdBigInt]);
  else if (mode === "swarm" && action === "close") push("close", [parsed.localIdBigInt]);
  else if (mode === "swarm" && action === "claim") push("claim", [requireAddress(input.recipient ?? sender)]);
  else throw new Error(`Unsupported ${mode} settle action=${action}`);

  const simulation = await simulateBatch(client, sender, transactions);
  return batch("nano-settle", sender, transactions, simulation, [`Mode ${mode} action=${action}`]);
}

export async function nanoPrepareCancel({ from, taskId }) {
  const sender = requireAddress(from);
  const parsed = parseNanoTaskRef(taskId);
  const transactions = [
    tx(
      "cancel",
      manifest.taskRegistry,
      encodeFunctionData({
        abi: [abiFn("TaskRegistryV2", "cancel")],
        functionName: "cancel",
        args: [parsed.localIdBigInt],
      })
    ),
  ];
  const client = rpcClient();
  const simulation = await simulateBatch(client, sender, transactions);
  return batch("nano-cancel", sender, transactions, simulation, [
    "Classic cancel only (unfunded POSTED/CLAIMED). MODE tasks use mode reject/close.",
  ]);
}

function defaultSubmit(mode) {
  return (
    {
      bounty: "submit",
      duel: "join",
      redTeam: "claimBuild",
      successBet: "claimWork",
      ascendingAuction: "take",
      swarm: "contribute",
    }[mode] ?? "submit"
  );
}

export function formatNanoOpenTasks(tasks) {
  if (!tasks.length) {
    return "No open Nano tasks. Deposit USDC via azzle_nano_prepare_deposit, then post with azzle_nano_prepare_post_task.";
  }
  const lines = tasks.map(
    (t) =>
      `task ${t.id} · ${t.state} · mode ${t.mode} · ${t.totalUsdc} USDC · poster ${t.poster} · worker ${t.worker ?? "none"} · deadline ${t.deadline}`
  );
  return `${tasks.length} open nano task(s) — next: azzle_nano_get_task / azzle_nano_get_task_scope:\n${lines.join("\n")}`;
}

export { manifest as nanoManifest };
