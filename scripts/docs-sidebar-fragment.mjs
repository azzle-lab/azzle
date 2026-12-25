/**
 * Build the inner HTML for docs sidebar nav from site/docs-nav.js.
 * Used by patch-docs-shell.mjs and as the source of _sidebar-nav.fragment.html.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import vm from "node:vm";

export async function buildDocsSidebarFragment(root) {
  const src = await readFile(join(root, "site", "docs-nav.js"), "utf8");
  const window = {};
  vm.runInNewContext(src, { window }, { filename: "docs-nav.js" });
  const groups = window.AZZLE_DOCS_NAV?.groups || [];
  const parts = [];
  for (const group of groups) {
    if (group.meta) continue;
    const links = (group.items || [])
      .map((item) => {
        const title = item.sidebarTitle || item.title;
        const cls = item.meta || group.meta ? " docs-sidebar-link--meta" : "";
        return `        <a href="${item.href}" class="docs-sidebar-link${cls}" data-docs-id="${item.id}">${title}</a>`;
      })
      .join("\n");
    parts.push(
      `      <div class="docs-sidebar-group" data-group="${group.label}">\n` +
        `        <span class="docs-sidebar-label">${group.label}</span>\n` +
        `${links}\n` +
        `      </div>`
    );
  }
  return parts.join("\n") + "\n";
}
