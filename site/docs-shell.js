/**
 * Docs shell: top tabs (Docs|Contracts|Community), collapsible sidebar,
 * search (Cmd-K), group eyebrow (no breadcrumb trail), TOC, prev/next,
 * Mintlify Copy page (exactly 2 options), code copy, mobile drawer.
 * No Ask Assistant. Requires docs-nav.js first.
 */
(function () {
  "use strict";

  const pageId = document.body.dataset.docsPage || "";
  const flat = window.AZZLE_DOCS_FLAT || [];
  const nav = window.AZZLE_DOCS_NAV;
  const tabKey = "azzle-docs-active-tab";
  const collapseKey = "azzle-docs-collapsed-groups";

  function pagesForHref(href) {
    return flat.filter((p) => p.href === href && !p.meta);
  }

  function resolveMeta() {
    const path = location.pathname.replace(/\/index\.html$/, "/");
    const byId = flat.filter((p) => p.id === pageId);
    const byHref = pagesForHref(
      byId[0]?.href ||
        (path.endsWith("/") ? path : path.endsWith(".html") ? path : path + ".html")
    );
    const candidates = byId.length ? byId : byHref;
    if (!candidates.length) return null;
    let preferred = null;
    try {
      preferred = sessionStorage.getItem(tabKey);
    } catch (_) {}
    if (preferred) {
      const match =
        candidates.find((p) => p.tab === preferred) ||
        byHref.find((p) => p.tab === preferred);
      if (match) return match;
    }
    // Prefer Docs-tab listing when the same page appears in multiple tabs
    return candidates.find((p) => p.tab === "docs") || candidates[0];
  }

  const meta = resolveMeta();

  function readCollapsed() {
    try {
      return JSON.parse(localStorage.getItem(collapseKey) || "{}");
    } catch (_) {
      return {};
    }
  }
  function writeCollapsed(map) {
    localStorage.setItem(collapseKey, JSON.stringify(map));
  }

  function markdownHref() {
    if (meta?.md) return meta.md;
    const path = location.pathname.replace(/\/$/, "/index.html");
    if (path.endsWith(".html")) return path.replace(/\.html$/, ".md");
    if (path.endsWith("/")) return path + "index.md";
    return path + ".md";
  }

  /* ── Top docs tabs + version pill ── */
  function renderTopTabs() {
    if (!nav?.tabs || document.querySelector(".docs-top-tabs")) return;
    const shell = document.querySelector(".docs-shell");
    if (!shell) return;
    const bar = document.createElement("div");
    bar.className = "docs-top-tabs";
    bar.setAttribute("role", "navigation");
    bar.setAttribute("aria-label", "Docs sections");
    const activeTab = meta?.tab || sessionStorage.getItem(tabKey) || nav.tabs[0].id;
    const tabsHtml = nav.tabs
      .map(
        (t) =>
          `<a class="docs-top-tab${t.id === activeTab ? " on" : ""}" href="${t.href}" data-tab="${t.id}">${t.label}</a>`
      )
      .join("");
    let versionHtml = "";
    if (nav.versions?.length) {
      const current = localStorage.getItem("azzle-docs-version") || nav.versions[0].id;
      versionHtml =
        `<label class="docs-version-pill"><span class="docs-version-label">Version</span>` +
        `<select aria-label="Docs version">` +
        nav.versions
          .map((v) => `<option value="${v.id}" data-href="${v.href}"${v.id === current ? " selected" : ""}>${v.label}</option>`)
          .join("") +
        `</select></label>`;
    }
    bar.innerHTML = `<div class="docs-top-tabs-links">${tabsHtml}</div>${versionHtml}`;
    shell.parentNode.insertBefore(bar, shell);
    bar.querySelectorAll(".docs-top-tab").forEach((a) => {
      a.addEventListener("click", () => {
        try {
          sessionStorage.setItem(tabKey, a.dataset.tab || "");
        } catch (_) {}
      });
    });
    const select = bar.querySelector("select");
    if (select) {
      select.addEventListener("change", () => {
        const opt = select.selectedOptions[0];
        localStorage.setItem("azzle-docs-version", opt.value);
        if (opt.dataset.href) location.href = opt.dataset.href;
      });
    }
  }

  /* ── Sidebar from IA (collapsible); only groups for the active tab ── */
  function renderSidebar() {
    const host = document.getElementById("docs-sidebar-nav");
    if (!host || !nav) return;
    host.innerHTML = "";
    const collapsed = readCollapsed();
    let preferredTab = null;
    try {
      preferredTab = sessionStorage.getItem(tabKey);
    } catch (_) {}
    const activeTab = meta?.tab || preferredTab || "docs";
    const tabDef = (nav.tabs || []).find((t) => t.id === activeTab);
    const allowed = tabDef?.groups ? new Set(tabDef.groups) : null;

    nav.groups.forEach((group) => {
      if (allowed && !allowed.has(group.label) && !(group.meta && activeTab === "docs")) return;
      if (group.tab && group.tab !== activeTab && !group.meta) return;

      const wrap = document.createElement("div");
      wrap.className = "docs-sidebar-group";
      wrap.dataset.group = group.label;

      const hasActive = group.items.some((i) => i.id === pageId);
      const isCollapsed =
        collapsed[group.label] === true ||
        (collapsed[group.label] == null && !hasActive && group.meta);

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "docs-sidebar-label";
      btn.setAttribute("aria-expanded", isCollapsed ? "false" : "true");
      btn.innerHTML =
        `<span>${group.label}</span>` +
        `<svg class="docs-sidebar-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round"/></svg>`;

      const list = document.createElement("div");
      list.className = "docs-sidebar-links";
      if (isCollapsed) {
        wrap.classList.add("is-collapsed");
        list.hidden = true;
      }

      group.items.forEach((item) => {
        const a = document.createElement("a");
        a.href = item.href;
        a.className = "docs-sidebar-link" + (item.meta || group.meta ? " docs-sidebar-link--meta" : "");
        a.dataset.docsId = item.id;
        a.textContent = item.sidebarTitle || item.title;
        if (item.id === pageId || (meta && item.href === meta.href && !item.meta)) {
          if (item.id === pageId || a.getAttribute("aria-current") !== "page") {
            a.classList.add("on");
            a.setAttribute("aria-current", "page");
          }
        }
        list.appendChild(a);
      });

      btn.addEventListener("click", () => {
        const next = !wrap.classList.contains("is-collapsed");
        wrap.classList.toggle("is-collapsed", next);
        list.hidden = next;
        btn.setAttribute("aria-expanded", next ? "false" : "true");
        const map = readCollapsed();
        map[group.label] = next;
        writeCollapsed(map);
      });

      wrap.appendChild(btn);
      wrap.appendChild(list);
      host.appendChild(wrap);
    });
  }

  /* ── Mobile drawer ── */
  function wireMobileNav() {
    const btn = document.querySelector(".docs-sidebar-toggle");
    const navEl = document.getElementById("docs-sidebar-nav");
    const backdrop = document.querySelector(".docs-sidebar-backdrop");
    if (!btn || !navEl) return;

    function setOpen(open) {
      navEl.classList.toggle("open", open);
      document.body.classList.toggle("docs-nav-open", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      if (backdrop) backdrop.hidden = !open;
    }

    btn.addEventListener("click", () => setOpen(!navEl.classList.contains("open")));
    if (backdrop) backdrop.addEventListener("click", () => setOpen(false));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && navEl.classList.contains("open")) setOpen(false);
    });
  }

  /* ── Eyebrow + Mintlify copy split + TOC + prev/next ── */
  function pageToMarkdown() {
    const main = document.querySelector("main.docs-main");
    if (!main) return "";
    const clone = main.cloneNode(true);
    clone
      .querySelectorAll(
        ".docs-page-actions, .docs-pager, .docs-breadcrumbs, .docs-crumb, .docs-eyebrow, .docs-section-label, script, style, .docs-copy-menu, .docs-feedback"
      )
      .forEach((n) => n.remove());
    let md = "";
    const walk = (node) => {
      if (node.nodeType === 3) {
        md += node.textContent;
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.tagName;
      if (tag === "H1") md += "# " + node.textContent.trim() + "\n\n";
      else if (tag === "H2") md += "## " + node.textContent.trim() + "\n\n";
      else if (tag === "H3") md += "### " + node.textContent.trim() + "\n\n";
      else if (tag === "P" || tag === "FIGCAPTION") md += node.textContent.trim() + "\n\n";
      else if (tag === "LI") md += "- " + node.textContent.trim() + "\n";
      else if (tag === "PRE") md += "```\n" + node.textContent.replace(/\n$/, "") + "\n```\n\n";
      else if (tag === "A") md += "[" + node.textContent.trim() + "](" + (node.getAttribute("href") || "") + ")";
      else if (tag === "STRONG") md += "**" + node.textContent.trim() + "**";
      else if (tag === "CODE" && node.parentElement?.tagName !== "PRE") md += "`" + node.textContent + "`";
      else if (tag === "FIGURE" || tag === "OBJECT" || tag === "IMG" || tag === "SVG") {
        const alt = node.getAttribute("aria-label") || node.getAttribute("title") || "diagram";
        md += `![${alt}](${node.getAttribute("data") || node.getAttribute("src") || ""})\n\n`;
      } else [...node.childNodes].forEach(walk);
    };
    [...clone.childNodes].forEach(walk);
    return md.trim() + "\n";
  }

  function ensureChrome() {
    const main = document.querySelector("main.docs-main");
    if (!main) return;

    // Eyebrow = sidebar group name (MCP pattern). No breadcrumb trail.
    const groupLabel = meta?.section || meta?.group || "";
    if (groupLabel && !main.querySelector(".docs-eyebrow")) {
      const old = main.querySelector(".docs-crumb, .docs-breadcrumbs, .docs-section-label");
      const eye = document.createElement("p");
      eye.className = "docs-eyebrow";
      eye.textContent = groupLabel;
      if (old) old.replaceWith(eye);
      else main.insertBefore(eye, main.firstChild);
    } else {
      main.querySelectorAll(".docs-crumb, .docs-breadcrumbs").forEach((n) => n.remove());
    }

    const h1 = main.querySelector("h1");
    // Subtitle under H1 only when the page already has docs-lead or we want it for tutorials
    const skipSubtitle = pageId === "overview" || main.querySelector(".docs-lead, .docs-subtitle");
    if (h1 && meta?.subtitle && !skipSubtitle) {
      const sub = document.createElement("p");
      sub.className = "docs-subtitle";
      sub.textContent = meta.subtitle;
      h1.insertAdjacentElement("afterend", sub);
    }

    // H1 row + Copy page split (exactly 2 options: Copy page | View as Markdown)
    if (h1 && !main.querySelector(".docs-page-header")) {
      const header = document.createElement("div");
      header.className = "docs-page-header";
      h1.parentNode.insertBefore(header, h1);
      header.appendChild(h1);

      const actions = document.createElement("div");
      actions.className = "docs-page-actions";
      actions.innerHTML =
        `<div class="docs-copy-split" id="page-context-menu">` +
        `<button type="button" class="docs-copy-main" data-docs-copy-md aria-label="Copy page">Copy page</button>` +
        `<button type="button" class="docs-copy-caret" aria-expanded="false" aria-haspopup="menu" aria-label="More actions">` +
        `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round"/></svg>` +
        `</button>` +
        `<div class="docs-copy-menu" role="menu" hidden>` +
        `<button type="button" role="menuitem" data-docs-copy-md><span>Copy page</span><small>Copy page as Markdown for LLMs</small></button>` +
        `<a role="menuitem" class="docs-view-md" href="${markdownHref()}" target="_blank" rel="noopener"><span>View as Markdown <span aria-hidden="true">↗</span></span><small>View this page as plain text</small></a>` +
        `</div></div>`;
      header.appendChild(actions);

      const split = actions.querySelector(".docs-copy-split");
      const caret = actions.querySelector(".docs-copy-caret");
      const menu = actions.querySelector(".docs-copy-menu");
      caret.addEventListener("click", (e) => {
        e.stopPropagation();
        const open = menu.hidden;
        menu.hidden = !open;
        caret.setAttribute("aria-expanded", open ? "true" : "false");
        split.classList.toggle("is-open", open);
      });
      document.addEventListener("click", (e) => {
        if (!split.contains(e.target)) {
          menu.hidden = true;
          caret.setAttribute("aria-expanded", "false");
          split.classList.remove("is-open");
        }
      });
    }

    if (!document.querySelector(".docs-toc")) {
      const toc = document.createElement("aside");
      toc.className = "docs-toc";
      toc.setAttribute("aria-label", "On this page");
      toc.innerHTML =
        '<button type="button" class="docs-toc-label" data-docs-back-top>On this page<span class="visually-hidden"> Back to top</span></button><nav class="docs-toc-nav"></nav>';
      document.querySelector(".docs-shell")?.appendChild(toc);
      toc.querySelector("[data-docs-back-top]")?.addEventListener("click", () =>
        window.scrollTo({ top: 0, behavior: "smooth" })
      );
    }

    // Prev/next uses short sidebar titles; walk unique hrefs in the active tab only
    if (!main.querySelector(".docs-pager") && meta) {
      const seen = new Set();
      const readable = flat.filter((p) => {
        if (p.meta) return false;
        if (p.tab !== meta.tab) return false;
        if (!p.href || p.href.startsWith("http") || p.href.endsWith(".yaml") || p.href.endsWith(".txt")) return false;
        if (seen.has(p.href)) return false;
        seen.add(p.href);
        return true;
      });
      const rIdx = readable.findIndex((p) => p.href === meta.href || p.id === pageId);
      if (rIdx >= 0) {
        const prev = readable[rIdx - 1];
        const next = readable[rIdx + 1];
        const labelOf = (p) => p.sidebarTitle || p.title;
        const pager = document.createElement("nav");
        pager.className = "docs-pager";
        pager.id = "pagination";
        pager.setAttribute("aria-label", "Pagination");
        pager.innerHTML =
          (prev
            ? `<a class="docs-pager-link docs-pager-prev" href="${prev.href}" aria-label="Previous: ${labelOf(prev)}"><span class="docs-pager-kicker">←</span><span class="docs-pager-title">${labelOf(prev)}</span></a>`
            : `<span class="docs-pager-link docs-pager-prev is-empty"></span>`) +
          (next
            ? `<a class="docs-pager-link docs-pager-next" href="${next.href}" aria-label="Next: ${labelOf(next)}"><span class="docs-pager-title">${labelOf(next)}</span><span class="docs-pager-kicker">→</span></a>`
            : `<span class="docs-pager-link docs-pager-next is-empty"></span>`);
        main.appendChild(pager);
      }
    }

    // Feedback row (NICE)
    if (!main.querySelector(".docs-feedback") && meta && !meta.meta) {
      const fb = document.createElement("div");
      fb.className = "docs-feedback";
      fb.innerHTML =
        `<p class="docs-feedback-q">Was this page helpful?</p>` +
        `<div class="docs-feedback-actions">` +
        `<button type="button" class="docs-feedback-btn" data-fb="yes" aria-label="Yes, helpful">Yes</button>` +
        `<button type="button" class="docs-feedback-btn" data-fb="no" aria-label="No, not helpful">No</button>` +
        `</div>`;
      const pager = main.querySelector(".docs-pager");
      if (pager) main.insertBefore(fb, pager);
      else main.appendChild(fb);
      fb.querySelectorAll("[data-fb]").forEach((btn) => {
        btn.addEventListener("click", () => {
          fb.querySelectorAll(".docs-feedback-btn").forEach((b) => (b.disabled = true));
          fb.querySelector(".docs-feedback-q").textContent = "Thanks for the feedback.";
        });
      });
    }
  }

  function buildToc() {
    const navEl = document.querySelector(".docs-toc-nav");
    const toc = document.querySelector(".docs-toc");
    const main = document.querySelector("main.docs-main");
    if (!navEl || !main) return;

    const headings = [...main.querySelectorAll("h2, h3")].filter(
      (h) => !h.closest(".docs-pager, .docs-page-actions")
    );
    headings.forEach((h) => {
      if (!h.id) {
        h.id = h.textContent
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/(^-|-$)/g, "");
      }
    });

    navEl.innerHTML = "";
    const links = [];
    headings.forEach((h) => {
      if (!h.id) return;
      const a = document.createElement("a");
      a.href = "#" + h.id;
      a.textContent = h.textContent.trim();
      a.className = "docs-toc-link" + (h.tagName === "H3" ? " docs-toc-link--h3" : "");
      navEl.appendChild(a);
      links.push({ id: h.id, el: a });
    });
    if (!links.length && toc) toc.hidden = true;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          links.forEach((l) => l.el.classList.toggle("on", l.id === entry.target.id));
        });
      },
      { rootMargin: "-20% 0px -70% 0px", threshold: 0 }
    );
    headings.forEach((h) => observer.observe(h));
  }

  function enhanceCode() {
    document.querySelectorAll(".docs-pre").forEach((block) => {
      if (block.dataset.enhanced) return;
      block.dataset.enhanced = "1";
      let label = block.querySelector(".docs-pre-label");
      if (!label) {
        label = document.createElement("div");
        label.className = "docs-pre-label";
        label.innerHTML = "<span>code</span>";
        block.insertBefore(label, block.firstChild);
      }
      if (!label.querySelector("button")) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "docs-copy-btn";
        btn.textContent = "Copy";
        btn.addEventListener("click", async () => {
          const pre = block.querySelector("pre");
          try {
            await navigator.clipboard.writeText(pre ? pre.innerText : "");
            btn.textContent = "Copied";
            setTimeout(() => (btn.textContent = "Copy"), 1400);
          } catch (_) {
            btn.textContent = "Failed";
            setTimeout(() => (btn.textContent = "Copy"), 1400);
          }
        });
        label.appendChild(btn);
      }
    });
    document.querySelectorAll("main.docs-main pre:not(.docs-pre pre)").forEach((pre) => {
      if (pre.closest(".docs-pre")) return;
      const wrap = document.createElement("div");
      wrap.className = "docs-pre";
      pre.replaceWith(wrap);
      wrap.appendChild(pre);
    });
    document.querySelectorAll(".docs-pre:not([data-enhanced])").forEach(() => enhanceCode());
  }

  function enhanceCallouts() {
    document.querySelectorAll(".docs-callout").forEach((el) => {
      if (el.querySelector(".docs-callout-title")) return;
      const kind = (el.dataset.callout || "note").toLowerCase();
      el.classList.add("docs-callout--" + kind);
      const title = document.createElement("p");
      title.className = "docs-callout-title";
      title.textContent =
        kind === "warning" ? "Warning" : kind === "tip" ? "Tip" : kind === "vision" ? "Vision" : kind === "info" ? "Info" : "Note";
      el.insertBefore(title, el.firstChild);
    });
  }

  function enhanceCodeTabs() {
    document.querySelectorAll(".docs-code-tabs").forEach((root) => {
      if (root.dataset.wired) return;
      root.dataset.wired = "1";
      const tabs = [...root.querySelectorAll('[role="tab"]')];
      const panels = [...root.querySelectorAll('[role="tabpanel"]')];
      tabs.forEach((tab) => {
        tab.addEventListener("click", () => {
          const id = tab.getAttribute("aria-controls");
          tabs.forEach((t) => t.setAttribute("aria-selected", t === tab ? "true" : "false"));
          panels.forEach((p) => {
            p.hidden = p.id !== id;
          });
        });
      });
    });
  }

  function wireCopyMarkdown() {
    document.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-docs-copy-md]");
      if (!btn) return;
      e.preventDefault();
      try {
        await navigator.clipboard.writeText(pageToMarkdown());
        const label = btn.closest(".docs-copy-split")?.querySelector(".docs-copy-main") || btn;
        const prev = label.textContent;
        label.textContent = "Copied";
        setTimeout(() => (label.textContent = prev === "Copied" ? "Copy page" : prev || "Copy page"), 1400);
        const menu = btn.closest(".docs-copy-menu");
        if (menu) {
          menu.hidden = true;
          btn.closest(".docs-copy-split")?.classList.remove("is-open");
        }
      } catch (_) {}
    });
  }

  function wireSearch() {
    if (document.querySelector(".docs-search-root")) return;
    const actions = document.querySelector(".azzle-nav-actions");
    if (actions) {
      const searchBtn = document.createElement("button");
      searchBtn.type = "button";
      searchBtn.className = "docs-search-trigger";
      searchBtn.setAttribute("aria-label", "Search docs");
      searchBtn.innerHTML = '<span class="docs-search-trigger-label">Search</span><kbd>⌘K</kbd>';
      actions.insertBefore(searchBtn, actions.firstChild);
      searchBtn.addEventListener("click", openSearch);
    }

    const root = document.createElement("div");
    root.className = "docs-search-root";
    root.hidden = true;
    root.innerHTML =
      '<div class="docs-search-backdrop" data-docs-search-close></div>' +
      '<div class="docs-search-modal" role="dialog" aria-modal="true" aria-label="Search documentation">' +
      '<input class="docs-search-input" type="search" placeholder="Search docs…" autocomplete="off"/>' +
      '<ul class="docs-search-results"></ul>' +
      '<p class="docs-search-hint">↑↓ navigate · Enter open · Esc close</p>' +
      "</div>";
    document.body.appendChild(root);

    const input = root.querySelector(".docs-search-input");
    const results = root.querySelector(".docs-search-results");
    let index = flat.map((p) => ({
      ...p,
      hay: (p.title + " " + (p.section || "") + " " + (p.group || "")).toLowerCase(),
    }));
    let active = 0;

    fetch("/docs/search-index.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data) && data.length) {
          index = data.map((p) => ({
            ...p,
            hay: (p.title + " " + (p.section || "") + " " + (p.excerpt || "") + " " + (p.headings || []).join(" ")).toLowerCase(),
          }));
        }
      })
      .catch(() => {});

    function render(q) {
      const query = q.trim().toLowerCase();
      const hits = (query ? index.filter((p) => p.hay.includes(query)) : index.slice(0, 12)).slice(0, 20);
      active = 0;
      results.innerHTML = hits
        .map(
          (h, i) =>
            `<li><a class="docs-search-hit${i === 0 ? " on" : ""}" href="${h.href}" data-i="${i}"><span class="docs-search-hit-title">${h.title}</span><span class="docs-search-hit-section">${h.section || ""}</span></a></li>`
        )
        .join("");
      if (!hits.length) results.innerHTML = '<li class="docs-search-empty">No results</li>';
    }

    function openSearch() {
      root.hidden = false;
      document.body.classList.add("docs-search-open");
      render("");
      input.value = "";
      input.focus();
    }
    function closeSearch() {
      root.hidden = true;
      document.body.classList.remove("docs-search-open");
    }

    window.__azzleOpenDocsSearch = openSearch;

    root.querySelector("[data-docs-search-close]").addEventListener("click", closeSearch);
    input.addEventListener("input", () => render(input.value));
    input.addEventListener("keydown", (e) => {
      const hits = [...results.querySelectorAll(".docs-search-hit")];
      if (e.key === "ArrowDown") {
        e.preventDefault();
        active = Math.min(active + 1, hits.length - 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        active = Math.max(active - 1, 0);
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (hits[active]) location.href = hits[active].href;
        return;
      } else if (e.key === "Escape") {
        closeSearch();
        return;
      } else return;
      hits.forEach((h, i) => h.classList.toggle("on", i === active));
    });

    document.addEventListener("keydown", (e) => {
      const metaKey = e.metaKey || e.ctrlKey;
      if (metaKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (root.hidden) openSearch();
        else closeSearch();
      }
    });
  }

  renderTopTabs();
  renderSidebar();
  wireMobileNav();
  enhanceCodeTabs();
  ensureChrome();
  buildToc();
  enhanceCode();
  enhanceCallouts();
  wireCopyMarkdown();
  wireSearch();

  const theme = document.createElement("script");
  theme.src = "/theme-toggle.js";
  document.body.appendChild(theme);
})();
