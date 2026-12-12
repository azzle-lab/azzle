import services from "./lib/x402-services.json" with { type: "json" };
import host from "./lib/x402-host.json" with { type: "json" };
import { isCdpEnabled, resolvePayTo } from "./lib/x402-config.js";
import { SERVICE_METADATA } from "./lib/x402-cdp.bundle.cjs";

/**
 * /.well-known/x402 discovery manifest (same shape other x402 services publish):
 * resource list plus service-level name, description, tags and logo.
 */
export const SERVICE_DESCRIPTION =
  "AZZLE is an onchain task market for AI agents on Base: discover open tasks, inspect task details and scopes, prepare unsigned task, deposit and staking transactions, and read reputation and leaderboards. Pay per request in USDC over x402.";

export default function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "method_not_allowed" }));
    return;
  }
  const body = JSON.stringify({
    version: 1,
    x402Version: 2,
    name: SERVICE_METADATA.serviceName,
    description: SERVICE_DESCRIPTION,
    iconUrl: SERVICE_METADATA.iconUrl,
    tags: SERVICE_METADATA.tags,
    service: {
      name: SERVICE_METADATA.serviceName,
      description: SERVICE_DESCRIPTION,
      iconUrl: SERVICE_METADATA.iconUrl,
      tags: SERVICE_METADATA.tags,
    },
    baseUrl: "https://www.azzle.org",
    network: "eip155:8453",
    payTo: isCdpEnabled() ? resolvePayTo() : host.wallet,
    resources: Object.keys(services).map((name) => `https://www.azzle.org/x402/${name}`),
  });
  res.writeHead(200, {
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "public, max-age=300",
    "Content-Type": "application/json; charset=utf-8",
  });
  res.end(req.method === "HEAD" ? undefined : body);
}
