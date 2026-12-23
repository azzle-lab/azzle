/** Azzle Nano types (USDC tasks on Base mainnet). Separate graph from V2 AZL markets. */

export type NanoModeName =
  | "bounty"
  | "duel"
  | "redTeam"
  | "successBet"
  | "ascendingAuction"
  | "swarm";

export type NanoTaskRef = `v2:nano:${string}`;

export const NANO_TASK_STATE_NAMES = [
  "NONE",
  "POSTED",
  "CLAIMED",
  "ACTIVE",
  "DISPUTED",
  "COMPLETED",
  "CANCELLED",
  "RESOLVED",
  "MODE",
] as const;

export type NanoTaskStateName = (typeof NANO_TASK_STATE_NAMES)[number];

export const NANO_TIER_NAMES = ["NANO", "MICRO", "STANDARD"] as const;
export type NanoTierName = (typeof NANO_TIER_NAMES)[number];

export interface NanoTaskQuote {
  minAmount: string;
  entryDeposit: string;
  liveTaskReserve: string;
  accessFee: string;
  exitCompensation: string;
  exitProtocolShare: string;
  disputeFee: string;
  assignmentReserve: string;
  timeoutSlash: string;
  seatReward: string;
  appealBond: string;
  minRunnerBond: string;
  tier: number;
  tierName: NanoTierName | `UNKNOWN(${number})`;
  percent: boolean;
  /** Effective quote already resolved for a concrete amount when percent=true. */
  amountUsd6?: string;
  quoteId?: number;
}

export interface NanoDepositBalance {
  address: string;
  deposits: string;
  reserved: string;
  available: string;
  withdrawable: string;
  latchedEntryFloor: string;
  asset: "USDC";
  decimals: 6;
}

export interface NanoReputation {
  address: string;
  completed: string;
  wins: string;
  losses: string;
  market: "nano";
}

export interface NanoModeDetail {
  mode: NanoModeName | "unknown" | "classic";
  modeAddress: string | null;
  /** Mode-specific onchain fields (deadlines, status, submissions, …). */
  data: Record<string, unknown>;
}

export interface NanoTaskDetail {
  id: NanoTaskRef;
  localId: string;
  protocolVersion: "nano";
  asset: "USDC";
  decimals: 6;
  state: NanoTaskStateName | `UNKNOWN(${number})`;
  stateCode: number;
  poster: string;
  worker: string | null;
  totalAmount: string;
  funded: string;
  released: string;
  deadline: number;
  fundingDeadline: number;
  deliveredAt: number;
  quoteId: number;
  quote: NanoTaskQuote | null;
  mode: NanoModeDetail;
  scope: string;
  discovery: "open" | "private";
}

export interface NanoOpenTaskSummary {
  id: NanoTaskRef;
  localId: string;
  state: string;
  mode: NanoModeName | "classic" | "unknown";
  modeAddress: string | null;
  totalAmount: string;
  poster: string;
  worker: string | null;
  deadline: number;
  /** Human-readable USDC (6 decimals). */
  totalUsdc: string;
}

export interface UnsignedTx {
  step: string;
  to: string;
  data: string;
  value: string;
  chainId: 8453;
}

export interface SimulatedTxBatch {
  ok: true;
  action: string;
  chainId: 8453;
  from: string;
  /** Never includes private keys. Caller signs elsewhere (wallet / Base MCP). */
  transactions: UnsignedTx[];
  simulation: {
    ok: boolean;
    results: Array<{
      step: string;
      to: string;
      success: boolean;
      returnData?: string;
      error?: string;
    }>;
  };
  notes: string[];
}

export interface NanoManifest {
  version: string;
  chainId: "8453";
  network: string;
  market: "nano";
  status?: string;
  deploymentBlock?: number;
  deployer: string;
  timelock: string;
  tierPolicy: string;
  depositVault: string;
  escrowVault: string;
  reputationRegistry: string;
  treasuryRouter: string;
  verifierBondVault: string;
  taskRegistry: string;
  arbitrationModule: string;
  taskScopeRegistry: string;
  paymentGateway: string;
  arbiter: string;
  modes: Record<NanoModeName, string>;
  external: {
    usdc: string;
    weth?: string;
    azl?: string;
    vrfWrapper?: string;
    governanceSafe?: string;
    treasurySafe?: string;
  };
  launchParams?: Record<string, number | boolean | string>;
  asset: "USDC";
  assetDecimals: 6;
}
