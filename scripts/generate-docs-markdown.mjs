/**
 * Generate plain-text Markdown siblings for every docs HTML page.
 * Run: node scripts/generate-docs-markdown.mjs
 */
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import { join, dirname, relative, basename } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const docsDir = join(root, "site", "docs");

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

function decode(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripTags(s) {
  return decode(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
}

function htmlMainToMarkdown(html) {
  const mainMatch = html.match(/<main class="docs-main"[^>]*>([\s\S]*?)<\/main>/i);
  if (!mainMatch) return null;
  let body = mainMatch[1];
  body = body
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<nav class="docs-breadcrumbs"[\s\S]*?<\/nav>/gi, "")
    .replace(/<p class="docs-crumb"[\s\S]*?<\/p>/gi, "")
    .replace(/<p class="docs-section-label"[\s\S]*?<\/p>/gi, "")
    .replace(/<div class="docs-page-actions"[\s\S]*?<\/div>/gi, "")
    .replace(/<nav class="docs-pager"[\s\S]*?<\/nav>/gi, "")
    .replace(/<figure class="docs-diagram-frame"[\s\S]*?<\/figure>/gi, (fig) => {
      const title = /title="([^"]+)"/.exec(fig)?.[1] || /aria-label="([^"]+)"/.exec(fig)?.[1] || "diagram";
      const src = /data="([^"]+\.svg)"/.exec(fig)?.[1] || /src="([^"]+\.svg)"/.exec(fig)?.[1] || "";
      const cap = /<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i.exec(fig);
      let out = `\n![${stripTags(title)}](${src})\n\n`;
      if (cap) out += stripTags(cap[1]) + "\n\n";
      return out;
    });

  const blocks = [];
  const re =
    /<(h1|h2|h3|p|li|pre|div class="docs-pre"[^>]*>[\s\S]*?<pre|table|ul|ol)([^>]*)>([\s\S]*?)<\/\1>/gi;
  // Simpler sequential pass
  body = body.replace(/<div class="docs-pre"[\s\S]*?<div class="docs-pre-label"[\s\S]*?<\/div>\s*<pre>([\s\S]*?)<\/pre>\s*<\/div>/gi, (_, code) => {
    blocks.push("```\n" + decode(code.replace(/<[^>]+>/g, "")).replace(/\n$/, "") + "\n```\n");
    return `\n@@BLOCK${blocks.length - 1}@@\n`;
  });
  body = body.replace(/<pre>([\s\S]*?)<\/pre>/gi, (_, code) => {
    blocks.push("```\n" + decode(code.replace(/<[^>]+>/g, "")).replace(/\n$/, "") + "\n```\n");
    return `\n@@BLOCK${blocks.length - 1}@@\n`;
  });

  let md = body
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (_, t) => `# ${stripTags(t)}\n\n`)
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_, t) => `## ${stripTags(t)}\n\n`)
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_, t) => `### ${stripTags(t)}\n\n`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, t) => `- ${stripTags(t)}\n`)
    .replace(/<(ul|ol)[^>]*>/gi, "\n")
    .replace(/<\/(ul|ol)>/gi, "\n")
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_, t) => `${stripTags(t)}\n\n`)
    .replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, t) => `[${stripTags(t)}](${href})`)
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, t) => `\`${stripTags(t)}\``)
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, (_, t) => `**${stripTags(t)}**`)
    .replace(/<[^>]+>/g, " ")
    .replace(/\n{3,}/g, "\n\n");

  md = md.replace(/@@BLOCK(\d+)@@/g, (_, i) => "\n" + blocks[Number(i)] + "\n");
  md = decode(md)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const title = stripTags((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [, "Docs"])[1]);
  const canonical = (html.match(/rel="canonical" href="([^"]+)"/) || [, ""])[1];
  const header =
    `---\ntitle: ${JSON.stringify(title)}\ncanonical: ${canonical}\n---\n\n`;
  return header + md + "\n";
}

const files = await walk(docsDir);
let n = 0;
const searchExtra = [];
for (const file of files) {
  const html = await readFile(file, "utf8");
  if (!html.includes("page-docs")) continue;
  const md = htmlMainToMarkdown(html);
  if (!md) continue;
  const out = file.replace(/\.html$/, ".md");
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, md);
  n++;

  const headings = [...md.matchAll(/^##?\s+(.+)$/gm)].map((m) => m[1]);
  const id = /data-docs-page="([^"]+)"/.exec(html)?.[1];
  if (id) {
    searchExtra.push({ id, headings, excerpt: md.replace(/^---[\s\S]*?---\s*/, "").slice(0, 220) });
  }
  console.log("md", relative(root, out));
}

// Enrich search index
const indexPath = join(docsDir, "search-index.json");
try {
  const index = JSON.parse(await readFile(indexPath, "utf8"));
  const byId = Object.fromEntries(searchExtra.map((r) => [r.id, r]));
  for (const row of index) {
    const extra = byId[row.id];
    if (extra) {
      row.headings = extra.headings;
      if (extra.excerpt) row.excerpt = extra.excerpt.replace(/\s+/g, " ").trim().slice(0, 200);
    }
  }
  await writeFile(indexPath, JSON.stringify(index, null, 2) + "\n");
} catch (_) {}

console.log(`wrote ${n} markdown pages`);
