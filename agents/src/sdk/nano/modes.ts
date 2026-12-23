import { AbiCoder, getBytes, id as keccakId, isHexString } from "ethers";
import type { NanoModeName } from "./types.js";
import { normalizeNanoMode } from "./manifest.js";

const coder = AbiCoder.defaultAbiCoder();

export interface BountyPostParams {
  submitDeadline: number;
  pickDeadline: number;
}

export interface DuelPostParams {
  submitDeadline: number;
}

export interface RedTeamPostParams {
  buildDeadline: number;
  attackDeadline: number;
  /** bps of post-fee budget per confirmed bug (1..10000). */
  bugRewardBps: number;
}

export interface SuccessBetPostParams {
  claimDeadline: number;
  betDeadline: number;
  submitDeadline: number;
}

export interface AscendingAuctionPostParams {
  startPrice: string | number | bigint;
  auctionEnd: number;
  workDuration: number;
}

export interface SwarmPostParams {
  submitDeadline: number;
  reviewDeadline: number;
  maxContributors: number;
}

export type NanoModePostParams =
  | ({ mode: "bounty" } & BountyPostParams)
  | ({ mode: "duel" } & DuelPostParams)
  | ({ mode: "redTeam" } & RedTeamPostParams)
  | ({ mode: "successBet" } & SuccessBetPostParams)
  | ({ mode: "ascendingAuction" } & AscendingAuctionPostParams)
  | ({ mode: "swarm" } & SwarmPostParams);

/** Encode mode `postMode` params bytes (matches onchain abi.encode layouts from run_modes_test). */
export function encodeModeParams(input: NanoModePostParams | (Record<string, unknown> & { mode: string })): string {
  const mode = normalizeNanoMode(String(input.mode));
  const fields = input as unknown as Record<string, unknown>;
  switch (mode) {
    case "bounty":
      return coder.encode(
        ["uint64", "uint64"],
        [uint64(fields, "submitDeadline"), uint64(fields, "pickDeadline")]
      );
    case "duel":
      return coder.encode(["uint64"], [uint64(fields, "submitDeadline")]);
    case "redTeam":
      return coder.encode(
        ["uint64", "uint64", "uint16"],
        [uint64(fields, "buildDeadline"), uint64(fields, "attackDeadline"), uint16(fields, "bugRewardBps")]
      );
    case "successBet":
      return coder.encode(
        ["uint64", "uint64", "uint64"],
        [uint64(fields, "claimDeadline"), uint64(fields, "betDeadline"), uint64(fields, "submitDeadline")]
      );
    case "ascendingAuction":
      return coder.encode(
        ["uint128", "uint64", "uint64"],
        [bigintish(fields, "startPrice"), uint64(fields, "auctionEnd"), uint64(fields, "workDuration")]
      );
    case "swarm":
      return coder.encode(
        ["uint64", "uint64", "uint8"],
        [uint64(fields, "submitDeadline"), uint64(fields, "reviewDeadline"), uint8(fields, "maxContributors")]
      );
    default:
      throw new Error(`Unsupported mode ${mode}`);
  }
}

export function modeParamSchema(mode: NanoModeName): string {
  switch (mode) {
    case "bounty":
      return "abi.encode(uint64 submitDeadline, uint64 pickDeadline)";
    case "duel":
      return "abi.encode(uint64 submitDeadline)";
    case "redTeam":
      return "abi.encode(uint64 buildDeadline, uint64 attackDeadline, uint16 bugRewardBps)";
    case "successBet":
      return "abi.encode(uint64 claimDeadline, uint64 betDeadline, uint64 submitDeadline)";
    case "ascendingAuction":
      return "abi.encode(uint128 startPrice, uint64 auctionEnd, uint64 workDuration)";
    case "swarm":
      return "abi.encode(uint64 submitDeadline, uint64 reviewDeadline, uint8 maxContributors)";
  }
}

/** Normalize a work hash: bytes32 hex or keccak256 of UTF-8 text. */
export function asWorkHash(raw: string): string {
  const value = String(raw ?? "");
  if (isHexString(value, 32)) return value.toLowerCase();
  return keccakId(value);
}

export function asBytes32(raw: string): Uint8Array {
  return getBytes(asWorkHash(raw));
}

function requireField(input: Record<string, unknown>, key: string): unknown {
  if (input[key] === undefined || input[key] === null || input[key] === "") {
    throw new Error(`Missing required mode param '${key}'`);
  }
  return input[key];
}

function uint64(input: Record<string, unknown>, key: string): bigint {
  const n = BigInt(String(requireField(input, key)));
  if (n < 0n || n > 0xffffffffffffffffn) throw new Error(`${key} out of uint64 range`);
  return n;
}

function uint16(input: Record<string, unknown>, key: string): number {
  const n = Number(requireField(input, key));
  if (!Number.isInteger(n) || n < 0 || n > 0xffff) throw new Error(`${key} out of uint16 range`);
  return n;
}

function uint8(input: Record<string, unknown>, key: string): number {
  const n = Number(requireField(input, key));
  if (!Number.isInteger(n) || n < 0 || n > 0xff) throw new Error(`${key} out of uint8 range`);
  return n;
}

function bigintish(input: Record<string, unknown>, key: string): bigint {
  return BigInt(String(requireField(input, key)));
}
