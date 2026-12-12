/**
 * Opt-in x402 seller path settled by the Coinbase CDP facilitator.
 *
 * Active only when CDP_API_KEY_ID and CDP_API_KEY_SECRET are set (see x402-config.js).
 * Flow per request: 402 challenge (with bazaar discovery extension) -> CDP verify -> run the
 * x402 Cloud handler -> CDP settle -> response. Settlement happens only for handler
 * responses below 400. After the first settled payment CDP indexes the route in the Bazaar.
 */
import {
  FacilitatorResponseError,
  HTTPFacilitatorClient,
  getFacilitatorResponseError,
  prepareHttpServer,
  withPrivateCacheControl,
  x402HTTPResourceServer,
  x402ResourceServer,
} from "@x402/core/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { bazaarResourceServerExtension, validateBazaarRouteExtensions } from "@x402/extensions/bazaar";
import services from "./x402-services.json" with { type: "json" };
import { generateCdpJwt } from "./cdp-jwt.js";
import { resolvePayTo } from "./x402-config.js";
import { X402_CORS } from "./x402-v2.js";

export const CDP_FACILITATOR_URL = "https://api.cdp.coinbase.com/platform/v2/x402";
export const BASE_MAINNET = "eip155:8453";

function priceString(service) {
  return `$${Number(service.price)}`;
}

// Service-level metadata shown by Agentic Market / CDP Bazaar: serviceName replaces the bare
// domain as the listing name, iconUrl (PNG/JPEG/WebP/GIF, not SVG) becomes the logo, tags feed
// search. The catalog picks these up from the 402 resource on the next settled CDP payment.
export const SERVICE_METADATA = {
  serviceName: "AZZLE",
  iconUrl: "https://www.azzle.org/azzlelogo.png",
  tags: ["azzle", "tasks", "agents", "marketplace", "base"],
};
/** Build x402 route config for every service, keyed "METHOD /x402/<service>". */
export function buildRoutes({ payTo, serviceDefs = services } = {}) {
  const routes = {};
  for (const [name, def] of Object.entries(serviceDefs)) {
    const bazaar = def.extensions?.bazaar;
    const bazaarMethod = String(bazaar?.info?.input?.method ?? def.methods[0]).toUpperCase();
    for (const method of def.methods) {
      const route = {
        accepts: {
          scheme: "exact",
          network: BASE_MAINNET,
          price: priceString(def),
          payTo,
          maxTimeoutSeconds: 60,
        },
        description: def.description,
        mimeType: def.mimeType || "application/json",
        ...SERVICE_METADATA,
      };
      // The existing bazaar declaration describes one method (POST for prepare endpoints that
      // accept both). Attach it to that method only so the indexed method matches its schema.
      if (bazaar && method.toUpperCase() === bazaarMethod) route.extensions = { bazaar };
      routes[`${method.toUpperCase()} /x402/${name}`] = route;
    }
  }
  return routes;
}

/** CDP facilitator client with JWT auth (same wiring as @coinbase/cdp-sdk's createCdpFacilitatorClient, with a local JWT signer). */
export function createCdpFacilitator(env = process.env, url = CDP_FACILITATOR_URL) {
  const apiKeyId = String(env.CDP_API_KEY_ID ?? "").trim();
  const apiKeySecret = String(env.CDP_API_KEY_SECRET ?? "").trim();
  if (!apiKeyId || !apiKeySecret) throw new Error("CDP_API_KEY_ID and CDP_API_KEY_SECRET are required");
  const parsed = new URL(url);
  const base = parsed.pathname.replace(/\/$/, "");
  const auth = async (path, method = "POST") => ({
    Authorization: `Bearer ${generateCdpJwt({
      apiKeyId,
      apiKeySecret,
      requestMethod: method,
      requestHost: parsed.host,
      requestPath: path,
    })}`,
  });
  return new HTTPFacilitatorClient({
    url,
    createAuthHeaders: async () => {
      const [verify, settle, supported] = await Promise.all([
        auth(`${base}/verify`),
        auth(`${base}/settle`),
        auth(`${base}/supported`, "GET"),
      ]);
      return { verify, settle, supported };
    },
  });
}

