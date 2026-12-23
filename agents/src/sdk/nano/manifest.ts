import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { NanoManifest, NanoModeName } from "./types.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../../..");

const MODE_ALIASES: Record<string, NanoModeName> = {
  bounty: "bounty",
  bountymode: "bounty",
  duel: "duel",
  duelmode: "duel",
  redteam: "redTeam",
  red_team: "redTeam",
  "red-team": "redTeam",
  redteammode: "redTeam",
  successbet: "successBet",
  success_bet: "successBet",
  "success-bet": "successBet",
  successbetmode: "successBet",
  ascendingauction: "ascendingAuction",
  ascending_auction: "ascendingAuction",
  "ascending-auction": "ascendingAuction",
  auction: "ascendingAuction",
  ascendingauctionmode: "ascendingAuction",
  swarm: "swarm",
  swarmmode: "swarm",
};

export function normalizeNanoMode(value: string): NanoModeName {
  const key = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
  const mode = MODE_ALIASES[key];
  if (!mode) {
    throw new Error(
      `Unknown nano mode '${value}'. Use bounty, duel, redTeam, successBet, ascendingAuction, or swarm.`
    );
  }
  return mode;
}

export function loadNanoManifest(path?: string): NanoManifest {
  const candidates = [
    path,
    process.env.AZZLE_NANO_MANIFEST,
    join(ROOT, "contracts", "deployments", "base-8453-nano.json"),
    join(HERE, "../../../deployments/base-8453-nano.json"),
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const manifest = JSON.parse(readFileSync(candidate, "utf8")) as NanoManifest;
    if (manifest.market !== "nano" || manifest.chainId !== "8453") {
      throw new Error(`Invalid nano manifest at ${candidate}`);
    }
    if (!manifest.taskRegistry || !manifest.modes?.bounty) {
      throw new Error(`Nano manifest missing registry/modes at ${candidate}`);
    }
    return manifest;
  }
  throw new Error("Nano manifest not found (contracts/deployments/base-8453-nano.json)");
}

export function loadNanoAbis(): Record<string, unknown[]> {
  const candidates = [
    join(HERE, "../../../deployments/nano-abis-slim.json"),
    join(ROOT, "agents", "deployments", "nano-abis-slim.json"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return JSON.parse(readFileSync(candidate, "utf8")) as Record<string, unknown[]>;
    }
  }
  throw new Error("nano-abis-slim.json not found under agents/deployments/");
}

export function modeNameFromAddress(
  manifest: NanoManifest,
  address: string | null | undefined
): NanoModeName | "classic" | "unknown" {
  if (!address || /^0x0{40}$/i.test(address)) return "classic";
  const target = address.toLowerCase();
  for (const [name, addr] of Object.entries(manifest.modes)) {
    if (addr.toLowerCase() === target) return name as NanoModeName;
  }
  return "unknown";
}

export function namespacedNanoTaskId(localId: string | number | bigint): `v2:nano:${string}` {
  const value = String(localId);
  if (!/^[1-9]\d*$/.test(value)) throw new Error("Nano task id must be a positive canonical integer.");
  return `v2:nano:${value}`;
}

export function parseNanoTaskRef(raw: unknown): { localId: string; localIdBigInt: bigint; id: `v2:nano:${string}` } {
  if (typeof raw !== "string") throw new Error("Nano task id must be v2:nano:N.");
  const value = raw.trim();
  if (value !== raw) throw new Error("Task id must not contain surrounding whitespace.");
  const match = value.match(/^v2:nano:([1-9]\d*)$/);
  if (!match) {
    if (/^v2:(standard|micro):[1-9][0-9]*$/.test(value)) {
      throw new Error(`Task ${value} is a V2 AZL market id, not nano. Use v2:nano:N.`);
    }
    if (/^\d+$/.test(value)) throw new Error("Bare task id N is illegal. Use v2:nano:N.");
    throw new Error("Invalid nano task id. Use v2:nano:N.");
  }
  return { localId: match[1], localIdBigInt: BigInt(match[1]), id: namespacedNanoTaskId(match[1]) };
}
