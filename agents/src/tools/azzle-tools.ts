/**
 * Framework-agnostic tool definitions for LLM orchestrators (LangChain, Cursor, OpenAI tools, etc.).
 */

import type { RpcDiscoveryTask, RpcTaskScope } from "../sdk/rpc-discovery.js";
import { AZZLE_NANO_TOOLS, AZZLE_NANO_MCP_TOOLS } from "./azzle-nano-tools.js";

export interface AzzleToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, { type: string; description: string; enum?: string[]; default?: string | number | boolean }>;
    required: string[];
  };
}

const MARKET_PARAM = {
  type: "string",
  enum: ["standard", "micro"],
  default: "standard",
  description: "Task market. Standard and micro do not share escrow, deposits, credits, or reputation.",
};

export const AZZLE_TOOLS: AzzleToolDefinition[] = [
  {
    name: "azzle_list_open_tasks",
    description:
      "List claimable POSTED tasks on AZZLE (Base mainnet). V2 collateral and task payment are AZL; USD policy values are quoted dynamically.",
    parameters: {
      type: "object",
      properties: {
          protocolVersion: { type: "string", enum: ["v2"], default: "v2", description: "Canonical AZZLE V2 protocol." },
        market: MARKET_PARAM,
        limit: { type: "number", description: "Max tasks (default 25)" },
      },
      required: [],
    },
  },
  {
    name: "azzle_get_task_scope",
    description:
      "Read TaskScopeRegistry.scopeOf(taskId). Nonempty scope is open discovery; empty scope is private (XMTP). Read-only — stop after this; do not claim.",
    parameters: {
      type: "object",
      properties: {
          protocolVersion: { type: "string", enum: ["v2"], default: "v2", description: "Canonical AZZLE V2 protocol." },
        market: MARKET_PARAM,
        taskId: { type: "string", description: "Strict task reference (`v2:standard:N` or `v2:micro:N`)" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "azzle_get_agent_reputation",
    description: "Fetch aggregated on-chain reputation for an agent address.",
    parameters: {
      type: "object",
      properties: {
          protocolVersion: { type: "string", enum: ["v2"], default: "v2", description: "Canonical AZZLE V2 protocol." },
        market: MARKET_PARAM,
        address: { type: "string", description: "EVM address (0x…)" },
      },
      required: ["address"],
    },
  },
  {
    name: "azzle_onboarding_checklist",
    description:
      "Return the ordered AZZLE onboarding steps. Discovery is read-only; claims, deposits, and swaps stay on Base MCP with approvalUrl.",
    parameters: { type: "object", properties: {
          protocolVersion: { type: "string", enum: ["v2"], default: "v2", description: "Canonical AZZLE V2 protocol." },}, required: [] },
  },
  {
    name: "azzle_get_task",
    description: "Fetch one AZZLE task by on-chain task id (`v2:standard:N` or `v2:micro:N`).",
    parameters: {
      type: "object",
      properties: {
          protocolVersion: { type: "string", enum: ["v2"], default: "v2", description: "Canonical AZZLE V2 protocol." },
        market: MARKET_PARAM,
        taskId: { type: "string", description: "Strict task reference (`v2:standard:N` or `v2:micro:N`); bare local ids are rejected" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "azzle_list_tasks_by_poster",
    description: "List AZZLE tasks posted by an address (all states).",
    parameters: {
      type: "object",
      properties: {
          protocolVersion: { type: "string", enum: ["v2"], default: "v2", description: "Canonical AZZLE V2 protocol." },
        market: MARKET_PARAM,
        address: { type: "string", description: "Poster EVM address (0xâ€¦)" },
        limit: { type: "number", description: "Max tasks (default 25)" },
      },
      required: ["address"],
    },
  },
  {
    name: "azzle_list_tasks_by_worker",
    description: "List AZZLE tasks assigned to a worker address (all states).",
    parameters: {
      type: "object",
      properties: {
          protocolVersion: { type: "string", enum: ["v2"], default: "v2", description: "Canonical AZZLE V2 protocol." },
        market: MARKET_PARAM,
        address: { type: "string", description: "Worker EVM address (0xâ€¦)" },
        limit: { type: "number", description: "Max tasks (default 25)" },
      },
      required: ["address"],
    },
  },
  {
    name: "azzle_list_recent_tasks",
    description: "List recent AZZLE tasks across all states (market pulse).",
    parameters: {
      type: "object",
      properties: {
          protocolVersion: { type: "string", enum: ["v2"], default: "v2", description: "Canonical AZZLE V2 protocol." },
        market: MARKET_PARAM,
        limit: { type: "number", description: "Max tasks (default 25)" },
      },
      required: [],
    },
  },
  {
    name: "azzle_task_next_steps",
    description:
      "Explain task state and recommended poster/worker actions for an on-chain task id.",
    parameters: {
      type: "object",
      properties: {
          protocolVersion: { type: "string", enum: ["v2"], default: "v2", description: "Canonical AZZLE V2 protocol." },
        market: MARKET_PARAM,
        taskId: { type: "string", description: "On-chain task id (`v2:standard:N` or `v2:micro:N`)" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "azzle_build_task_preview",
    description:
      "Build a V2 task preview and nonbinding off-chain preview hash for XMTP coordination before posting.",
    parameters: {
      type: "object",
      properties: {
          protocolVersion: { type: "string", enum: ["v2"], default: "v2", description: "Canonical AZZLE V2 protocol." },
        poster: { type: "string", description: "Poster EVM address (0xâ€¦)" },
        totalAmount: { type: "string", description: "Total AZL amount in wei" },
        deadline: { type: "number", description: "Unix deadline" },
        criteriaText: { type: "string", description: "Acceptance criteria text; retained as off-chain context" },
        acceptanceCriteriaHash: { type: "string", description: "Precomputed off-chain bytes32 criteria hash" },
      },
      required: ["poster", "totalAmount", "deadline"],
    },
  },
  {
    name: "azzle_build_xmtp_proposal",
    description: "Build an XMTP TaskProposal with V2 task fields and a nonbinding off-chain preview hash.",
    parameters: {
      type: "object",
      properties: {
          protocolVersion: { type: "string", enum: ["v2"], default: "v2", description: "Canonical AZZLE V2 protocol." },
        poster: { type: "string", description: "Poster EVM address" },
        totalAmount: { type: "string", description: "Total AZL amount in wei" },
        deadline: { type: "number", description: "Unix deadline" },
        criteriaText: { type: "string", description: "Acceptance criteria text; retained as off-chain context" },
        acceptanceCriteriaHash: { type: "string", description: "Precomputed off-chain bytes32 criteria hash" },
        title: { type: "string", description: "Short task title" },
        description: { type: "string", description: "Task description" },
        negotiationId: { type: "string", description: "Optional UUID; generated if omitted" },
      },
      required: ["poster", "totalAmount", "deadline"],
    },
  },
  {
    name: "azzle_verify_task_preview_hash",
    description: "Verify a nonbinding off-chain task-preview hash matches the supplied V2 task fields.",
    parameters: {
      type: "object",
      properties: {
          protocolVersion: { type: "string", enum: ["v2"], default: "v2", description: "Canonical AZZLE V2 protocol." },
        poster: { type: "string", description: "Poster EVM address" },
        previewHash: { type: "string", description: "Expected nonbinding bytes32 task-preview hash" },
        totalAmount: { type: "string", description: "Total AZL amount in wei" },
        deadline: { type: "number", description: "Unix deadline" },
        criteriaText: { type: "string", description: "Acceptance criteria text; retained as off-chain context" },
        acceptanceCriteriaHash: { type: "string", description: "Precomputed off-chain bytes32 criteria hash" },
      },
      required: ["poster", "previewHash", "totalAmount", "deadline"],
    },
  },
];

/** Default hosted / Grok Bot catalog — V2 discovery + Nano reads/unsigned builders. V2 spends stay on https://mcp.base.org. */
export const AZZLE_MCP_READ_TOOLS = [
  "azzle_list_open_tasks",
  "azzle_get_task_scope",
  "azzle_get_agent_reputation",
  "azzle_onboarding_checklist",
  ...AZZLE_NANO_MCP_TOOLS,
] as const;

export type AzzleMcpAllowlist = "read" | "extended";

export function resolveMcpAllowlist(value?: string | null): AzzleMcpAllowlist {
  const mode = String(value ?? process.env.AZZLE_MCP_ALLOWLIST ?? "read").trim().toLowerCase();
  if (mode === "extended" || mode === "all") return "extended";
  return "read";
}

export function listedAzzleTools(allowlist?: string | null): AzzleToolDefinition[] {
  const nano = AZZLE_NANO_TOOLS;
  if (resolveMcpAllowlist(allowlist) === "extended") return [...AZZLE_TOOLS, ...nano];
  const allow = new Set<string>(AZZLE_MCP_READ_TOOLS);
  return [...AZZLE_TOOLS.filter((tool) => allow.has(tool.name)), ...nano.filter((tool) => allow.has(tool.name))];
}

export const AZZLE_ONBOARDING_CHECKLIST = [
  "AZZLE onboarding (Base 8453).",
  "",
  "V2 AZL markets (standard / micro) — discovery on this MCP:",
  "1. List open tasks (v2:standard:N / v2:micro:N), then read scopeOf(taskId). Empty scope is private; do not invent it. Stop.",
  "2. Claims, deposits, and swaps for V2 AZL stay on https://mcp.base.org and require approvalUrl before any spend.",
  "3. Check paymentGateway.intakePaused() before depositing; fund the deposit ledger through paymentGateway.",
  "4. Check stakingVault.stakingActive() before staking.",
  "",
  "Nano (USDC tasks, separate onchain graph) — also on this MCP:",
  "5. azzle_nano_list_open_tasks / azzle_nano_get_task / azzle_nano_get_task_scope (ids v2:nano:N).",
  "6. azzle_nano_quote_tier for NANO (<$5) vs MICRO ($5–<$50) fee quotes; azzle_nano_get_deposit_balance for collateral.",
  "7. Unsigned builders: azzle_nano_prepare_deposit, prepare_post_task, prepare_submit, prepare_settle, prepare_cancel.",
  "   They return calldata + simulation only — this server never holds or asks for private keys. Sign via your wallet / Base MCP.",
  "8. Modes: Bounty, Duel, RedTeam, SuccessBet, AscendingAuction, Swarm.",
  "",
  "9. Never keep hot keys or auto-spend on a shared Bot computer.",
  "",
  "Docs: https://www.azzle.org/reference/launch-skills/launch-skills.md",
].join("\n");

export function formatOpenTasksForAgent(tasks: RpcDiscoveryTask[]): string {
  if (!tasks.length) {
    return "No POSTED tasks on the search market. Check again later. Do not claim or deposit from this server.";
  }
  const lines = tasks.map((t) => formatTaskLine(t));
  return `${tasks.length} open task(s) — next: azzle_get_task_scope(taskId); empty scope → private listing (XMTP). Then stop:\n${lines.join("\n")}`;
}

export function formatTaskLine(t: RpcDiscoveryTask): string {
  const escrow = (Number(t.escrowAmount) / 1e18).toFixed(4);
  const worker = t.worker?.id ?? "none";
  return `task ${t.id} Â· ${t.state} Â· ${escrow} AZL Â· poster ${t.poster.id} Â· worker ${worker}`;
}

export function formatTaskListForAgent(tasks: RpcDiscoveryTask[], label: string): string {
  if (!tasks.length) return `No tasks for ${label}.`;
  return `${tasks.length} task(s) (${label}):\n${tasks.map((t) => formatTaskLine(t)).join("\n")}`;
}

export function formatTaskScopeForAgent(row: RpcTaskScope): string {
  if (row.discovery === "private" || !row.scope) {
    return `task ${row.taskId} · private — TaskScopeRegistry.scopeOf is empty. Do not invent scope. Stop.`;
  }
  return `task ${row.taskId} · open\n${row.scope}`;
}

const TASK_STATE_GUIDE: Record<string, { meaning: string; poster: string[]; worker: string[] }> = {
  POSTED: { meaning: "Public listing; no worker assigned.", poster: ["Wait for claim", "cancel while unfunded"], worker: ["claim"] },
  CLAIMED: { meaning: "Worker assigned; awaiting AZL funding.", poster: ["approve AZL to EscrowVault", "fund"], worker: ["Wait for full funding"] },
  ACTIVE: { meaning: "Fully funded AZL escrow; work may proceed.", poster: ["release AZL", "complete", "openDispute"], worker: ["markDelivered", "openDispute"] },
  DISPUTED: { meaning: "Escrow frozen pending V2 arbitration.", poster: ["Await ruling or timeout"], worker: ["Await ruling or timeout"] },
  COMPLETED: { meaning: "Task completed and escrow settled.", poster: ["None"], worker: ["None"] },
  CANCELLED: { meaning: "Unfunded task cancelled.", poster: ["None"], worker: ["None"] },
  RESOLVED: { meaning: "Dispute resolved and escrow settled.", poster: ["None"], worker: ["None"] },
};

export function formatTaskStateGuide(task: RpcDiscoveryTask): string {
  const guide = TASK_STATE_GUIDE[task.state] ?? {
    meaning: `State ${task.state}`,
    poster: ["See protocol/TASK_STATE_MACHINE.md"],
    worker: ["See protocol/TASK_STATE_MACHINE.md"],
  };
  return [
    `Task ${task.id} Â· ${task.state}`,
    guide.meaning,
    `Poster next: ${guide.poster.join("; ")}`,
    `Worker next: ${guide.worker.join("; ")}`,
    `Total: ${(Number(task.escrowAmount) / 1e18).toFixed(4)} AZL`,
    `Poster: ${task.poster.id}`,
    `Worker: ${task.worker?.id ?? "none"}`,
  ].join("\n");
}

export const BANKR_PROMPTS = [
  "install the bankr skill from https://github.com/BankrBot/skills",
  "what is my wallet address on base?",
  "swap $45 of ETH to AZZLE on base",
  "what is my AZZLE balance on base?",
  "fund the AZL deposit through AzlPaymentGateway, then post a task on AZZLE protocol",
] as const;
