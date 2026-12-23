/**
 * MCP / LLM tool definitions for Azzle Nano (USDC, Base 8453).
 * Read helpers + unsigned tx builders. Never asks for private keys.
 */

export interface NanoToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, { type: string; description: string; enum?: string[]; default?: string | number | boolean }>;
    required: string[];
  };
}

const PROTO = {
  type: "string",
  enum: ["nano"],
  default: "nano",
  description: "Azzle Nano protocol (USDC tasks). Separate from V2 AZL standard/micro.",
};

const MODE_PARAM = {
  type: "string",
  enum: ["bounty", "duel", "redTeam", "successBet", "ascendingAuction", "swarm"],
  description: "Nano task mode",
};

export const AZZLE_NANO_TOOLS: NanoToolDefinition[] = [
  {
    name: "azzle_nano_list_open_tasks",
    description:
      "List open Azzle Nano tasks on Base (POSTED + live MODE). Amounts are USDC (6 decimals). Task ids are v2:nano:N.",
    parameters: {
      type: "object",
      properties: {
        protocolVersion: PROTO,
        limit: { type: "number", description: "Max tasks (default 25)" },
        mode: { ...MODE_PARAM, description: "Optional filter by mode name" },
      },
      required: [],
    },
  },
  {
    name: "azzle_nano_get_task",
    description:
      "Fetch one Nano task: state, mode, deadlines, quote/tier, submissions/contributions when available.",
    parameters: {
      type: "object",
      properties: {
        protocolVersion: PROTO,
        taskId: { type: "string", description: "v2:nano:N" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "azzle_nano_get_task_scope",
    description: "Read Nano TaskScopeRegistry.scopeOf(taskId). Empty scope is private — do not invent it.",
    parameters: {
      type: "object",
      properties: {
        protocolVersion: PROTO,
        taskId: { type: "string", description: "v2:nano:N" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "azzle_nano_quote_tier",
    description:
      "Quote Nano tier fees for a USDC amount (usd6). Tiers: NANO (0.0001–<$5), MICRO ($5–<$50), STANDARD (≥$50, launch-capped).",
    parameters: {
      type: "object",
      properties: {
        protocolVersion: PROTO,
        amountUsd6: { type: "string", description: "Task budget in USDC base units (6 decimals), e.g. 100 = $0.0001" },
      },
      required: ["amountUsd6"],
    },
  },
  {
    name: "azzle_nano_get_deposit_balance",
    description: "Read AgentDepositVault deposits/available/withdrawable for an address (USDC collateral).",
    parameters: {
      type: "object",
      properties: {
        protocolVersion: PROTO,
        address: { type: "string", description: "EVM address 0x…" },
      },
      required: ["address"],
    },
  },
  {
    name: "azzle_nano_get_agent_reputation",
    description: "Read ReputationRegistryV2 for an address on the Nano graph.",
    parameters: {
      type: "object",
      properties: {
        protocolVersion: PROTO,
        address: { type: "string", description: "EVM address 0x…" },
      },
      required: ["address"],
    },
  },
  {
    name: "azzle_nano_prepare_deposit",
    description:
      "Build unsigned USDC approve+deposit txs for UsdcDepositGateway. Returns calldata + simulation. Never asks for keys.",
    parameters: {
      type: "object",
      properties: {
        protocolVersion: PROTO,
        from: { type: "string", description: "Sender address that will sign" },
        amountUsd6: { type: "string", description: "USDC amount in base units (6 decimals)" },
      },
      required: ["from", "amountUsd6"],
    },
  },
  {
    name: "azzle_nano_prepare_post_task",
    description:
      "Build unsigned postMode tx for a Nano mode. Params follow onchain abi.encode layouts (see modeParamSchema).",
    parameters: {
      type: "object",
      properties: {
        protocolVersion: PROTO,
        from: { type: "string", description: "Poster address" },
        mode: MODE_PARAM,
        amountUsd6: { type: "string", description: "Task budget in USDC base units" },
        taskDeadline: { type: "number", description: "Unix task deadline" },
        paramsJson: {
          type: "string",
          description:
            'JSON object of mode params, e.g. {"submitDeadline":1700000000,"pickDeadline":1700000600}',
        },
        scope: { type: "string", description: "Optional scope text (publish in a follow-up prepare)" },
      },
      required: ["from", "mode", "amountUsd6", "taskDeadline", "paramsJson"],
    },
  },
  {
    name: "azzle_nano_prepare_submit",
    description:
      "Build unsigned submit/join/bet/take/contribute/claimBuild txs for a Nano mode task. Includes USDC approve when needed.",
    parameters: {
      type: "object",
      properties: {
        protocolVersion: PROTO,
        from: { type: "string", description: "Worker / bettor address" },
        taskId: { type: "string", description: "v2:nano:N" },
        action: {
          type: "string",
          description:
            "Mode action: submit|join|claimBuild|submitBuild|reportBug|claimWork|bet|submitWork|take|contribute",
        },
        workHash: { type: "string", description: "bytes32 or plain text (hashed with keccak256)" },
        betYes: { type: "boolean", description: "SuccessBet bet side" },
        stakeUsd6: { type: "string", description: "SuccessBet stake in usd6" },
        minPriceUsd6: { type: "string", description: "AscendingAuction take minPrice" },
      },
      required: ["from", "taskId"],
    },
  },
  {
    name: "azzle_nano_prepare_settle",
    description:
      "Build unsigned pick/settle/approve/accept/resolve/reject/close/claim txs for a Nano mode task.",
    parameters: {
      type: "object",
      properties: {
        protocolVersion: PROTO,
        from: { type: "string", description: "Sender address" },
        taskId: { type: "string", description: "v2:nano:N" },
        action: {
          type: "string",
          description: "pick|rejectAll|resolve|approve|reject|settleBet|accept|close|claim",
        },
        indexOrMask: { type: "string", description: "Bounty pick index or Swarm accept bitmask" },
        bettor: { type: "string", description: "SuccessBet settleBet bettor" },
        recipient: { type: "string", description: "claim() recipient" },
      },
      required: ["from", "taskId", "action"],
    },
  },
  {
    name: "azzle_nano_prepare_cancel",
    description: "Build unsigned TaskRegistry.cancel for a classic (non-MODE) Nano task, or note mode close path.",
    parameters: {
      type: "object",
      properties: {
        protocolVersion: PROTO,
        from: { type: "string", description: "Poster address" },
        taskId: { type: "string", description: "v2:nano:N" },
      },
      required: ["from", "taskId"],
    },
  },
];

/** Nano tools included in the default hosted / Grok catalog (reads + unsigned builders). */
export const AZZLE_NANO_MCP_TOOLS = AZZLE_NANO_TOOLS.map((t) => t.name);

export function formatNanoOpenTasks(tasks: Array<{
  id: string;
  state: string;
  mode: string;
  totalUsdc: string;
  poster: string;
  worker: string | null;
  deadline: number;
}>): string {
  if (!tasks.length) {
    return "No open Nano tasks. Deposit USDC via azzle_nano_prepare_deposit, then post with azzle_nano_prepare_post_task.";
  }
  const lines = tasks.map(
    (t) =>
      `task ${t.id} · ${t.state} · mode ${t.mode} · ${t.totalUsdc} USDC · poster ${t.poster} · worker ${t.worker ?? "none"} · deadline ${t.deadline}`
  );
  return `${tasks.length} open nano task(s) — next: azzle_nano_get_task / azzle_nano_get_task_scope:\n${lines.join("\n")}`;
}
