/**
 * Normalize every docs HTML page to the shared shell + IA.
 * Run: node scripts/patch-docs-shell.mjs
 */
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDocsSidebarFragment } from "./docs-sidebar-fragment.mjs";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const docsDir = join(root, "site", "docs");

const SIDEBAR = `  <aside class="docs-sidebar">
    <div class="docs-sidebar-head">
      <span class="docs-sidebar-kicker">Docs</span>
      <a href="/docs/" class="docs-sidebar-title">Documentation</a>
    </div>
    <button type="button" class="docs-sidebar-toggle" aria-expanded="false" aria-controls="docs-sidebar-nav">
      <span>Documentation menu</span>
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
    </button>
    <div class="docs-sidebar-backdrop" hidden data-docs-sidebar-close></div>
    <nav class="docs-sidebar-nav" id="docs-sidebar-nav" aria-label="Documentation">
      <!-- filled by docs-shell.js from docs-nav.js -->
    </nav>
    <div class="docs-sidebar-foot">
      <a href="/market" class="docs-sidebar-market">Open market →</a>
    </div>
  </aside>`;

async function walk(dir) {
  const out = [];
  for (const name of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, name.name);
    if (name.isDirectory()) {
      if (name.name === "diagrams") continue;
      out.push(...(await walk(p)));
    } else if (name.name.endsWith(".html") && !name.name.startsWith("_")) out.push(p);
  }
  return out;
}

function stripWeirdSlash(s) {
  return s.replace(/  \/  /g, " — ").replace(/ \/ /g, " · ");
}

function ensureScripts(html) {
  let out = html;
  if (!out.includes('src="/docs-nav.js"')) {
    out = out.replace(
      '<script src="/docs-shell.js"></script>',
      '<script src="/docs-nav.js"></script>\n<script src="/docs-shell.js"></script>'
    );
  }
  if (!out.includes('src="/docs-shell.js"')) {
    out = out.replace("</body>", '<script src="/docs-nav.js"></script>\n<script src="/docs-shell.js"></script>\n</body>');
  }
  if (!out.includes('src="/docs-bg.js"')) {
    out = out.replace("</body>", '  <script src="/docs-bg.js"></script>\n</body>');
  }
  // theme-toggle is injected by docs-shell; drop duplicate body tags if present after shell
  out = out.replace(/\n?\s*<script src="\/theme-toggle\.js"><\/script>/g, "");
  return out;
}

function replaceSidebar(html) {
  return html.replace(
    /<aside class="docs-sidebar">[\s\S]*?<\/aside>/,
    SIDEBAR
  );
}

function addTocHost(html) {
  if (html.includes('class="docs-toc"')) return html;
  return html.replace(
    /<\/div>\s*(?=<script src="\/docs-nav\.js"|<script src="\/docs-shell\.js")/,
    `  <aside class="docs-toc" aria-label="On this page">
    <p class="docs-toc-label">On this page</p>
    <nav class="docs-toc-nav"></nav>
  </aside>
</div>

`
  );
}

function extractText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const files = await walk(docsDir);
const search = [];

for (const file of files) {
  let html = await readFile(file, "utf8");
  if (!html.includes('class="page-docs"') && !html.includes("page-docs")) continue;

  html = replaceSidebar(html);
  html = ensureScripts(html);
  html = addTocHost(html);

  // Tighten title separators in <title> / og only lightly
  html = html.replace(/<title>([^<]*)<\/title>/, (_, t) => `<title>${stripWeirdSlash(t)}</title>`);

  // Foot CTA: Nano page prefers Open Nano
  if (html.includes('data-docs-page="nano"')) {
    html = html.replace(
      /<a href="\/market" class="docs-sidebar-market">Open market →<\/a>/,
      '<a href="/nano" class="docs-sidebar-market">Open Nano →</a>'
    );
  }

  await writeFile(file, html);

  const idMatch = html.match(/data-docs-page="([^"]+)"/);
  const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const descMatch = html.match(/name="description" content="([^"]*)"/);
  if (idMatch && titleMatch) {
    const title = titleMatch[1].replace(/<[^>]+>/g, "").trim();
    const rel = "/" + relative(join(root, "site"), file).replace(/\\/g, "/");
    const href = rel.endsWith("/index.html")
      ? rel.replace(/index\.html$/, "")
      : rel;
    const body = extractText(html);
    search.push({
      id: idMatch[1],
      href: href.startsWith("/docs") ? href : "/docs/" + relative(docsDir, file).replace(/\\/g, "/"),
      title,
      section: descMatch ? "Docs" : "Docs",
      excerpt: (descMatch ? descMatch[1] : body).slice(0, 180),
    });
  }
  console.log("patched", relative(root, file));
}

// Enrich search sections from docs-nav if available
const navPath = join(root, "site", "docs-nav.js");
const navSrc = await readFile(navPath, "utf8");
const idToSection = {};
for (const m of navSrc.matchAll(/id:\s*"([^"]+)"[\s\S]*?section:\s*"([^"]+)"/g)) {
  idToSection[m[1]] = m[2];
}
for (const row of search) {
  if (idToSection[row.id]) row.section = idToSection[row.id];
}

await writeFile(join(docsDir, "search-index.json"), JSON.stringify(search, null, 2) + "\n");
const fragment = await buildDocsSidebarFragment(root);
await writeFile(join(docsDir, "_sidebar-nav.fragment.html"), fragment);
console.log("wrote search-index.json (", search.length, "pages)");
