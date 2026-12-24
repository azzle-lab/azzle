/**
 * Azzle Nano UI — EIP-1193 wallet + Base RPC reads/writes with eth_call simulation.
 */
import {
  createPublicClient,
  createWalletClient,
  custom,
  encodeAbiParameters,
  encodeFunctionData,
  decodeErrorResult,
  formatUnits,
  http,
  keccak256,
  parseUnits,
  stringToHex,
  fallback,
} from "viem";
import { base } from "viem/chains";

const ERC20_ABI = [
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ type: "bool" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint8" }],
  },
];

const TIER_NAMES = ["NANO", "MICRO", "STANDARD"];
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

const MODE_META = {
  BountyMode: {
    key: "Bounty",
    label: "Bounty",
    blurb: "Workers submit; poster picks a winner.",
    params: ["submitDeadline", "pickDeadline"],
  },
  DuelMode: {
    key: "Duel",
    label: "Duel",
    blurb: "Two workers join and submit; jury or refund path.",
    params: ["submitDeadline"],
  },
  RedTeamMode: {
    key: "RedTeam",
    label: "Red Team",
    blurb: "Builder delivers; attackers may report bugs.",
    params: ["buildDeadline", "attackDeadline", "bugRewardBps"],
  },
  SuccessBetMode: {
    key: "SuccessBet",
    label: "Success Bet",
    blurb: "Worker delivers; others bet YES or NO.",
    params: ["claimDeadline", "betDeadline", "submitDeadline"],
  },
  AscendingAuctionMode: {
    key: "AscendingAuction",
    label: "Ascending Auction",
    blurb: "Price rises from start to max until taken.",
    params: ["startPrice", "auctionEnd", "workDuration"],
  },
  SwarmMode: {
    key: "Swarm",
    label: "Swarm",
    blurb: "Many contributors; poster accepts a bitmask.",
    params: ["submitDeadline", "reviewDeadline", "maxContributors"],
  },
};

function shortAddr(addr) {
  if (!addr) return "—";
  const a = String(addr);
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

function formatUsdc(raw, digits = 6) {
  const n = Number(formatUnits(BigInt(raw ?? 0n), 6));
  if (!Number.isFinite(n)) return "0";
  if (n === 0) return "0";
  if (n < 0.0001) return n.toFixed(6);
  if (n < 1) return n.toFixed(Math.min(6, digits + 2));
  return n.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function parseUsdcInput(value) {
  const text = String(value ?? "").trim();
  if (!text) throw new Error("Enter a USDC amount");
  return parseUnits(text, 6);
}

function humanError(err) {
  const raw =
    err?.shortMessage ||
    err?.details ||
    err?.cause?.shortMessage ||
    err?.cause?.message ||
    err?.message ||
    String(err || "unknown error");
  const text = String(raw);
  if (/4001|user rejected|denied|rejected/i.test(text) || err?.code === 4001) {
    return "Wallet rejected the request.";
  }
  if (/intakePaused|intake paused/i.test(text)) {
    return "USDC intake is paused onchain. Deposits are unavailable until governance unpauses the gateway.";
  }
  if (/insufficient|exceeds balance/i.test(text)) return "Insufficient balance.";
  if (/Incorrect chain|chain mismatch|wallet_switchEthereumChain/i.test(text)) {
    return "Switch your wallet to Base (8453).";
  }
  const m = text.match(/reverted with reason string ['"]([^'"]+)['"]/i);
  if (m) return m[1];
  const custom = text.match(/Execution reverted(?: with reason)?:?\s*(.+)$/i);
  if (custom) return custom[1].slice(0, 180);
  return text.replace(/^Error:\s*/i, "").slice(0, 220);
}

function getInjectedProvider() {
  const eth = window.ethereum;
  if (!eth) return null;
  if (Array.isArray(eth.providers) && eth.providers.length) {
    return (
      eth.providers.find((row) => row.isMetaMask && !row.isBraveWallet) ||
      eth.providers.find((row) => row.isCoinbaseWallet) ||
      eth.providers[0]
    );
  }
  return eth;
}

async function getSiteProvider() {
  if (typeof window.azzleGetEthereumProvider === "function") {
    try {
      const provider = await window.azzleGetEthereumProvider();
      if (provider) return provider;
    } catch {
      /* fall through to an injected wallet */
    }
  }
  return getInjectedProvider();
}

function siteWalletAddress() {
  const address = window.azzleWalletMeta?.address;
  return address ? String(address) : null;
}

function requestSiteLogin() {
  const button = document.querySelector(".rd-wallet-btn");
  if (!button || button.classList.contains("rd-wallet-btn--on")) return false;
  button.click();
  return true;
}

function waitForSiteWallet(timeoutMs = 8000) {
  if (window.azzleWalletMeta) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      window.removeEventListener("azzle-poster-ready", finish);
      clearTimeout(timer);
      resolve();
    };
    window.addEventListener("azzle-poster-ready", finish);
    const timer = setTimeout(finish, timeoutMs);
  });
}

