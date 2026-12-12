import host from "./x402-host.json" with { type: "json" };

/**
 * Settlement mode for the paid /x402/* routes.
 *
 * Default (no CDP credentials): requests are proxied to Bankr x402 Cloud and Bankr's
 * facilitator settles them. Nothing here changes that path.
 *
 * Opt-in: when BOTH CDP_API_KEY_ID and CDP_API_KEY_SECRET are set, Azzle serves the routes
 * itself and verifies/settles through the Coinbase CDP facilitator, which is what the CDP
 * Bazaar / Agentic Market indexes.
 */
export function isCdpEnabled(env = process.env) {
  return Boolean(String(env.CDP_API_KEY_ID ?? "").trim() && String(env.CDP_API_KEY_SECRET ?? "").trim());
}

/**
 * Receiving address for the CDP path.
 * 1. X402_PAY_TO (env), when it is a valid 0x address
 * 2. host.wallet from api/lib/x402-host.json (also the address the /x402 discovery document
 *    advertises; same value as agents/x402-cloud/host.json)
 */
export function resolvePayTo(env = process.env) {
  const fromEnv = String(env.X402_PAY_TO ?? "").trim();
  if (fromEnv) {
    if (!/^0x[a-fA-F0-9]{40}$/.test(fromEnv)) throw new Error("X402_PAY_TO must be a 0x address");
    return fromEnv;
  }
  return host.wallet;
}
