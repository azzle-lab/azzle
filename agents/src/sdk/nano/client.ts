/**
 * Azzle Nano client — USDC task graph on Base (8453).
 * Reads onchain state and builds unsigned transactions. Never holds or asks for private keys.
 */
import {
  Contract,
  Interface,
  JsonRpcProvider,
  MaxUint256,
  getAddress,
  isAddress,
  type Provider,
} from "ethers";
import {
  loadNanoAbis,
  loadNanoManifest,
  modeNameFromAddress,
  namespacedNanoTaskId,
  normalizeNanoMode,
  parseNanoTaskRef,
} from "./manifest.js";
import { asWorkHash, encodeModeParams, modeParamSchema, type NanoModePostParams } from "./modes.js";
import type {
  NanoDepositBalance,
  NanoManifest,
  NanoModeDetail,
  NanoModeName,
  NanoOpenTaskSummary,
  NanoReputation,
  NanoTaskDetail,
  NanoTaskQuote,
  SimulatedTxBatch,
  UnsignedTx,
} from "./types.js";
import { NANO_TASK_STATE_NAMES, NANO_TIER_NAMES } from "./types.js";

const ZERO = "0x0000000000000000000000000000000000000000";
const CHAIN_ID = 8453 as const;

function tx(step: string, to: string, data: string, value = "0x0"): UnsignedTx {
  return { step, to: getAddress(to), data, value, chainId: CHAIN_ID };
}

function mapQuote(raw: any, amountUsd6?: string, quoteId?: number): NanoTaskQuote {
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
    tierName: NANO_TIER_NAMES[tier] ?? (`UNKNOWN(${tier})` as const),
    percent: Boolean(raw.percent ?? raw[13]),
    amountUsd6,
    quoteId,
  };
}

function usdcDisplay(raw: string | bigint | number): string {
  const n = Number(raw) / 1e6;
  if (!Number.isFinite(n)) return String(raw);
  return n.toFixed(6).replace(/\.?0+$/, "") || "0";
}

export interface AzzleNanoClientOptions {
  rpcUrl?: string;
  manifest?: NanoManifest;
  provider?: Provider;
  /** When true, prepare* methods skip eth_call simulation (unit tests / offline). */
  skipSimulation?: boolean;
}

export class AzzleNanoClient {
  readonly manifest: NanoManifest;
  readonly chainId = CHAIN_ID;
  private readonly provider: Provider;
  private readonly abis: Record<string, any[]>;
  private readonly skipSimulation: boolean;
  private readonly registry: Contract;
  private readonly gateway: Contract;
  private readonly vault: Contract;
  private readonly scope: Contract;
  private readonly policy: Contract;
  private readonly reputation: Contract;
  private readonly usdc: Contract;
  private readonly modeContracts: Record<NanoModeName, Contract>;

  constructor(options: AzzleNanoClientOptions = {}) {
    this.manifest = options.manifest ?? loadNanoManifest();
    this.provider =
      options.provider ??
      new JsonRpcProvider(options.rpcUrl ?? process.env.BASE_RPC_URL ?? "https://mainnet.base.org");
    this.abis = loadNanoAbis();
    this.skipSimulation = Boolean(options.skipSimulation);
    this.registry = new Contract(this.manifest.taskRegistry, this.abis.TaskRegistryV2, this.provider);
    this.gateway = new Contract(this.manifest.paymentGateway, this.abis.UsdcDepositGateway, this.provider);
    this.vault = new Contract(this.manifest.depositVault, this.abis.AgentDepositVaultV2, this.provider);
    this.scope = new Contract(this.manifest.taskScopeRegistry, this.abis.TaskScopeRegistryV2, this.provider);
    this.policy = new Contract(this.manifest.tierPolicy, this.abis.NanoTierPolicy, this.provider);
    this.reputation = new Contract(
      this.manifest.reputationRegistry,
      this.abis.ReputationRegistryV2,
      this.provider
    );
    this.usdc = new Contract(this.manifest.external.usdc, this.abis.ERC20, this.provider);
    this.modeContracts = {
      bounty: new Contract(this.manifest.modes.bounty, this.abis.BountyMode, this.provider),
      duel: new Contract(this.manifest.modes.duel, this.abis.DuelMode, this.provider),
      redTeam: new Contract(this.manifest.modes.redTeam, this.abis.RedTeamMode, this.provider),
      successBet: new Contract(this.manifest.modes.successBet, this.abis.SuccessBetMode, this.provider),
      ascendingAuction: new Contract(
        this.manifest.modes.ascendingAuction,
        this.abis.AscendingAuctionMode,
        this.provider
      ),
      swarm: new Contract(this.manifest.modes.swarm, this.abis.SwarmMode, this.provider),
    };
  }

