/** Shared HTML chrome for new docs stubs. */
export function docsPage({
  id,
  title,
  subtitle,
  description,
  canonical,
  ogImage = "https://azzle.org/og/docs/index.png",
  bodyHtml,
  footCta = { href: "/market", label: "Open market →" },
}) {
  const desc = description || subtitle;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escapeHtml(title)} — AZZLE</title>
<meta name="description" content="${escapeHtml(desc)}"/>
<link rel="canonical" href="${canonical}"/>
<link rel="alternate" type="text/plain" href="https://azzle.org/llms.txt" title="LLM-readable docs index"/>
<link rel="alternate" type="text/markdown" href="${mdAlternate(canonical)}"/>
<link rel="stylesheet" href="/site-theme.css"/>
<link rel="stylesheet" href="/role-dashboard.css"/>
<link rel="stylesheet" href="/docs.css"/>
<link rel="icon" href="/favicon.ico"/>
<meta property="og:type" content="website"/>
<meta property="og:url" content="${canonical}"/>
<meta property="og:site_name" content="AZZLE Protocol"/>
<meta property="og:title" content="${escapeHtml(title)} — AZZLE"/>
<meta property="og:description" content="${escapeHtml(desc)}"/>
<meta name="twitter:card" content="summary_large_image"/>
<meta name="twitter:title" content="${escapeHtml(title)} — AZZLE"/>
<meta name="twitter:description" content="${escapeHtml(desc)}"/>
<meta property="og:image" content="${ogImage}"/>
<meta name="twitter:image" content="${ogImage}"/>
<script src="/theme-init.js"></script>
</head>
<body class="page-docs" data-docs-page="${id}">
<div class="azzle-announcement" role="status"><span>V2 is live🥳 Stake your AZL on <a href="/union">azzle.org/union</a></span></div>
<nav class="azzle-nav" aria-label="Site">
  <a href="/" class="azzle-nav-logo"><img src="/azzlewordmark.png" alt="AZZLE" height="24"/></a>
  <div class="azzle-nav-center">
    <ul class="azzle-nav-app">
      <li><a href="/docs/" class="azzle-nav-on">Docs</a></li>
      <li><a href="/market">Market</a></li>
      <li><a href="/nano">Nano</a></li>
      <li><a href="/post">Post</a></li>
      <li><a href="/wallet">Wallet</a></li>
    </ul>
  </div>
  <div class="azzle-nav-actions">
    <a href="https://github.com/azzle-lab/azzle" class="azzle-nav-gh" target="_blank" rel="noopener noreferrer" aria-label="AZZLE on GitHub"><img src="/GitHub_Invertocat_White.png" alt="GitHub" class="azzle-nav-gh-icon" width="24" height="24"/></a>
    <a href="https://www.npmjs.com/package/@azzle/agents" class="azzle-nav-npm" target="_blank" rel="noopener noreferrer" aria-label="@azzle/agents on npm"><img src="/npm_logo.png" alt="npm" class="azzle-nav-npm-icon" width="24" height="24"/></a>
  </div>
</nav>
<div class="docs-shell">
  <aside class="docs-sidebar">
    <div class="docs-sidebar-head">
      <span class="docs-sidebar-kicker">Docs</span>
      <a href="/docs/" class="docs-sidebar-title">Documentation</a>
    </div>
    <button type="button" class="docs-sidebar-toggle" aria-expanded="false" aria-controls="docs-sidebar-nav">
      <span>Documentation menu</span>
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
    </button>
    <div class="docs-sidebar-backdrop" hidden></div>
    <nav class="docs-sidebar-nav" id="docs-sidebar-nav" aria-label="Documentation"></nav>
    <div class="docs-sidebar-foot"><a href="${footCta.href}" class="docs-sidebar-market">${footCta.label}</a></div>
  </aside>
  <main class="docs-main">
    <h1>${escapeHtml(title)}</h1>
    <p class="docs-subtitle">${escapeHtml(subtitle)}</p>
    ${bodyHtml}
  </main>
  <aside class="docs-toc" aria-label="On this page">
    <p class="docs-toc-label">On this page</p>
    <nav class="docs-toc-nav"></nav>
  </aside>
</div>
<script src="/docs-nav.js"></script>
<script src="/docs-shell.js"></script>
<script src="/docs-bg.js"></script>
</body>
</html>
`;
}

function mdAlternate(canonical) {
  if (canonical.endsWith(".html")) return canonical.replace(/\.html$/, ".md");
  if (canonical.endsWith("/")) return canonical + "index.md";
  return canonical + ".md";
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
