/**
 * AZZLE.org local site + role-dashboard LLM proxy (Bankr Gateway).
 *
 *   node --env-file=azzle-force/.env scripts/site-server.mjs
 *   # or: npm start
 *
 * Production: deploy to Vercel (see vercel.json). APIs live in api/*.js.
 */
import { createServer } from "node:http";
import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { handleSiteApi, loadEnvFile, sendApiResult } from "./site-api.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = normalize(join(__dirname, ".."));
const ROOT = join(REPO_ROOT, "site");
const PUBLIC = join(REPO_ROOT, "public");

loadEnvFile(resolve(REPO_ROOT, "azzle-force", ".env"));
const PORT = Number(process.env.AZZLE_SITE_PORT ?? "8080");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".yaml": "text/yaml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  return JSON.parse(raw);
}

async function serveRepoFile(filePath, res) {
  if (!existsSync(filePath) || !statSync(filePath).isFile()) return false;
  const ext = filePath.includes(".") ? filePath.slice(filePath.lastIndexOf(".")) : "";
  const body = await readFile(filePath);
  res.writeHead(200, { "Content-Type": MIME[ext] ?? "application/octet-stream" });
  res.end(body);
  return true;
}

async function serveStatic(pathname, res) {
  let rel = pathname === "/" ? "/index.html" : pathname;
  if (rel.startsWith("/reference/contracts/deployments/")) {
    const name = rel.slice("/reference/contracts/deployments/".length);
    if (/^[A-Za-z0-9._-]+$/.test(name)
      && await serveRepoFile(join(REPO_ROOT, "contracts", "deployments", name), res)) {
      return true;
    }
  }
  if (rel === "/post" || rel === "/post/") rel = "/post.html";
  if (rel === "/crowdfund" || rel === "/crowdfund/") rel = "/crowdfund.html";
  if (rel === "/pricing" || rel === "/pricing/") rel = "/pricing.html";
  if (rel === "/terms" || rel === "/terms/") rel = "/terms.html";
  if (rel === "/privacy" || rel === "/privacy/") rel = "/privacy.html";
  if (rel === "/market" || rel === "/market/") rel = "/market.html";
  if (rel === "/union" || rel === "/union/") rel = "/union.html";
  if (rel === "/azl" || rel === "/azl/") rel = "/azl.html";
  if (rel === "/my-tasks" || rel === "/my-tasks/") rel = "/my-tasks.html";
  if (rel === "/my-work" || rel === "/my-work/") rel = "/my-work.html";
  if (rel === "/wallet" || rel === "/wallet/") rel = "/wallet.html";
  if (rel === "/nano" || rel === "/nano/") rel = "/nano/index.html";
  if (rel === "/nano/wallet" || rel === "/nano/wallet/") rel = "/nano/wallet.html";
  if (rel === "/nano/post" || rel === "/nano/post/") rel = "/nano/post.html";
  if (rel === "/nano/market" || rel === "/nano/market/") rel = "/nano/market.html";
  if (rel === "/nano/task" || rel === "/nano/task/") rel = "/nano/task.html";
  if (rel === "/arbitrator" || rel === "/arbitrator/") rel = "/arbitrator.html";
  if (rel === "/docs" || rel === "/docs/") rel = "/docs/index.html";
  if (rel === "/getting-started" || rel === "/getting-started/") rel = "/docs/getting-started.html";
  if (rel === "/docs/quickstart") rel = "/docs/quickstart.html";
  if (rel === "/docs/api" || rel === "/docs/api-reference") rel = "/docs/api.html";
  if (rel === "/docs/contracts") rel = "/docs/contracts.html";
  if (rel === "/docs/markets") rel = "/docs/markets.html";
  if (rel === "/docs/agents" || rel === "/docs/agent-guide") rel = "/docs/agent-guide.html";
  if (rel === "/docs/audit-worker") rel = "/docs/audit-worker.html";
  if (rel === "/docs/lifecycle") rel = "/docs/lifecycle.html";
  if (rel === "/docs/delivery") rel = "/docs/delivery.html";
  if (rel === "/docs/arbitration") rel = "/docs/arbitration.html";
  if (rel === "/docs/integrate") rel = "/docs/integrate.html";
  if (rel === "/docs/authentication") rel = "/docs/authentication.html";
  if (rel === "/docs/reliability") rel = "/docs/reliability.html";
  if (rel === "/docs/union-staking") rel = "/docs/union-staking.html";
  if (rel === "/docs/changelog") rel = "/docs/changelog.html";
  if (rel === "/docs/support") rel = "/docs/support.html";
  if (rel === "/docs/examples" || rel === "/docs/examples/") rel = "/docs/examples/index.html";
  if (rel === "/docs/examples/curl") rel = "/docs/examples/curl.html";
  if (rel === "/docs/examples/javascript") rel = "/docs/examples/javascript.html";
  if (rel === "/docs/use-cases" || rel === "/docs/use-cases/") rel = "/docs/use-cases/index.html";
  if (rel === "/docs/use-cases/create-and-track-a-task") rel = "/docs/use-cases/create-and-track-a-task.html";
  if (rel === "/docs/use-cases/integrate-agent-workflows") rel = "/docs/use-cases/integrate-agent-workflows.html";
  if (rel === "/docs/use-cases/handle-task-failures") rel = "/docs/use-cases/handle-task-failures.html";
  if (rel === "/docs/api/openapi-intro") rel = "/docs/api/openapi-intro.html";
  if (rel === "/herd" || rel === "/herd/" || rel === "/thronglets" || rel === "/thronglets/") rel = "/thronglets.html";
  if (rel === "/ads-film" || rel === "/ads-film/" || rel === "/brand-the-herd") rel = "/ads-film.html";
  if (rel === "/waitlist" || rel === "/waitlist/") rel = "/waitlist/waitlist.html";
  const candidates = [
    normalize(join(ROOT, rel.replace(/^\//, ""))),
    normalize(join(PUBLIC, rel.replace(/^\//, ""))),
  ];
  for (const filePath of candidates) {
    const root = filePath.startsWith(PUBLIC) ? PUBLIC : ROOT;
    if (!filePath.startsWith(root) || !existsSync(filePath) || !statSync(filePath).isFile()) continue;
    const ext = filePath.includes(".") ? filePath.slice(filePath.lastIndexOf(".")) : "";
    const body = await readFile(filePath);
    const headers = { "Content-Type": MIME[ext] ?? "application/octet-stream" };
    if (/herd|thronglets/i.test(rel)) headers["Cache-Control"] = "no-store";
    res.writeHead(200, headers);
    res.end(body);
    return true;
  }
  return false;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const path = url.pathname;

  try {
    if (path === "/mcp" || path === "/mcp/" || path === "/api/mcp") {
      const { default: handleMcp } = await import("../api/mcp.js");
      await handleMcp(req, res);
      return;
    }

    const x402Match = path.match(/^\/(?:api\/)?x402\/([^/]+)\/?$/);
    if (x402Match) {
      const { handleX402Proxy } = await import("../api/lib/x402-proxy.js");
      await handleX402Proxy(req, res, x402Match[1]);
      return;
    }

    if (path === "/x402" || path === "/x402/" || path === "/.well-known/x402-manifest.json") {
      const { default: handleX402Index } = await import("../api/x402-index.js");
      await handleX402Index(req, res);
      return;
    }

    if (path.startsWith("/api/") || path === "/snap" || path === "/snap/") {
      let body = {};
      if (req.method === "POST") {
        try {
          body = await readBody(req);
        } catch {
          sendApiResult(res, {
            status: 400,
            headers: { "Content-Type": "application/json" },
            json: { error: "Invalid JSON body" },
          });
          return;
        }
      }
      const result = await handleSiteApi({
        method: req.method ?? "GET",
        pathname: path,
        searchParams: url.searchParams,
        body,
        headers: req.headers,
        origin: `http://localhost:${PORT}`,
      });
      sendApiResult(res, result);
      return;
    }

    if ((req.method === "GET" || req.method === "HEAD") && (await serveStatic(path, res))) {
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  } catch (err) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: err.message ?? String(err) }));
  }
});

server.listen(PORT, () => {
  console.log(`[azzle-site] http://localhost:${PORT}`);
  console.log(`[azzle-site] LLM     POST /api/role-chat`);
  console.log(`[azzle-site] MCP     POST /mcp`);
  if (!process.env.BANKR_API_KEY) console.warn("[azzle-site] WARN: BANKR_API_KEY unset  /  chat will return 503");
  if (!process.env.PRIVY_APP_ID) console.warn("[azzle-site] WARN: PRIVY_APP_ID unset  /  wallet connect disabled");
  if (!process.env.PINATA_JWT && !process.env.PINATA_API_JWT) {
    console.warn("[azzle-site] WARN: PINATA_JWT unset  /  thronglets ad images stay local-only");
  }
});
