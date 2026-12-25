/**
 * Vercel build  /  wallet bundle + static site into public/
 * Stages in .vercel-static first, then swaps in (avoids Vercel reading public/ mid-build).
 */
import * as esbuild from "esbuild";
import { access, cp, mkdir, rename, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const site = join(root, "site");
const out = join(root, "public");
const stage = join(root, ".vercel-static");
const referenceSources = [
  ["BOOTSTRAP.md", "reference/BOOTSTRAP.md"],
  ["MASTERSKILL.md", "reference/MASTERSKILL.md"],
  ["AGENTS.md", "reference/AGENTS.md"],
  ["CHANGELOG.md", "reference/CHANGELOG.md"],
  ["SECURITY.md", "reference/SECURITY.md"],
  ["SPEEDPATH.md", "reference/SPEEDPATH.md"],
  ["contracts/deployments", "reference/contracts/deployments"],
  ["contracts/src/v2", "reference/contracts/src/v2"],
  ["protocol", "reference/protocol"],
  ["arbitration", "reference/arbitration"],
  ["launch-skills", "reference/launch-skills"],
  ["docs", "reference/docs"],
  ["agents/x402-cloud", "reference/agents/x402-cloud"],
  ["xmtp-spec", "reference/xmtp-spec"],
];

const STATIC = [
  "index.html",
  "post.html",
  "crowdfund.html",
  "crowdfund.js",
  "social-card.js",
  "waitbar.js",
  "pricing.html",
  "terms.html",
  "privacy.html",
  "market.html",
  "union.html",
  "azl.html",
  "my-tasks.html",
  "my-work.html",
  "wallet.html",
  "role-dashboard.css",
  "role-dashboard.js",
  "home-parallax.js",
  "infoboard.js",
  "home-quicknav.js",
  "hire-demo.js",
  "site-theme.css",
  "post-checkout.js",
  "markets.js",
  "market.js",
  "union.js",
  "azl.js",
  "azl-nav-ticker.js",
  "my-tasks.js",
  "my-work.js",
  "wallet-page.js",
  "aeon.png",
  "bankr.png",
  "xmtp.png",
  "azzletype.png",
  "azzlelogo.png",
  "azzlewordmark.png",
  "baselogo.png",
  "GitHub_Invertocat_White.png",
  "npm_logo.png",
  "npm_logo.png",
  "favicon.ico",
  "og.png",
  "icon.svg",
  "wordmark.svg",
  "wordmark.png",
  "docs.css",
  "brand-guidelines.html",
  "brand-guidelines.css",
  "brandguideazzle.png",
  "azzletypee.png",
  "fonts/ClashDisplay.ttf",
  "llms.html",
  "llms.css",
  "og-llms.png",
  "llms.txt",
  "openapi.yaml",
  "sitemap.xml",
  "robots.txt",
  "docs-shell.js",
  "docs-nav.js",
  "theme-init.js",
  "theme-toggle.js",
  "docs-bg.js",
  "ascii-beach-waves.js",
  "inbox-dock.js",
  "arbitrator.html",
  "arbitrator.css",
  "arbitrator.js",
  "thronglets.html",
  "thronglets.css",
  "thronglets.js",
  "thronglets-model.js",
  "ads-film.html",
  "smolthrong.png",
  "smolthrongscreams.png",
  "noggles.png",
  "nano.css",
];

async function copyDirRecursive(srcDir, destDir) {
  await mkdir(destDir, { recursive: true });
  for (const name of await readdir(srcDir)) {
    const src = join(srcDir, name);
    const dest = join(destDir, name);
    if ((await stat(src)).isDirectory()) {
      await copyDirRecursive(src, dest);
    } else {
      await cp(src, dest);
    }
  }
}

async function requireFile(name) {
  const src = join(site, name);
  try {
    await access(src, constants.R_OK);
  } catch {
    throw new Error(`[vercel-build] Missing required file: ${name} (not in repo checkout?)`);
  }
  return src;
}

async function injectThemeScripts(dir) {
  for (const name of await readdir(dir)) {
    const path = join(dir, name);
    if ((await stat(path)).isDirectory()) {
      await injectThemeScripts(path);
      continue;
    }
    if (!name.endsWith(".html")) continue;
    let html = await readFile(path, "utf8");
    if (!html.includes('src="/theme-init.js"')) {
      html = html.replace("</head>", '  <script src="/theme-init.js"></script>\n</head>');
    }
    if (!html.includes('src="/theme-toggle.js"') && !html.includes('src="theme-toggle.js"')) {
      html = html.replace("</body>", '  <script src="/theme-toggle.js"></script>\n</body>');
    }
    if (html.includes('class="page-docs"') && !html.includes('src="/docs-bg.js"')) {
      html = html.replace("</body>", '  <script src="/docs-bg.js"></script>\n</body>');
    }
    await writeFile(path, html, "utf8");
  }
}

await rm(stage, { recursive: true, force: true });
await mkdir(stage, { recursive: true });

await import("./sync-manifest-surfaces.mjs");
await import("./sync-x402-handlers.mjs");
await import("./sync-site-contract-addresses.mjs");
await import("./sync-announcement-bar.mjs");
await import("./sync-docs-nav.mjs");
await import("./verify-v2-site-config.mjs");
await import("./verify-v2-docs.mjs");

for (const name of STATIC) {
  const src = await requireFile(name);
  await cp(src, join(stage, name));
}

for (const [source, destination] of referenceSources) {
  const src = join(root, source);
  const dest = join(stage, destination);
  if ((await stat(src)).isDirectory()) {
    await copyDirRecursive(src, dest);
  } else {
    await mkdir(dirname(dest), { recursive: true });
    await cp(src, dest);
  }
}
console.log("[vercel-build] source references copied");

const schemasDir = join(stage, "reference", "xmtp-spec", "schemas");
const schemaNames = (await readdir(schemasDir))
  .filter((name) => name.endsWith(".json"))
  .sort();
await writeFile(
  join(schemasDir, "index.html"),
  `<!doctype html><meta charset="utf-8"><title>AZZLE XMTP schemas</title><h1>AZZLE XMTP schemas</h1><ul>${schemaNames
    .map((name) => `<li><a href="${name}">${name}</a></li>`)
    .join("")}</ul>`,
  "utf8"
);

const docsDir = join(site, "docs");
try {
  await access(docsDir, constants.R_OK);
  // Refresh Markdown siblings + search index before staging docs/
  try {
    const { spawnSync } = await import("node:child_process");
    const gen = spawnSync(process.execPath, [join(root, "scripts", "generate-docs-markdown.mjs")], {
      cwd: root,
      encoding: "utf8",
    });
    if (gen.status !== 0) {
      console.warn("[vercel-build] WARN: generate-docs-markdown failed", gen.stderr || gen.stdout);
    } else {
      console.log("[vercel-build] docs markdown siblings refreshed");
    }
  } catch (err) {
    console.warn("[vercel-build] WARN: could not refresh docs markdown", err?.message || err);
  }
  await copyDirRecursive(docsDir, join(stage, "docs"));
  console.log("[vercel-build] docs/ copied");
} catch {
  console.warn("[vercel-build] WARN: site/docs/ missing  /  developer docs not staged");
}

const waitlistDir = join(site, "waitlist");
try {
  await access(waitlistDir, constants.R_OK);
  await copyDirRecursive(waitlistDir, join(stage, "waitlist"));
  console.log("[vercel-build] waitlist/ copied");
} catch {
  console.warn("[vercel-build] WARN: site/waitlist/ missing  /  waitlist page not staged");
}

const ogDir = join(site, "og");
try {
  await access(ogDir, constants.R_OK);
  await copyDirRecursive(ogDir, join(stage, "og"));
  console.log("[vercel-build] branded OG images copied");
} catch {
  console.warn("[vercel-build] WARN: site/og/ missing  /  OG images not staged");
}

await esbuild.build({
  entryPoints: [join(root, "src", "wallet-entry.jsx")],
  bundle: true,
  format: "esm",
  outfile: join(stage, "role-wallet.bundle.js"),
  jsx: "automatic",
  target: ["es2022", "chrome109", "firefox109", "safari16"],
  logLevel: "warning",
});

await esbuild.build({
  entryPoints: [join(root, "src", "nano-app.mjs")],
  bundle: true,
  format: "esm",
  outfile: join(stage, "nano.bundle.js"),
  target: ["es2022", "chrome109", "firefox109", "safari16"],
  logLevel: "warning",
});

await esbuild.build({
  entryPoints: [join(root, "src", "nano-market-read.mjs")],
  bundle: true,
  format: "esm",
  outfile: join(stage, "nano-market.bundle.js"),
  target: ["es2022", "chrome109", "firefox109", "safari16"],
  logLevel: "warning",
});

const nanoDir = join(site, "nano");
try {
  await access(nanoDir, constants.R_OK);
  await copyDirRecursive(nanoDir, join(stage, "nano"));
  console.log("[vercel-build] nano/ copied");
} catch {
  console.warn("[vercel-build] WARN: site/nano/ missing");
}

await injectThemeScripts(stage);

await esbuild.build({
  entryPoints: [join(root, "src", "wallet-qr.mjs")],
  bundle: true,
  format: "iife",
  outfile: join(stage, "wallet-qr.js"),
  target: ["es2022", "chrome109", "firefox109", "safari16"],
  logLevel: "warning",
});

const privyAppId = process.env.PRIVY_APP_ID ?? "";
const privyClientId = process.env.PRIVY_CLIENT_ID ?? "";
if (privyAppId) {
  await writeFile(
    join(stage, "privy-config.json"),
    JSON.stringify({ privyAppId, privyClientId }, null, 2),
    "utf8"
  );
  console.log("[vercel-build] privy-config.json written");
} else {
  console.warn("[vercel-build] WARN: PRIVY_APP_ID unset  /  Sign in will stay disabled");
}

await rm(out, { recursive: true, force: true });
await rename(stage, out);

console.log("[vercel-build] public/ ready (" + STATIC.length + " static files + wallet bundles)");