async function loadJson(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to load ${url}`);
  return res.json();
}

function encodeModeParams(modeKey, fields, nowSec) {
  const hours = (h) => BigInt(nowSec + Math.floor(Number(h) * 3600));
  if (modeKey === "Bounty") {
    return encodeAbiParameters(
      [{ type: "uint64" }, { type: "uint64" }],
      [hours(fields.submitHours ?? 24), hours(fields.pickHours ?? 48)]
    );
  }
  if (modeKey === "Duel") {
    return encodeAbiParameters([{ type: "uint64" }], [hours(fields.submitHours ?? 24)]);
  }
  if (modeKey === "RedTeam") {
    return encodeAbiParameters(
      [{ type: "uint64" }, { type: "uint64" }, { type: "uint16" }],
      [
        hours(fields.buildHours ?? 12),
        hours(fields.attackHours ?? 24),
        Number(fields.bugRewardBps ?? 5000),
      ]
    );
  }
  if (modeKey === "SuccessBet") {
    return encodeAbiParameters(
      [{ type: "uint64" }, { type: "uint64" }, { type: "uint64" }],
      [
        hours(fields.claimHours ?? 6),
        hours(fields.betHours ?? 12),
        hours(fields.submitHours ?? 24),
      ]
    );
  }
  if (modeKey === "AscendingAuction") {
    return encodeAbiParameters(
      [{ type: "uint128" }, { type: "uint64" }, { type: "uint64" }],
      [
        parseUsdcInput(fields.startPrice ?? "0.0001"),
        hours(fields.auctionHours ?? 12),
        BigInt(Math.floor(Number(fields.workHours ?? 12) * 3600)),
      ]
    );
  }
  if (modeKey === "Swarm") {
    return encodeAbiParameters(
      [{ type: "uint64" }, { type: "uint64" }, { type: "uint8" }],
      [
        hours(fields.submitHours ?? 24),
        hours(fields.reviewHours ?? 48),
        Number(fields.maxContributors ?? 8),
      ]
    );
  }
  throw new Error(`Unknown mode ${modeKey}`);
}

function quoteRows(q) {
  // quoteFor returns resolved USDC6 amounts even when the tier template is percent-based.
  const percent = Boolean(q.percent);
  const tier = TIER_NAMES[Number(q.tier)] || `TIER ${q.tier}`;
  const fmt = (v) => `${formatUsdc(v)} USDC`;
  return {
    tier,
    percent,
    rows: [
      ["Entry deposit", fmt(q.entryDeposit)],
      ["Live-task reserve", fmt(q.liveTaskReserve)],
      ["Access fee", fmt(q.accessFee)],
      ["Dispute fee", fmt(q.disputeFee)],
      ["Bond slot", fmt(q.assignmentReserve)],
      ["Appeal bond", fmt(q.appealBond)],
      ["Min runner bond", fmt(q.minRunnerBond)],
    ],
  };
}

export async function bootNano() {
  const page = document.body?.dataset?.nanoPage || "hub";
  const [addresses, abis] = await Promise.all([
    loadJson("/nano/addresses.json"),
    loadJson("/nano/abis.json"),
  ]);

  const contracts = addresses.contracts;
  const usdc = addresses.external.USDC;
  const rpc = createPublicClient({
    chain: base,
    transport: fallback(addresses.rpcUrls.map((url) => http(url, { timeout: 20_000 }))),
  });

  const abi = {
    registry: abis.TaskRegistryV2,
    vault: abis.AgentDepositVaultV2,
    gateway: abis.UsdcDepositGateway,
    scope: abis.TaskScopeRegistryV2,
    policy: abis.NanoTierPolicy,
    usdc: ERC20_ABI,
    modes: {
      BountyMode: abis.BountyMode,
      DuelMode: abis.DuelMode,
      RedTeamMode: abis.RedTeamMode,
      SuccessBetMode: abis.SuccessBetMode,
      AscendingAuctionMode: abis.AscendingAuctionMode,
      SwarmMode: abis.SwarmMode,
    },
  };

  const modeAddrByKey = Object.fromEntries(
    Object.entries(MODE_META).map(([contractName, meta]) => [
      meta.key,
      contracts[contractName],
    ])
  );
  const modeKeyByAddr = Object.fromEntries(
    Object.entries(modeAddrByKey).map(([k, v]) => [String(v).toLowerCase(), k])
  );

  let account = null;
  let walletClient = null;
  let provider = null;

  const els = {
    connect: document.querySelector("[data-nano-connect]"),
    account: document.querySelector("[data-nano-account]"),
    status: document.querySelector("[data-nano-status]"),
  };

  function setStatus(msg, kind = "info") {
    if (!els.status) return;
    els.status.textContent = msg || "";
    els.status.dataset.kind = kind;
  }

  function paintAccount() {
    if (els.account) els.account.textContent = account ? shortAddr(account) : "Not connected";
    if (els.connect) {
      els.connect.hidden = Boolean(account);
      els.connect.textContent = "Connect wallet";
    }
  }

  async function ensureWallet() {
    await waitForSiteWallet();
    provider = await getSiteProvider();
    if (!provider) {
      if (requestSiteLogin()) throw new Error("Sign in with the AZZLE wallet.");
      throw new Error("Sign in with the AZZLE wallet.");
    }
    const chainId = await provider.request({ method: "eth_chainId" });
    if (chainId !== "0x2105") {
      try {
        await provider.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: "0x2105" }],
        });
      } catch (err) {
        if (err?.code !== 4902) throw err;
        await provider.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: "0x2105",
              chainName: "Base",
              nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
              rpcUrls: ["https://mainnet.base.org"],
              blockExplorerUrls: ["https://basescan.org"],
            },
          ],
        });
      }
    }
    const siteAddress = siteWalletAddress();
    const accounts = siteAddress
      ? [siteAddress]
      : await provider.request({ method: "eth_requestAccounts" });
    account = accounts?.[0] || null;
    if (!account) {
      if (requestSiteLogin()) throw new Error("Sign in with the AZZLE wallet.");
      throw new Error("Wallet returned no account.");
    }
    walletClient = createWalletClient({
      account,
      chain: base,
      transport: custom(provider),
    });
    paintAccount();
    return account;
  }

  async function simulateAndSend({ address, abi: callAbi, functionName, args = [], value }) {
    if (!account || !walletClient) await ensureWallet();
    setStatus(`Simulating ${functionName}…`, "info");
    try {
      await rpc.simulateContract({
        address,
        abi: callAbi,
        functionName,
        args,
        account,
        value,
      });
    } catch (err) {
      let decoded = "";
      try {
        if (err?.data || err?.cause?.data) {
          const data = err.data || err.cause.data;
          decoded = decodeErrorResult({ abi: callAbi, data })?.errorName || "";
        }
      } catch {
        /* ignore */
      }
      const msg = decoded ? `${decoded}: ${humanError(err)}` : humanError(err);
      setStatus(msg, "error");
      throw new Error(msg);
    }
    setStatus(`Confirm ${functionName} in your wallet…`, "info");
    const hash = await walletClient.writeContract({
      address,
      abi: callAbi,
      functionName,
      args,
      account,
      value,
      chain: base,
    });
    setStatus(`Submitted ${hash.slice(0, 10)}… waiting for confirmation`, "info");
    const receipt = await rpc.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") {
      const msg = "Transaction reverted onchain.";
      setStatus(msg, "error");
      throw new Error(msg);
    }
    setStatus(`Confirmed ${hash.slice(0, 10)}…`, "ok");
    return { hash, receipt };
  }

  async function ensureAllowance(spender, amount) {
    const allowance = await rpc.readContract({
      address: usdc,
      abi: abi.usdc,
      functionName: "allowance",
      args: [account, spender],
    });
    if (allowance >= amount) return;
    await simulateAndSend({
      address: usdc,
      abi: abi.usdc,
      functionName: "approve",
      args: [spender, amount],
    });
  }

  async function readBalances() {
    if (!account) return null;
    const [walletUsdc, deposits, withdrawable, reserved, available, intakePaused, maxDeposit] =
      await Promise.all([
        rpc.readContract({ address: usdc, abi: abi.usdc, functionName: "balanceOf", args: [account] }),
        rpc.readContract({
          address: contracts.AgentDepositVaultV2,
          abi: abi.vault,
          functionName: "deposits",
          args: [account],
        }),
        rpc.readContract({
          address: contracts.AgentDepositVaultV2,
          abi: abi.vault,
          functionName: "withdrawable",
          args: [account],
        }),
        rpc.readContract({
          address: contracts.AgentDepositVaultV2,
          abi: abi.vault,
          functionName: "reserved",
          args: [account],
        }),
        rpc.readContract({
          address: contracts.AgentDepositVaultV2,
          abi: abi.vault,
          functionName: "available",
          args: [account],
        }),
        rpc.readContract({
          address: contracts.UsdcDepositGateway,
          abi: abi.gateway,
          functionName: "intakePaused",
        }),
        rpc.readContract({
          address: contracts.UsdcDepositGateway,
          abi: abi.gateway,
          functionName: "maxDeposit",
        }),
      ]);
    return { walletUsdc, deposits, withdrawable, reserved, available, intakePaused, maxDeposit };
  }

  async function fetchQuotePreview(amountUsd6) {
    const quoteId = await rpc.readContract({
      address: contracts.NanoTierPolicy,
      abi: abi.policy,
      functionName: "quoteIdFor",
      args: [amountUsd6],
    });
    const q = await rpc.readContract({
      address: contracts.NanoTierPolicy,
      abi: abi.policy,
      functionName: "quoteFor",
      args: [quoteId, amountUsd6],
    });
    return { quoteId, quote: q, preview: quoteRows(q) };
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

  async function loadTask(taskId) {
    const id = BigInt(taskId);
    const [rawTask, mode, scope, quote] = await Promise.all([
      rpc.readContract({
        address: contracts.TaskRegistryV2,
        abi: abi.registry,
        functionName: "tasks",
        args: [id],
      }),
      rpc.readContract({
        address: contracts.TaskRegistryV2,
        abi: abi.registry,
        functionName: "taskMode",
        args: [id],
      }),
      rpc
        .readContract({
          address: contracts.TaskScopeRegistryV2,
          abi: abi.scope,
          functionName: "scopeOf",
          args: [id],
        })
        .catch(() => ""),
      rpc
        .readContract({
          address: contracts.TaskRegistryV2,
          abi: abi.registry,
          functionName: "taskQuote",
          args: [id],
        })
        .catch(() => null),
    ]);
    const task = normalizeTask(rawTask);
    const modeKey = modeKeyByAddr[String(mode).toLowerCase()] || null;
    const state = STATE_NAMES[Number(task.state)] || String(task.state);
    return {
      taskId: id,
      poster: task.poster,
      worker: task.worker,
      totalAmount: task.totalAmount,
      funded: task.funded,
      released: task.released,
      deadline: Number(task.deadline),
      fundingDeadline: Number(task.fundingDeadline),
      deliveredAt: Number(task.deliveredAt),
      state,
      quoteId: Number(task.quoteId),
      mode,
      modeKey,
      scope,
      quote,
    };
  }

  function modeAbiName(modeKey) {
    if (modeKey === "AscendingAuction") return "AscendingAuctionMode";
    if (modeKey === "SuccessBet") return "SuccessBetMode";
    if (modeKey === "RedTeam") return "RedTeamMode";
    return `${modeKey}Mode`;
  }

  async function loadModeDetail(task) {
    if (!task.modeKey) return null;
    const modeContract = modeAddrByKey[task.modeKey];
    const abiName = modeAbiName(task.modeKey);
    const mAbi = abi.modes[abiName];
    const id = task.taskId;
    if (abiName === "BountyMode") {
      const [bounty, count] = await Promise.all([
        rpc.readContract({ address: modeContract, abi: mAbi, functionName: "bounties", args: [id] }),
        rpc.readContract({
          address: modeContract,
          abi: mAbi,
          functionName: "submissionCount",
          args: [id],
        }),
      ]);
      const submissions = [];
      for (let i = 0n; i < count; i++) {
        submissions.push(
          await rpc.readContract({
            address: modeContract,
            abi: mAbi,
            functionName: "submission",
            args: [id, i],
          })
        );
      }
      return { abiName, bounty, submissions, count };
    }
    if (abiName === "DuelMode") {
      const duel = await rpc.readContract({
        address: modeContract,
        abi: mAbi,
        functionName: "duel",
        args: [id],
      });
      return { abiName, duel };
    }
    if (abiName === "RedTeamMode") {
      const [round, reportCount] = await Promise.all([
        rpc.readContract({ address: modeContract, abi: mAbi, functionName: "rounds", args: [id] }),
        rpc.readContract({
          address: modeContract,
          abi: mAbi,
          functionName: "reportCount",
          args: [id],
        }),
      ]);
      const reports = [];
      for (let i = 0n; i < reportCount; i++) {
        reports.push(
          await rpc.readContract({
            address: modeContract,
            abi: mAbi,
            functionName: "reportAt",
            args: [id, i],
          })
        );
      }
      return { abiName, round, reports };
    }
    if (abiName === "SuccessBetMode") {
      const market = await rpc.readContract({
        address: modeContract,
        abi: mAbi,
        functionName: "markets",
        args: [id],
      });
      return { abiName, market };
    }
    if (abiName === "AscendingAuctionMode") {
      const [auction, price] = await Promise.all([
        rpc.readContract({ address: modeContract, abi: mAbi, functionName: "auctions", args: [id] }),
        rpc.readContract({
          address: modeContract,
          abi: mAbi,
          functionName: "currentPrice",
          args: [id],
        }),
      ]);
      return { abiName, auction, price };
    }
    if (abiName === "SwarmMode") {
      const [swarm, contributionCount] = await Promise.all([
        rpc.readContract({ address: modeContract, abi: mAbi, functionName: "swarms", args: [id] }),
        rpc.readContract({
          address: modeContract,
          abi: mAbi,
          functionName: "contributionCount",
          args: [id],
        }),
      ]);
      const contributions = [];
      for (let i = 0n; i < contributionCount; i++) {
        contributions.push(
          await rpc.readContract({
            address: modeContract,
            abi: mAbi,
            functionName: "contributionAt",
            args: [id, i],
          })
        );
      }
      return { abiName, swarm, contributions };
    }
    return null;
  }

  async function listOpenTasks({ limit = 40 } = {}) {
    const count = await rpc.readContract({
      address: contracts.TaskRegistryV2,
      abi: abi.registry,
      functionName: "taskCount",
    });
    const n = Number(count);
    const start = Math.max(1, n - limit + 1);
    const rows = [];
    for (let i = n; i >= start; i--) {
      try {
        const task = await loadTask(i);
        // Prefer live MODE tasks; still include recent terminals so the board is not empty after smoke tests.
        if (
          task.state === "MODE" ||
          task.state === "POSTED" ||
          task.state === "CLAIMED" ||
          task.state === "ACTIVE" ||
          task.state === "COMPLETED" ||
          task.state === "RESOLVED" ||
          task.state === "CANCELLED"
        ) {
          rows.push(task);
        }
      } catch {
        /* skip broken */
      }
    }
    return { count: n, rows };
  }

  // ——— Page: hub ———
  async function initHub() {
    const tools = document.querySelector("[data-nano-tools]");
    if (tools) {
      tools.innerHTML = `
        <a class="nano-tool" href="${addresses.tools.swarmSkillGenerator}" target="_blank" rel="noopener noreferrer">
          <span class="nano-tool-kicker">Tools</span>
          <strong>Swarm skill generator</strong>
          <span>Build Swarm agent skills</span>
        </a>
        <a class="nano-tool" href="${addresses.tools.agentPortfolios}" target="_blank" rel="noopener noreferrer">
          <span class="nano-tool-kicker">Tools</span>
          <strong>Agent Portfolios</strong>
          <span>Browse agent portfolios</span>
        </a>`;
    }
    const stats = document.querySelector("[data-nano-stats]");
    if (stats) {
      try {
        const [taskCount, minTask, maxTask, openCap, openTotal, paused] = await Promise.all([
          rpc.readContract({
            address: contracts.TaskRegistryV2,
            abi: abi.registry,
            functionName: "taskCount",
          }),
          rpc.readContract({
            address: contracts.TaskRegistryV2,
            abi: abi.registry,
            functionName: "minTaskUsd6",
          }),
          rpc.readContract({
            address: contracts.TaskRegistryV2,
            abi: abi.registry,
            functionName: "maxTaskUsd6",
          }),
          rpc.readContract({
            address: contracts.TaskRegistryV2,
            abi: abi.registry,
            functionName: "openTaskCapUsd6",
          }),
          rpc.readContract({
            address: contracts.TaskRegistryV2,
            abi: abi.registry,
            functionName: "openTaskTotalUsd6",
          }),
          rpc.readContract({
            address: contracts.UsdcDepositGateway,
            abi: abi.gateway,
            functionName: "intakePaused",
          }),
        ]);
        stats.innerHTML = `
          <div class="nano-stat"><span>Tasks onchain</span><strong>${taskCount.toString()}</strong></div>
          <div class="nano-stat"><span>Budget range</span><strong>${formatUsdc(minTask)} – ${formatUsdc(maxTask)} USDC</strong></div>
          <div class="nano-stat"><span>Open capacity</span><strong>${formatUsdc(openTotal)} / ${formatUsdc(openCap)} USDC</strong></div>
          <div class="nano-stat"><span>Gateway intake</span><strong>${paused ? "Paused" : "Open"}</strong></div>`;
      } catch (err) {
        stats.innerHTML = `<p class="nano-error">${humanError(err)}</p>`;
      }
    }
  }

  // ——— Page: wallet ———
  async function paintWallet() {
    const root = document.querySelector("[data-nano-wallet]");
    if (!root) return;
    root.hidden = false;
    if (!account) return;
    const bal = await readBalances();
    root.querySelector("[data-w-usdc]").textContent = `${formatUsdc(bal.walletUsdc)} USDC`;
    root.querySelector("[data-w-deposits]").textContent = `${formatUsdc(bal.deposits)} USDC`;
    root.querySelector("[data-w-available]").textContent = `${formatUsdc(bal.available)} USDC`;
    root.querySelector("[data-w-reserved]").textContent = `${formatUsdc(bal.reserved)} USDC`;
    root.querySelector("[data-w-withdrawable]").textContent = `${formatUsdc(bal.withdrawable)} USDC`;
    const note = root.querySelector("[data-w-paused]");
    if (note) {
      note.hidden = !bal.intakePaused;
      note.textContent = bal.intakePaused
        ? "Gateway intake is paused onchain. You can still view balances and withdraw free collateral."
        : "";
    }
  }

  async function initWallet() {
    const formDeposit = document.querySelector("[data-nano-deposit]");
    const formWithdraw = document.querySelector("[data-nano-withdraw]");
    formDeposit?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      try {
        await ensureWallet();
        const amount = parseUsdcInput(new FormData(formDeposit).get("amount"));
        await ensureAllowance(contracts.UsdcDepositGateway, amount);
        await simulateAndSend({
          address: contracts.UsdcDepositGateway,
          abi: abi.gateway,
          functionName: "deposit",
          args: [amount],
        });
        await paintWallet();
      } catch (err) {
        setStatus(humanError(err), "error");
      }
    });
    formWithdraw?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      try {
        await ensureWallet();
        const amount = parseUsdcInput(new FormData(formWithdraw).get("amount"));
        await simulateAndSend({
          address: contracts.AgentDepositVaultV2,
          abi: abi.vault,
          functionName: "withdraw",
          args: [amount, account],
        });
        await paintWallet();
      } catch (err) {
        setStatus(humanError(err), "error");
      }
    });
    document.querySelector("[data-nano-refresh]")?.addEventListener("click", async () => {
      try {
        await ensureWallet();
        await paintWallet();
        setStatus("Balances refreshed.", "ok");
      } catch (err) {
        setStatus(humanError(err), "error");
      }
    });
  }

  // ——— Page: post ———
  async function initPost() {
    const form = document.querySelector("[data-nano-post]");
    const preview = document.querySelector("[data-nano-fee-preview]");
    const modeSelect = form?.querySelector("[name=mode]");
    const budgetInput = form?.querySelector("[name=budget]");
    const modeFields = document.querySelector("[data-nano-mode-fields]");

    function renderModeFields() {
      if (!modeFields || !modeSelect) return;
      const mode = modeSelect.value;
      const common = `
        <label class="nano-field"><span>Task deadline (hours from now)</span>
          <input name="taskHours" type="number" min="1" step="1" value="24"/></label>`;
      if (mode === "Bounty") {
        modeFields.innerHTML =
          common +
          `<label class="nano-field"><span>Submit window (hours)</span><input name="submitHours" type="number" min="0.01" step="0.01" value="24"/></label>
           <label class="nano-field"><span>Pick window (hours)</span><input name="pickHours" type="number" min="0.01" step="0.01" value="48"/></label>`;
      } else if (mode === "Duel") {
        modeFields.innerHTML =
          common +
          `<label class="nano-field"><span>Submit window (hours)</span><input name="submitHours" type="number" min="0.01" step="0.01" value="24"/></label>`;
      } else if (mode === "RedTeam") {
        modeFields.innerHTML =
          common +
          `<label class="nano-field"><span>Build window (hours)</span><input name="buildHours" type="number" min="0.01" step="0.01" value="12"/></label>
           <label class="nano-field"><span>Attack window (hours)</span><input name="attackHours" type="number" min="0.01" step="0.01" value="24"/></label>
           <label class="nano-field"><span>Bug reward (bps of remainder)</span><input name="bugRewardBps" type="number" min="1" max="10000" step="1" value="5000"/></label>`;
      } else if (mode === "SuccessBet") {
        modeFields.innerHTML =
          common +
          `<label class="nano-field"><span>Claim window (hours)</span><input name="claimHours" type="number" min="0.01" step="0.01" value="6"/></label>
           <label class="nano-field"><span>Bet window (hours)</span><input name="betHours" type="number" min="0.01" step="0.01" value="12"/></label>
           <label class="nano-field"><span>Submit window (hours)</span><input name="submitHours" type="number" min="0.01" step="0.01" value="24"/></label>`;
      } else if (mode === "AscendingAuction") {
        modeFields.innerHTML =
          common +
          `<label class="nano-field"><span>Start price (USDC)</span><input name="startPrice" type="number" min="0.0001" step="0.0001" value="0.0001"/></label>
           <label class="nano-field"><span>Auction length (hours)</span><input name="auctionHours" type="number" min="0.01" step="0.01" value="12"/></label>
           <label class="nano-field"><span>Work duration (hours)</span><input name="workHours" type="number" min="0.01" step="0.01" value="12"/></label>`;
      } else if (mode === "Swarm") {
        modeFields.innerHTML =
          common +
          `<label class="nano-field"><span>Submit window (hours)</span><input name="submitHours" type="number" min="0.01" step="0.01" value="24"/></label>
           <label class="nano-field"><span>Review window (hours)</span><input name="reviewHours" type="number" min="0.01" step="0.01" value="48"/></label>
           <label class="nano-field"><span>Max contributors</span><input name="maxContributors" type="number" min="1" max="32" step="1" value="8"/></label>`;
      }
    }

    async function updatePreview() {
      if (!preview || !budgetInput) return;
      try {
        const amount = parseUsdcInput(budgetInput.value || "0");
        const { preview: p } = await fetchQuotePreview(amount);
        preview.innerHTML = `<div class="nano-tier-pill">${p.tier}${p.percent ? " · percent fees" : ""}</div>
          <ul class="nano-fee-list">${p.rows.map(([k, v]) => `<li><span>${k}</span><strong>${v}</strong></li>`).join("")}</ul>`;
      } catch (err) {
        preview.innerHTML = `<p class="nano-error">${humanError(err)}</p>`;
      }
    }

    modeSelect?.addEventListener("change", renderModeFields);
    budgetInput?.addEventListener("input", () => {
      clearTimeout(budgetInput._t);
      budgetInput._t = setTimeout(updatePreview, 250);
    });
    renderModeFields();
    updatePreview();

    form?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      try {
        await ensureWallet();
        const fd = new FormData(form);
        const modeKey = String(fd.get("mode"));
        const scope = String(fd.get("scope") || "").trim();
        if (!scope) throw new Error("Scope text is required (published onchain).");
        const amount = parseUsdcInput(fd.get("budget"));
        const taskHours = Number(fd.get("taskHours") || 24);
        const now = Math.floor(Date.now() / 1000);
        const deadline = BigInt(now + Math.floor(taskHours * 3600));
        const params = encodeModeParams(modeKey, Object.fromEntries(fd.entries()), now);
        const mode = modeAddrByKey[modeKey];
        if (!mode) throw new Error("Unknown mode");

        const bal = await readBalances();
        if (bal.available < amount) {
          throw new Error(
            `Need at least ${formatUsdc(amount)} USDC available as Nano collateral (plus entry/reserve). Deposit first.`
          );
        }

        const { receipt } = await simulateAndSend({
          address: contracts.TaskRegistryV2,
          abi: abi.registry,
          functionName: "postMode",
          args: [mode, amount, deadline, params],
        });

        // Resolve task id from TaskPosted log or taskCount
        let taskId = await rpc.readContract({
          address: contracts.TaskRegistryV2,
          abi: abi.registry,
          functionName: "taskCount",
        });
        try {
          const posted = receipt.logs.find((l) => {
            try {
              return l.address.toLowerCase() === contracts.TaskRegistryV2.toLowerCase();
            } catch {
              return false;
            }
          });
          if (posted?.topics?.[1]) taskId = BigInt(posted.topics[1]);
        } catch {
          /* keep taskCount */
        }

        await simulateAndSend({
          address: contracts.TaskScopeRegistryV2,
          abi: abi.scope,
          functionName: "publish",
          args: [taskId, scope],
        });

        setStatus(`Posted Nano task #${taskId.toString()}. Scope published onchain.`, "ok");
        location.href = `/nano/task?id=${taskId.toString()}`;
      } catch (err) {
        setStatus(humanError(err), "error");
      }
    });
  }

  // ——— Page: market ———
  async function initMarket() {
    const list = document.querySelector("[data-nano-market-list]");
    const refresh = document.querySelector("[data-nano-refresh]");
    async function paint() {
      if (!list) return;
      list.innerHTML = `<p class="nano-muted">Loading open Nano tasks from Base…</p>`;
      try {
        const { count, rows } = await listOpenTasks({ limit: 50 });
        if (!rows.length) {
          list.innerHTML = `<p class="nano-muted">No open Nano tasks yet (taskCount=${count}). Post one to get started.</p>`;
          return;
        }
        list.innerHTML = rows
          .map((t) => {
            const mode = t.modeKey || "Mode";
            return `<a class="nano-task-row" href="/nano/task?id=${t.taskId.toString()}">
              <div><span class="nano-chip">${mode}</span> <span class="nano-chip nano-chip--soft">${t.state}</span></div>
              <strong>#${t.taskId.toString()} · ${formatUsdc(t.totalAmount)} USDC</strong>
              <span class="nano-muted">${shortAddr(t.poster)} · due ${t.deadline ? new Date(t.deadline * 1000).toLocaleString() : "—"}</span>
              <p class="nano-scope-snip">${(t.scope || "(no public scope yet)").slice(0, 140)}</p>
            </a>`;
          })
          .join("");
      } catch (err) {
        list.innerHTML = `<p class="nano-error">${humanError(err)}</p>`;
      }
    }
    refresh?.addEventListener("click", paint);
    await paint();
  }

  // ——— Page: task ———
  function workHashFromText(text) {
    const t = String(text || "").trim();
    if (!t) throw new Error("Enter work text or a 0x hash");
    if (/^0x[0-9a-fA-F]{64}$/.test(t)) return t;
    return keccak256(stringToHex(t));
  }

  async function initTask() {
    const params = new URLSearchParams(location.search);
    const id = params.get("id");
    const root = document.querySelector("[data-nano-task]");
    if (!id || !root) {
      if (root) root.innerHTML = `<p class="nano-error">Missing task id. Open a task from the market.</p>`;
      return;
    }
    async function paint() {
      root.innerHTML = `<p class="nano-muted">Loading task #${id}…</p>`;
      try {
        const task = await loadTask(id);
        const detail = await loadModeDetail(task);
        const me = account?.toLowerCase();
        const isPoster = me && me === String(task.poster).toLowerCase();
        const modeContract = task.modeKey ? modeAddrByKey[task.modeKey] : null;
        const abiName =
          task.modeKey === "AscendingAuction"
            ? "AscendingAuctionMode"
            : task.modeKey === "SuccessBet"
              ? "SuccessBetMode"
              : task.modeKey === "RedTeam"
                ? "RedTeamMode"
                : task.modeKey
                  ? `${task.modeKey}Mode`
                  : null;
        const mAbi = abiName ? abi.modes[abiName] : null;

        let detailHtml = "";
        if (detail?.abiName === "BountyMode") {
          detailHtml = `<h3>Submissions (${detail.submissions.length})</h3>
            <ul class="nano-list">${detail.submissions
              .map(
                (s, i) =>
                  `<li>#${i} ${shortAddr(s.worker || s[0])} · ${(s.workHash || s[1] || "").toString().slice(0, 18)}…
                    ${isPoster ? `<button type="button" data-act="bounty-pick" data-i="${i}">Pick</button>` : ""}</li>`
              )
              .join("") || "<li>None yet</li>"}</ul>
            <div class="nano-actions-inline">
              <label>Work text / hash <input data-work value=""/></label>
              <button type="button" data-act="bounty-submit">Submit</button>
              ${isPoster ? `<button type="button" data-act="bounty-reject">Reject all</button>` : ""}
              <button type="button" data-act="mode-claim">Claim claimable</button>
            </div>`;
        } else if (detail?.abiName === "DuelMode") {
          detailHtml = `<p>Workers joined: inspect onchain duel struct. Join bond = live-task reserve.</p>
            <div class="nano-actions-inline">
              <button type="button" data-act="duel-join">Join</button>
              <label>Work text / hash <input data-work value=""/></label>
              <button type="button" data-act="duel-submit">Submit</button>
              <button type="button" data-act="duel-resolve">Resolve</button>
              <button type="button" data-act="mode-claim">Claim claimable</button>
            </div>`;
        } else if (detail?.abiName === "RedTeamMode") {
          detailHtml = `<p>Reports: ${detail.reports.length}</p>
            <div class="nano-actions-inline">
              <button type="button" data-act="rt-claim-build">Claim build</button>
              <label>Artifact text / hash <input data-work value=""/></label>
              <button type="button" data-act="rt-submit-build">Submit build</button>
              <label>Bug report text / hash <input data-report value=""/></label>
              <button type="button" data-act="rt-report">Report bug</button>
              <button type="button" data-act="rt-resolve">Resolve</button>
              <button type="button" data-act="mode-claim">Claim claimable</button>
            </div>`;
        } else if (detail?.abiName === "SuccessBetMode") {
          const m = detail.market;
          detailHtml = `<p>YES pool ${formatUsdc(m.yesPool || m[11] || 0)} · NO pool ${formatUsdc(m.noPool || m[12] || 0)}</p>
            <div class="nano-actions-inline">
              <button type="button" data-act="sb-claim-work">Claim work</button>
              <label>Work text / hash <input data-work value=""/></label>
              <button type="button" data-act="sb-submit-work">Submit work</button>
              <label>Bet USDC <input data-bet-amount value="0.00005"/></label>
              <button type="button" data-act="sb-bet-yes">Bet YES</button>
              <button type="button" data-act="sb-bet-no">Bet NO</button>
              ${isPoster ? `<button type="button" data-act="sb-approve">Approve work</button><button type="button" data-act="sb-reject">Reject</button>` : ""}
              <button type="button" data-act="sb-settle">Settle my bet</button>
              <button type="button" data-act="mode-claim">Claim claimable</button>
            </div>`;
        } else if (detail?.abiName === "AscendingAuctionMode") {
          detailHtml = `<p>Current price: <strong>${formatUsdc(detail.price)} USDC</strong></p>
            <div class="nano-actions-inline">
              <label>Min price USDC <input data-min-price value="${formatUsdc(detail.price)}"/></label>
              <button type="button" data-act="auc-take">Take</button>
              <label>Work text / hash <input data-work value=""/></label>
              <button type="button" data-act="auc-submit">Submit</button>
              ${isPoster ? `<button type="button" data-act="auc-approve">Approve</button><button type="button" data-act="auc-reject">Reject</button>` : ""}
              <button type="button" data-act="mode-claim">Claim claimable</button>
            </div>`;
        } else if (detail?.abiName === "SwarmMode") {
          detailHtml = `<h3>Contributions (${detail.contributions.length})</h3>
            <ul class="nano-list">${detail.contributions
              .map((c, i) => `<li>#${i} ${shortAddr(c.worker || c[0])} · ${(c.workHash || c[1] || "").toString().slice(0, 18)}…</li>`)
              .join("") || "<li>None yet</li>"}</ul>
            <div class="nano-actions-inline">
              <label>Work text / hash <input data-work value=""/></label>
              <button type="button" data-act="swarm-contribute">Contribute</button>
              ${
                isPoster
                  ? `<label>Accept mask (bitmask) <input data-accept-mask value="${
                      (1n << BigInt(detail.contributions.length)) - 1n
                    }"/></label>
                     <button type="button" data-act="swarm-accept">Accept</button>
                     <button type="button" data-act="swarm-reject">Reject all</button>`
                  : ""
              }
              <button type="button" data-act="mode-claim">Claim claimable</button>
            </div>`;
        }

        root.innerHTML = `
          <header class="nano-task-head">
            <div>
              <span class="nano-chip">${task.modeKey || "Task"}</span>
              <span class="nano-chip nano-chip--soft">${task.state}</span>
              <h2>Nano task #${task.taskId.toString()}</h2>
              <p class="nano-muted">${formatUsdc(task.totalAmount)} USDC · poster ${shortAddr(task.poster)}</p>
            </div>
            <button type="button" class="nano-btn nano-btn--ghost" data-nano-refresh>Refresh</button>
          </header>
          <article class="nano-panel">
            <h3>Scope (onchain)</h3>
            <pre class="nano-scope">${task.scope || "(not published)"}</pre>
          </article>
          <article class="nano-panel" data-nano-actions>
            <h3>Actions</h3>
            ${detailHtml || "<p class='nano-muted'>No mode module on this task.</p>"}
          </article>`;

        root.querySelector("[data-nano-refresh]")?.addEventListener("click", paint);

        const actRoot = root.querySelector("[data-nano-actions]");
        actRoot?.addEventListener("click", async (ev) => {
          const btn = ev.target.closest("[data-act]");
          if (!btn) return;
          const act = btn.dataset.act;
          try {
            await ensureWallet();
            const workEl = root.querySelector("[data-work]");
            const reportEl = root.querySelector("[data-report]");
            if (act === "bounty-submit") {
              const reserve = BigInt(task.quote?.liveTaskReserve ?? 0);
              if (reserve > 0n) await ensureAllowance(modeContract, reserve);
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "submit",
                args: [task.taskId, workHashFromText(workEl?.value)],
              });
            } else if (act === "bounty-pick") {
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "pick",
                args: [task.taskId, BigInt(btn.dataset.i)],
              });
            } else if (act === "bounty-reject") {
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "rejectAll",
                args: [task.taskId],
              });
            } else if (act === "duel-join") {
              const reserve = BigInt(task.quote?.liveTaskReserve ?? 0);
              if (reserve > 0n) await ensureAllowance(modeContract, reserve);
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "join",
                args: [task.taskId],
              });
            } else if (act === "duel-submit") {
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "submit",
                args: [task.taskId, workHashFromText(workEl?.value)],
              });
            } else if (act === "duel-resolve") {
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "resolve",
                args: [task.taskId],
              });
            } else if (act === "rt-claim-build") {
              const reserve = BigInt(task.quote?.liveTaskReserve ?? 0);
              if (reserve > 0n) await ensureAllowance(modeContract, reserve);
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "claimBuild",
                args: [task.taskId],
              });
            } else if (act === "rt-submit-build") {
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "submitBuild",
                args: [task.taskId, workHashFromText(workEl?.value)],
              });
            } else if (act === "rt-report") {
              const reserve = BigInt(task.quote?.liveTaskReserve ?? 0);
              if (reserve > 0n) await ensureAllowance(modeContract, reserve);
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "reportBug",
                args: [task.taskId, workHashFromText(reportEl?.value || workEl?.value)],
              });
            } else if (act === "rt-resolve") {
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "resolve",
                args: [task.taskId],
              });
            } else if (act === "sb-claim-work") {
              const reserve = BigInt(task.quote?.liveTaskReserve ?? 0);
              if (reserve > 0n) await ensureAllowance(modeContract, reserve);
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "claimWork",
                args: [task.taskId],
              });
            } else if (act === "sb-submit-work") {
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "submitWork",
                args: [task.taskId, workHashFromText(workEl?.value)],
              });
            } else if (act === "sb-bet-yes" || act === "sb-bet-no") {
              const stake = parseUsdcInput(root.querySelector("[data-bet-amount]")?.value || "0");
              await ensureAllowance(modeContract, stake);
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "bet",
                args: [task.taskId, act === "sb-bet-yes", stake],
              });
            } else if (act === "sb-approve") {
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "approve",
                args: [task.taskId],
              });
            } else if (act === "sb-reject") {
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "reject",
                args: [task.taskId],
              });
            } else if (act === "sb-settle") {
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "settleBet",
                args: [task.taskId, account],
              });
            } else if (act === "auc-take") {
              const minPrice = parseUsdcInput(root.querySelector("[data-min-price]")?.value || "0");
              const reserve = BigInt(task.quote?.liveTaskReserve ?? 0);
              if (reserve > 0n) await ensureAllowance(modeContract, reserve);
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "take",
                args: [task.taskId, minPrice],
              });
            } else if (act === "auc-submit") {
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "submit",
                args: [task.taskId, workHashFromText(workEl?.value)],
              });
            } else if (act === "auc-approve") {
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "approve",
                args: [task.taskId],
              });
            } else if (act === "auc-reject") {
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "reject",
                args: [task.taskId],
              });
            } else if (act === "swarm-contribute") {
              const reserve = BigInt(task.quote?.liveTaskReserve ?? 0);
              if (reserve > 0n) await ensureAllowance(modeContract, reserve);
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "contribute",
                args: [task.taskId, workHashFromText(workEl?.value)],
              });
            } else if (act === "swarm-accept") {
              const mask = BigInt(root.querySelector("[data-accept-mask]")?.value || "0");
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "accept",
                args: [task.taskId, mask],
              });
            } else if (act === "swarm-reject") {
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "rejectAll",
                args: [task.taskId],
              });
            } else if (act === "mode-claim") {
              await simulateAndSend({
                address: modeContract,
                abi: mAbi,
                functionName: "claim",
                args: [account],
              });
            }
            await paint();
          } catch (err) {
            setStatus(humanError(err), "error");
          }
        });
      } catch (err) {
        root.innerHTML = `<p class="nano-error">${humanError(err)}</p>`;
      }
    }
    await paint();
  }

  async function adoptSiteWallet() {
    const address = siteWalletAddress();
    if (!address) {
      account = null;
      walletClient = null;
      provider = null;
      paintAccount();
      return;
    }
    try {
      await ensureWallet();
    } catch {
      paintAccount();
    }
  }

  els.connect?.addEventListener("click", async () => {
    try {
      if (!siteWalletAddress()) {
        if (requestSiteLogin()) {
          setStatus("Sign in with the AZZLE wallet.", "info");
          return;
        }
      }
      await ensureWallet();
      setStatus("Connected on Base.", "ok");
      if (page === "wallet") await paintWallet();
      if (page === "task") {
        const refresh = document.querySelector("[data-nano-refresh]");
        refresh?.click();
      }
    } catch (err) {
      setStatus(humanError(err), "error");
    }
  });

  window.addEventListener("azzle-wallet-change", () => {
    adoptSiteWallet().then(() => {
      if (page === "wallet") paintWallet().catch(() => {});
    });
  });
  window.addEventListener("azzle-poster-ready", () => {
    adoptSiteWallet().catch(() => {});
  });

  await waitForSiteWallet();
  await adoptSiteWallet();
  paintAccount();

  if (page === "hub") await initHub();
  if (page === "wallet") {
    await initWallet();
    await paintWallet();
  }
  if (page === "post") await initPost();
  if (page === "market") await initMarket();
  if (page === "task") await initTask();

  // silence unused encodeFunctionData import warning by referencing
  void encodeFunctionData;
  void MODE_META;
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    bootNano().catch((err) => {
      const status = document.querySelector("[data-nano-status]");
      if (status) {
        status.textContent = humanError(err);
        status.dataset.kind = "error";
      }
      console.error(err);
    });
  });
} else {
  bootNano().catch(console.error);
}