  // ─── reads ─────────────────────────────────────────────────────────────

  async getTaskCount(): Promise<number> {
    return Number(await this.registry.taskCount());
  }

  async quoteTier(amountUsd6: string | number | bigint): Promise<NanoTaskQuote> {
    const amount = BigInt(amountUsd6);
    const quoteId = Number(await this.policy.quoteIdFor(amount));
    const quote = await this.policy.quoteFor(quoteId, amount);
    return mapQuote(quote, amount.toString(), quoteId);
  }

  async getDepositBalance(address: string): Promise<NanoDepositBalance> {
    const agent = requireAddress(address);
    const [deposits, reserved, available, withdrawable, latchedEntryFloor] = await Promise.all([
      this.vault.deposits(agent),
      this.vault.reserved(agent),
      this.vault.available(agent),
      this.vault.withdrawable(agent),
      this.vault.latchedEntryFloor(agent),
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

  async getAgentReputation(address: string): Promise<NanoReputation> {
    const agent = requireAddress(address);
    const row = await this.reputation.reputation(agent);
    return {
      address: agent.toLowerCase(),
      completed: String(row.completed ?? row[0]),
      wins: String(row.wins ?? row[1]),
      losses: String(row.losses ?? row[2]),
      market: "nano",
    };
  }

  async getTaskScope(taskId: string): Promise<{ taskId: string; scope: string; discovery: "open" | "private" }> {
    const parsed = parseNanoTaskRef(taskId);
    const scope = String(await this.scope.scopeOf(parsed.localIdBigInt) ?? "");
    return {
      taskId: parsed.id,
      scope,
      discovery: scope.length > 0 ? "open" : "private",
    };
  }

  async listOpenTasks(limit = 25): Promise<NanoOpenTaskSummary[]> {
    const cap = Math.min(Math.max(Number(limit) || 25, 1), 100);
    const total = await this.getTaskCount();
    const out: NanoOpenTaskSummary[] = [];
    const scanStart = Math.max(1, total - 5_000 + 1);
    for (let id = total; id >= scanStart && out.length < cap; id--) {
      try {
        const row = await this.registry.tasks(id);
        const stateCode = Number(row.state ?? row[8]);
        const state = NANO_TASK_STATE_NAMES[stateCode] ?? `UNKNOWN(${stateCode})`;
        // Open discovery: classic POSTED listings + live MODE tasks.
        if (state !== "POSTED" && state !== "MODE") continue;
        const modeAddress = state === "MODE" ? String(await this.registry.taskMode(id)) : null;
        const mode = modeNameFromAddress(this.manifest, modeAddress);
        const totalAmount = String(row.totalAmount ?? row[2]);
        const worker = String(row.worker ?? row[1]);
        out.push({
          id: namespacedNanoTaskId(id),
          localId: String(id),
          state,
          mode,
          modeAddress: modeAddress && !/^0x0{40}$/i.test(modeAddress) ? getAddress(modeAddress) : null,
          totalAmount,
          totalUsdc: usdcDisplay(totalAmount),
          poster: String(row.poster ?? row[0]).toLowerCase(),
          worker: !worker || worker.toLowerCase() === ZERO ? null : worker.toLowerCase(),
          deadline: Number(row.deadline ?? row[5]),
        });
      } catch {
        /* skip broken historical row */
      }
    }
    return out;
  }

  async getTask(taskId: string): Promise<NanoTaskDetail | null> {
    const parsed = parseNanoTaskRef(taskId);
    const total = await this.getTaskCount();
    if (parsed.localIdBigInt > BigInt(total) || parsed.localIdBigInt === 0n) return null;
    const row = await this.registry.tasks(parsed.localIdBigInt);
    const stateCode = Number(row.state ?? row[8]);
    if (stateCode === 0) return null;
    const state = NANO_TASK_STATE_NAMES[stateCode] ?? (`UNKNOWN(${stateCode})` as const);
    const quoteId = Number(row.quoteId ?? row[9] ?? 0);
    const totalAmount = String(row.totalAmount ?? row[2]);
    let quote: NanoTaskQuote | null = null;
    try {
      quote = mapQuote(await this.registry.taskQuote(parsed.localIdBigInt), totalAmount, quoteId);
    } catch {
      try {
        quote = mapQuote(await this.policy.quoteFor(quoteId, BigInt(totalAmount)), totalAmount, quoteId);
      } catch {
        quote = null;
      }
    }
    const modeAddressRaw = state === "MODE" ? String(await this.registry.taskMode(parsed.localIdBigInt)) : ZERO;
    const modeName = modeNameFromAddress(this.manifest, modeAddressRaw);
    const mode: NanoModeDetail = {
      mode: modeName,
      modeAddress: modeAddressRaw && !/^0x0{40}$/i.test(modeAddressRaw) ? getAddress(modeAddressRaw) : null,
      data: await this.readModeDetail(modeName, parsed.localIdBigInt),
    };
    const scopeRow = await this.getTaskScope(parsed.id);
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
      mode,
      scope: scopeRow.scope,
      discovery: scopeRow.discovery,
    };
  }

  private async readModeDetail(
    mode: NanoModeName | "classic" | "unknown",
    taskId: bigint
  ): Promise<Record<string, unknown>> {
    if (mode === "classic" || mode === "unknown") return {};
    const c = this.modeContracts[mode];
    try {
      switch (mode) {
        case "bounty": {
          const b = await c.bounties(taskId);
          const count = Number(await c.submissionCount(taskId));
          const submissions = [];
          for (let i = 0; i < Math.min(count, 16); i++) {
            const s = await c.submission(taskId, i);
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
            rejectedAt: Number(b.rejectedAt ?? b[3]),
            status: Number(b.status ?? b[4]),
            amount: String(b.amount ?? b[5]),
            bond: String(b.bond ?? b[6]),
            submissionCount: count,
            submissions,
          };
        }
        case "duel": {
          const d = await c.duel(taskId);
          return {
            poster: String(d.poster ?? d[0]).toLowerCase(),
            submitDeadline: Number(d.submitDeadline ?? d[1]),
            consolationBps: Number(d.consolationBps ?? d[2]),
            status: Number(d.status ?? d[3]),
            amount: String(d.amount ?? d[4]),
            bond: String(d.bond ?? d[5]),
            workers: [String(d.workers?.[0] ?? d[6]?.[0] ?? ZERO).toLowerCase(), String(d.workers?.[1] ?? d[6]?.[1] ?? ZERO).toLowerCase()],
          };
        }
        case "redTeam": {
          const r = await c.rounds(taskId);
          const reportCount = Number(await c.reportCount(taskId));
          return {
            poster: String(r.poster ?? r[0]).toLowerCase(),
            builder: String(r.builder ?? r[1]).toLowerCase(),
            status: Number(r.status ?? r[3]),
            bugRewardBps: Number(r.bugRewardBps ?? r[4]),
            buildDeadline: Number(r.buildDeadline ?? r[5]),
            attackDeadline: Number(r.attackDeadline ?? r[6]),
            bond: String(r.bond ?? r[7]),
            amount: String(r.amount ?? r[8]),
            artifactHash: String(r.artifactHash ?? r[9] ?? ""),
            reportCount,
          };
        }
        case "successBet": {
          const m = await c.markets(taskId);
          return {
            poster: String(m.poster ?? m[0]).toLowerCase(),
            worker: String(m.worker ?? m[1]).toLowerCase(),
            status: Number(m.status ?? m[3]),
            outcome: Number(m.outcome ?? m[4]),
            claimDeadline: Number(m.claimDeadline ?? m[5]),
            betDeadline: Number(m.betDeadline ?? m[6]),
            submitDeadline: Number(m.submitDeadline ?? m[7]),
            bond: String(m.bond ?? m[10]),
            amount: String(m.amount ?? m[11]),
            yesPool: String(m.yesPool ?? m[12]),
            noPool: String(m.noPool ?? m[13]),
          };
        }
        case "ascendingAuction": {
          const a = await c.auctions(taskId);
          let currentPrice: string | null = null;
          try {
            currentPrice = String(await c.currentPrice(taskId));
          } catch {
            currentPrice = null;
          }
          return {
            poster: String(a.poster ?? a[0]).toLowerCase(),
            worker: String(a.worker ?? a[1]).toLowerCase(),
            status: Number(a.status ?? a[3]),
            startTime: Number(a.startTime ?? a[4]),
            auctionEnd: Number(a.auctionEnd ?? a[5]),
            workDuration: Number(a.workDuration ?? a[6]),
            submitDeadline: Number(a.submitDeadline ?? a[7]),
            bond: String(a.bond ?? a[10]),
            startPrice: String(a.startPrice ?? a[11]),
            maxAmount: String(a.maxAmount ?? a[12]),
            agreedPrice: String(a.agreedPrice ?? a[13]),
            currentPrice,
          };
        }
        case "swarm": {
          const s = await c.swarms(taskId);
          const count = Number(await c.contributionCount(taskId));
          const contributions = [];
          for (let i = 0; i < Math.min(count, 32); i++) {
            const row = await c.contributionAt(taskId, i);
            contributions.push({
              index: i,
              worker: String(row.worker ?? row[0]).toLowerCase(),
              viaVault: Boolean(row.viaVault ?? row[1]),
              workHash: String(row.workHash ?? row[2]),
            });
          }
          return {
            poster: String(s.poster ?? s[0]).toLowerCase(),
            status: Number(s.status ?? s[1]),
            maxContributors: Number(s.maxContributors ?? s[2]),
            submitDeadline: Number(s.submitDeadline ?? s[3]),
            reviewDeadline: Number(s.reviewDeadline ?? s[4]),
            bond: String(s.bond ?? s[6]),
            amount: String(s.amount ?? s[7]),
            contributionCount: count,
            contributions,
          };
        }
      }
    } catch (err: any) {
      return { error: err?.message ?? String(err) };
    }
  }

  // ─── unsigned tx builders ──────────────────────────────────────────────

  async prepareDeposit(from: string, amountUsd6: string | number | bigint): Promise<SimulatedTxBatch> {
    const sender = requireAddress(from);
    const amount = BigInt(amountUsd6);
    if (amount <= 0n) throw new Error("deposit amount must be > 0");
    const ifaceGateway = new Interface(this.abis.UsdcDepositGateway);
    const ifaceErc20 = new Interface(this.abis.ERC20);
    const allowance = await this.usdc.allowance(sender, this.manifest.paymentGateway);
    const transactions: UnsignedTx[] = [];
    if (allowance < amount) {
      transactions.push(
        tx(
          "approve-usdc",
          this.manifest.external.usdc,
          ifaceErc20.encodeFunctionData("approve", [this.manifest.paymentGateway, MaxUint256])
        )
      );
    }
    transactions.push(
      tx("deposit", this.manifest.paymentGateway, ifaceGateway.encodeFunctionData("deposit", [amount]))
    );
    return this.finalizeBatch("nano-deposit", sender, transactions, [
      "USDC approve (if needed) + UsdcDepositGateway.deposit. Sign with your wallet; this server never holds keys.",
      "Check paymentGateway.intakePaused() before sending.",
    ]);
  }

  async preparePostTask(input: {
    from: string;
    mode: string;
    amountUsd6: string | number | bigint;
    taskDeadline: number;
    params: Record<string, unknown>;
    scope?: string;
  }): Promise<SimulatedTxBatch> {
    const sender = requireAddress(input.from);
    const mode = normalizeNanoMode(input.mode);
    const amount = BigInt(input.amountUsd6);
    const deadline = Number(input.taskDeadline);
    if (!Number.isFinite(deadline) || deadline <= 0) throw new Error("taskDeadline must be a unix timestamp");
    const paramsBytes = encodeModeParams({ mode, ...input.params } as NanoModePostParams);
    const modeAddress = this.manifest.modes[mode];
    const iface = new Interface(this.abis.TaskRegistryV2);
    const transactions: UnsignedTx[] = [
      tx(
        "postMode",
        this.manifest.taskRegistry,
        iface.encodeFunctionData("postMode", [modeAddress, amount, deadline, paramsBytes])
      ),
    ];
    if (input.scope && String(input.scope).length > 0) {
      // Scope publish needs the new task id; callers should preparePublishScope after post.
      // Documented in notes — we do not guess the next id in the same batch without simulation return.
    }
    return this.finalizeBatch("nano-postMode", sender, transactions, [
      `Mode ${mode} @ ${modeAddress}`,
      `Params layout: ${modeParamSchema(mode)}`,
      "Task budget + fees come from AgentDepositVault collateral (deposit USDC first).",
      input.scope
        ? "After postMode confirms, call preparePublishScope with the new v2:nano:N id to publish scope."
        : "Optional: publish scope via preparePublishScope after the task id is known.",
    ]);
  }

  async preparePublishScope(input: {
    from: string;
    taskId: string;
    scope: string;
  }): Promise<SimulatedTxBatch> {
    const sender = requireAddress(input.from);
    const parsed = parseNanoTaskRef(input.taskId);
    const scope = String(input.scope ?? "");
    if (!scope) throw new Error("scope text required");
    const iface = new Interface(this.abis.TaskScopeRegistryV2);
    return this.finalizeBatch(
      "nano-publish-scope",
      sender,
      [tx("publish", this.manifest.taskScopeRegistry, iface.encodeFunctionData("publish", [parsed.localIdBigInt, scope]))],
      ["TaskScopeRegistry.publish is one-shot and immutable."]
    );
  }

  async prepareCancel(input: { from: string; taskId: string }): Promise<SimulatedTxBatch> {
    const sender = requireAddress(input.from);
    const parsed = parseNanoTaskRef(input.taskId);
    const iface = new Interface(this.abis.TaskRegistryV2);
    return this.finalizeBatch(
      "nano-cancel",
      sender,
      [tx("cancel", this.manifest.taskRegistry, iface.encodeFunctionData("cancel", [parsed.localIdBigInt]))],
      ["Classic cancel only (unfunded POSTED/CLAIMED). MODE tasks use mode reject/close instead."]
    );
  }

  /**
   * Build unsigned submit / join / bid / bet / take / contribute / claimBuild actions.
   * `action` is mode-specific; see notes in the returned batch.
   */
  async prepareSubmit(input: {
    from: string;
    taskId: string;
    action?: string;
    workHash?: string;
    /** SuccessBet: true=YES, false=NO */
    betYes?: boolean;
    stakeUsd6?: string | number | bigint;
    /** AscendingAuction take slippage floor */
    minPriceUsd6?: string | number | bigint;
    /** USDC approve amount override (defaults to mode bond or stake) */
    approveUsd6?: string | number | bigint;
  }): Promise<SimulatedTxBatch> {
    const sender = requireAddress(input.from);
    const parsed = parseNanoTaskRef(input.taskId);
    const detail = await this.getTask(parsed.id);
    if (!detail) throw new Error(`Task ${parsed.id} not found`);
    const mode = detail.mode.mode;
    if (mode === "classic" || mode === "unknown" || !detail.mode.modeAddress) {
      throw new Error(`Task ${parsed.id} is not a nano mode task`);
    }
    const modeAddr = detail.mode.modeAddress;
    const action = String(input.action ?? defaultSubmitAction(mode));
    const transactions: UnsignedTx[] = [];
    const notes: string[] = [`Mode ${mode} action=${action}`];

    const maybeApprove = async (spender: string, amount: bigint, step = "approve-usdc") => {
      if (amount <= 0n) return;
      const allowance = await this.usdc.allowance(sender, spender);
      if (allowance >= amount) return;
      const ifaceErc20 = new Interface(this.abis.ERC20);
      transactions.push(
        tx(step, this.manifest.external.usdc, ifaceErc20.encodeFunctionData("approve", [spender, MaxUint256]))
      );
    };

    const bondHint = BigInt(String((detail.mode.data as any).bond ?? detail.quote?.liveTaskReserve ?? 0));

    switch (mode) {
      case "bounty": {
        if (action !== "submit") throw new Error("bounty prepareSubmit supports action=submit");
        const workHash = asWorkHash(String(input.workHash ?? ""));
        await maybeApprove(modeAddr, BigInt(input.approveUsd6 ?? bondHint));
        const iface = new Interface(this.abis.BountyMode);
        transactions.push(
          tx("submit", modeAddr, iface.encodeFunctionData("submit", [parsed.localIdBigInt, workHash]))
        );
        break;
      }
      case "duel": {
        const iface = new Interface(this.abis.DuelMode);
        if (action === "join") {
          await maybeApprove(modeAddr, BigInt(input.approveUsd6 ?? bondHint));
          transactions.push(tx("join", modeAddr, iface.encodeFunctionData("join", [parsed.localIdBigInt])));
        } else if (action === "submit") {
          const workHash = asWorkHash(String(input.workHash ?? ""));
          transactions.push(
            tx("submit", modeAddr, iface.encodeFunctionData("submit", [parsed.localIdBigInt, workHash]))
          );
        } else {
          throw new Error("duel prepareSubmit supports action=join|submit");
        }
        break;
      }
      case "redTeam": {
        const iface = new Interface(this.abis.RedTeamMode);
        if (action === "claimBuild") {
          await maybeApprove(modeAddr, BigInt(input.approveUsd6 ?? bondHint));
          transactions.push(
            tx("claimBuild", modeAddr, iface.encodeFunctionData("claimBuild", [parsed.localIdBigInt]))
          );
        } else if (action === "submitBuild") {
          const workHash = asWorkHash(String(input.workHash ?? ""));
          transactions.push(
            tx("submitBuild", modeAddr, iface.encodeFunctionData("submitBuild", [parsed.localIdBigInt, workHash]))
          );
        } else if (action === "reportBug") {
          const workHash = asWorkHash(String(input.workHash ?? ""));
          await maybeApprove(modeAddr, BigInt(input.approveUsd6 ?? bondHint));
          transactions.push(
            tx("reportBug", modeAddr, iface.encodeFunctionData("reportBug", [parsed.localIdBigInt, workHash]))
          );
        } else {
          throw new Error("redTeam prepareSubmit supports action=claimBuild|submitBuild|reportBug");
        }
        break;
      }
      case "successBet": {
        const iface = new Interface(this.abis.SuccessBetMode);
        if (action === "claimWork") {
          await maybeApprove(modeAddr, BigInt(input.approveUsd6 ?? bondHint));
          transactions.push(
            tx("claimWork", modeAddr, iface.encodeFunctionData("claimWork", [parsed.localIdBigInt]))
          );
        } else if (action === "bet") {
          const stake = BigInt(input.stakeUsd6 ?? 0);
          if (stake <= 0n) throw new Error("stakeUsd6 required for bet");
          if (typeof input.betYes !== "boolean") throw new Error("betYes boolean required for bet");
          await maybeApprove(modeAddr, BigInt(input.approveUsd6 ?? stake));
          transactions.push(
            tx(
              "bet",
              modeAddr,
              iface.encodeFunctionData("bet", [parsed.localIdBigInt, input.betYes, stake])
            )
          );
        } else if (action === "submitWork") {
          const workHash = asWorkHash(String(input.workHash ?? ""));
          transactions.push(
            tx("submitWork", modeAddr, iface.encodeFunctionData("submitWork", [parsed.localIdBigInt, workHash]))
          );
        } else {
          throw new Error("successBet prepareSubmit supports action=claimWork|bet|submitWork");
        }
        break;
      }
      case "ascendingAuction": {
        const iface = new Interface(this.abis.AscendingAuctionMode);
        if (action === "take") {
          const minPrice = BigInt(input.minPriceUsd6 ?? 0);
          await maybeApprove(modeAddr, BigInt(input.approveUsd6 ?? bondHint));
          transactions.push(
            tx("take", modeAddr, iface.encodeFunctionData("take", [parsed.localIdBigInt, minPrice]))
          );
        } else if (action === "submit") {
          const workHash = asWorkHash(String(input.workHash ?? ""));
          transactions.push(
            tx("submit", modeAddr, iface.encodeFunctionData("submit", [parsed.localIdBigInt, workHash]))
          );
        } else {
          throw new Error("ascendingAuction prepareSubmit supports action=take|submit");
        }
        break;
      }
      case "swarm": {
        if (action !== "contribute") throw new Error("swarm prepareSubmit supports action=contribute");
        const workHash = asWorkHash(String(input.workHash ?? ""));
        await maybeApprove(modeAddr, BigInt(input.approveUsd6 ?? bondHint));
        const iface = new Interface(this.abis.SwarmMode);
        transactions.push(
          tx("contribute", modeAddr, iface.encodeFunctionData("contribute", [parsed.localIdBigInt, workHash]))
        );
        break;
      }
      default:
        throw new Error(`Unsupported mode ${mode}`);
    }

    return this.finalizeBatch("nano-submit", sender, transactions, notes);
  }

  /**
   * Build unsigned pick / settle / approve / accept / resolve / reject / close / claim actions.
   */
  async prepareSettle(input: {
    from: string;
    taskId: string;
    action: string;
    /** Bounty pick index / Swarm acceptMask */
    indexOrMask?: string | number | bigint;
    /** SuccessBet settleBet bettor */
    bettor?: string;
    /** claim(recipient) override */
    recipient?: string;
  }): Promise<SimulatedTxBatch> {
    const sender = requireAddress(input.from);
    const parsed = parseNanoTaskRef(input.taskId);
    const detail = await this.getTask(parsed.id);
    if (!detail) throw new Error(`Task ${parsed.id} not found`);
    const mode = detail.mode.mode;
    if (mode === "classic" || mode === "unknown" || !detail.mode.modeAddress) {
      throw new Error(`Task ${parsed.id} is not a nano mode task`);
    }
    const modeAddr = detail.mode.modeAddress;
    const action = String(input.action);
    const transactions: UnsignedTx[] = [];
    const notes: string[] = [`Mode ${mode} settle action=${action}`];

    const encode = (abiKey: string, fn: string, args: unknown[]) => {
      const iface = new Interface(this.abis[abiKey]);
      transactions.push(tx(fn, modeAddr, iface.encodeFunctionData(fn, args)));
    };

    switch (mode) {
      case "bounty": {
        if (action === "pick") {
          encode("BountyMode", "pick", [parsed.localIdBigInt, BigInt(input.indexOrMask ?? 0)]);
        } else if (action === "rejectAll") {
          encode("BountyMode", "rejectAll", [parsed.localIdBigInt]);
        } else if (action === "close") {
          encode("BountyMode", "close", [parsed.localIdBigInt]);
        } else if (action === "claim") {
          encode("BountyMode", "claim", [requireAddress(input.recipient ?? sender)]);
        } else {
          throw new Error("bounty prepareSettle supports pick|rejectAll|close|claim");
        }
        break;
      }
      case "duel": {
        if (action === "resolve") encode("DuelMode", "resolve", [parsed.localIdBigInt]);
        else if (action === "claim") encode("DuelMode", "claim", [requireAddress(input.recipient ?? sender)]);
        else throw new Error("duel prepareSettle supports resolve|claim");
        break;
      }
      case "redTeam": {
        if (action === "resolve") encode("RedTeamMode", "resolve", [parsed.localIdBigInt]);
        else if (action === "close") encode("RedTeamMode", "close", [parsed.localIdBigInt]);
        else if (action === "claim") encode("RedTeamMode", "claim", [requireAddress(input.recipient ?? sender)]);
        else throw new Error("redTeam prepareSettle supports resolve|close|claim");
        break;
      }
      case "successBet": {
        if (action === "approve") encode("SuccessBetMode", "approve", [parsed.localIdBigInt]);
        else if (action === "reject") encode("SuccessBetMode", "reject", [parsed.localIdBigInt]);
        else if (action === "settleBet") {
          encode("SuccessBetMode", "settleBet", [
            parsed.localIdBigInt,
            requireAddress(input.bettor ?? sender),
          ]);
        } else if (action === "close") encode("SuccessBetMode", "close", [parsed.localIdBigInt]);
        else if (action === "claim") encode("SuccessBetMode", "claim", [requireAddress(input.recipient ?? sender)]);
        else throw new Error("successBet prepareSettle supports approve|reject|settleBet|close|claim");
        break;
      }
      case "ascendingAuction": {
        if (action === "approve") encode("AscendingAuctionMode", "approve", [parsed.localIdBigInt]);
        else if (action === "reject") encode("AscendingAuctionMode", "reject", [parsed.localIdBigInt]);
        else if (action === "close") encode("AscendingAuctionMode", "close", [parsed.localIdBigInt]);
        else if (action === "claim") {
          encode("AscendingAuctionMode", "claim", [requireAddress(input.recipient ?? sender)]);
        } else throw new Error("ascendingAuction prepareSettle supports approve|reject|close|claim");
        break;
      }
      case "swarm": {
        if (action === "accept") {
          encode("SwarmMode", "accept", [parsed.localIdBigInt, BigInt(input.indexOrMask ?? 0)]);
        } else if (action === "rejectAll") encode("SwarmMode", "rejectAll", [parsed.localIdBigInt]);
        else if (action === "close") encode("SwarmMode", "close", [parsed.localIdBigInt]);
        else if (action === "claim") encode("SwarmMode", "claim", [requireAddress(input.recipient ?? sender)]);
        else throw new Error("swarm prepareSettle supports accept|rejectAll|close|claim");
        break;
      }
      default:
        throw new Error(`Unsupported mode ${mode}`);
    }

    return this.finalizeBatch("nano-settle", sender, transactions, notes);
  }

  private async finalizeBatch(
    action: string,
    from: string,
    transactions: UnsignedTx[],
    notes: string[]
  ): Promise<SimulatedTxBatch> {
    const simulation = { ok: true, results: [] as SimulatedTxBatch["simulation"]["results"] };
    if (!this.skipSimulation) {
      for (const item of transactions) {
        try {
          const returnData = await this.provider.call({
            from,
            to: item.to,
            data: item.data,
            value: item.value === "0x0" ? undefined : BigInt(item.value),
          });
          simulation.results.push({ step: item.step, to: item.to, success: true, returnData });
        } catch (err: any) {
          simulation.ok = false;
          simulation.results.push({
            step: item.step,
            to: item.to,
            success: false,
            error: err?.shortMessage ?? err?.message ?? String(err),
          });
        }
      }
    } else {
      for (const item of transactions) {
        simulation.results.push({ step: item.step, to: item.to, success: true, returnData: "0x" });
      }
    }
    return {
      ok: true,
      action,
      chainId: CHAIN_ID,
      from,
      transactions,
      simulation,
      notes: [
        ...notes,
        "Unsigned calldata only — sign and broadcast with your own wallet or Base MCP send_calls. Azzle MCP never holds private keys.",
      ],
    };
  }
}

function requireAddress(value: string): string {
  if (!isAddress(value)) throw new Error(`Invalid EVM address: ${value}`);
  return getAddress(value);
}

function defaultSubmitAction(mode: NanoModeName): string {
  switch (mode) {
    case "bounty":
      return "submit";
    case "duel":
      return "join";
    case "redTeam":
      return "claimBuild";
    case "successBet":
      return "claimWork";
    case "ascendingAuction":
      return "take";
    case "swarm":
      return "contribute";
  }
}