function nodeAdapter(req, origin) {
  const url = new URL(req.url || "/", origin);
  const query = () => {
    const out = {};
    for (const key of new Set(url.searchParams.keys())) {
      const all = url.searchParams.getAll(key);
      out[key] = all.length > 1 ? all : all[0];
    }
    return out;
  };
  const header = (name) => {
    const value = req.headers?.[name.toLowerCase()];
    return Array.isArray(value) ? value[0] : value;
  };
  return {
    getHeader: header,
    getMethod: () => req.method,
    getPath: () => url.pathname,
    // Canonical resource URL without the query string, so each route is indexed once.
    getUrl: () => `${url.origin}${url.pathname}`,
    getAcceptHeader: () => header("accept") || "",
    getUserAgent: () => header("user-agent") || "",
    getQueryParams: query,
    getQueryParam: (name) => query()[name],
    getBody: () => req.body,
  };
}

function publicOrigin(req) {
  const header = (name) => {
    const value = req.headers?.[name];
    return Array.isArray(value) ? value[0] : value;
  };
  const host = String(header("x-forwarded-host") || header("host") || "www.azzle.org").split(",")[0].trim();
  const proto = host.includes("localhost") || host.startsWith("127.")
    ? "http"
    : String(header("x-forwarded-proto") || "https").split(",")[0].trim();
  return `${proto}://${host}`;
}

async function readBody(req) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return null;
  if (req.body != null && typeof req.body !== "string" && !Buffer.isBuffer(req.body)) return JSON.stringify(req.body);
  if (typeof req.body === "string" || Buffer.isBuffer(req.body)) return req.body;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function sendJson(res, status, headers, body) {
  res.writeHead(status, { ...X402_CORS, "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body ?? {}));
}

function sendInstructions(res, response) {
  const headers = { ...X402_CORS, ...response.headers };
  const contentType = String(headers["Content-Type"] ?? headers["content-type"] ?? "");
  const textual = response.isHtml || (contentType.startsWith("text/plain") && typeof response.body === "string");
  res.writeHead(response.status, headers);
  res.end(textual ? String(response.body ?? "") : JSON.stringify(response.body ?? {}));
}

/**
 * Create the CDP-settled request handler.
 * @param {object} options
 * @param {NodeJS.ProcessEnv} [options.env]
 * @param {object} [options.facilitator] x402 facilitator client (injected in tests)
 * @param {(service: string) => Promise<(req: Request) => Promise<Response>>} [options.loadHandler]
 */
export function createCdpX402Handler({ env = process.env, facilitator, loadHandler } = {}) {
  const payTo = resolvePayTo(env);
  const routes = buildRoutes({ payTo });
  const resourceServer = new x402ResourceServer(facilitator ?? createCdpFacilitator(env));
  resourceServer.register(BASE_MAINNET, new ExactEvmScheme());
  resourceServer.registerExtension(bazaarResourceServerExtension);
  validateBazaarRouteExtensions(routes);
  const httpServer = new x402HTTPResourceServer(resourceServer, routes);
  const { init } = prepareHttpServer(httpServer, undefined, true);
  let ready = null;
  const initialize = () => {
    ready ??= init().catch((error) => {
      ready = null;
      throw error;
    });
    return ready;
  };
  const load = loadHandler ?? (async (service) => {
    const { x402Handlers } = await import("../../lib/x402-handlers/registry.mjs");
    const loader = x402Handlers[service];
    if (!loader) return null;
    return (await loader()).default;
  });

  async function handle(req, res, serviceName) {
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, X402_CORS);
        res.end();
        return;
      }
      const service = services[serviceName];
      if (!service) {
        sendJson(res, 404, {}, { error: "unknown_x402_service", service: serviceName });
        return;
      }
      const origin = publicOrigin(req);
      const path = `/x402/${serviceName}`;
      const adapter = nodeAdapter(req, origin);
      const context = {
        adapter,
        path,
        decodedPath: path,
        method: req.method,
        paymentHeader: adapter.getHeader("payment-signature") || adapter.getHeader("x-payment"),
      };
      if (!httpServer.requiresPayment(context)) {
        sendJson(res, 405, { Allow: service.methods.join(", ") }, { error: "method_not_allowed" });
        return;
      }
      await initialize();
      const result = await httpServer.processHTTPRequest(context);
      if (result.type === "payment-error") {
        sendInstructions(res, result.response);
        return;
      }
      if (result.type !== "payment-verified") {
        sendJson(res, 500, {}, { error: "x402_unexpected_state" });
        return;
      }
      const { cancellationDispatcher, beforeHandlerSettlement, paymentPayload, paymentRequirements, declaredExtensions } = result;

      const handler = await load(serviceName);
      if (!handler) {
        await cancellationDispatcher.cancel({ reason: "handler_failed", responseStatus: 404 });
        sendJson(res, 404, {}, { error: "unknown_x402_service", service: serviceName });
        return;
      }
      const target = new URL(req.url || "/", origin);
      const body = await readBody(req);
      const init = { method: req.method, headers: { "user-agent": adapter.getUserAgent() || "azzle-x402" } };
      const contentType = adapter.getHeader("content-type");
      if (contentType) init.headers["content-type"] = contentType;
      if (body && req.method !== "GET" && req.method !== "HEAD") {
        init.body = body;
        if (!init.headers["content-type"]) init.headers["content-type"] = "application/json";
      }
      let response;
      try {
        response = await handler(new Request(`${origin}${path}${target.search}`, init));
      } catch (error) {
        const cancel = await cancellationDispatcher.cancel({ reason: "handler_threw", error });
        const failure = httpServer.createFailurePathSettlementHeaders(cancel, beforeHandlerSettlement, paymentPayload, null);
        sendJson(res, 502, failure ?? {}, { error: "x402_handler_failed" });
        return;
      }
      const buf = Buffer.from(await response.arrayBuffer());
      const responseHeaders = {};
      response.headers.forEach((value, key) => {
        responseHeaders[key] = value;
      });

      if (response.status >= 400) {
        const cancel = await cancellationDispatcher.cancel({ reason: "handler_failed", responseStatus: response.status });
        const failure = httpServer.createFailurePathSettlementHeaders(
          cancel, beforeHandlerSettlement, paymentPayload, responseHeaders["cache-control"] ?? null,
        );
        res.writeHead(response.status, { ...X402_CORS, ...responseHeaders, ...(failure ?? {}) });
        res.end(buf);
        return;
      }

      const settle = await httpServer.processSettlement(
        paymentPayload,
        paymentRequirements,
        declaredExtensions,
        { request: context, responseBody: buf, responseHeaders },
        undefined,
        beforeHandlerSettlement,
      );
      if (!settle.success) {
        sendInstructions(res, settle.response);
        return;
      }
      res.writeHead(response.status, {
        ...X402_CORS,
        ...responseHeaders,
        ...settle.headers,
        "Cache-Control": withPrivateCacheControl(responseHeaders["cache-control"] ?? null),
      });
      res.end(buf);
    } catch (error) {
      const facilitatorError = error instanceof FacilitatorResponseError ? error : getFacilitatorResponseError(error);
      if (facilitatorError) {
        sendJson(res, 502, {}, { error: "x402_facilitator_error", message: facilitatorError.message });
        return;
      }
      sendJson(res, 502, {}, { error: "x402_cdp_unavailable", message: error?.message ?? String(error) });
    }
  }

  return { handle, routes, payTo, httpServer };
}

let shared = null;
export async function handleX402Cdp(req, res, serviceName) {
  try {
    shared ??= createCdpX402Handler();
  } catch (error) {
    sendJson(res, 502, {}, { error: "x402_cdp_unavailable", message: error?.message ?? String(error) });
    return;
  }
  await shared.handle(req, res, serviceName);
}
