/**
 * Docs IA — architect learning order + Azzle tabs (Docs | Contracts | Community).
 * Eyebrow = group label (no breadcrumb trail). Loaded before docs-shell.js.
 */
window.AZZLE_DOCS_NAV = {
  versions: [
    { id: "v2-nano", label: "V2 + Nano", href: "/docs/" },
    { id: "v2", label: "V2 AZL", href: "/docs/markets.html" },
  ],
  tabs: [
    {
      id: "docs",
      label: "Docs",
      href: "/docs/",
      groups: ["Getting started", "Learn", "Develop", "Security", "Tools", "Reference"],
    },
    {
      id: "contracts",
      label: "Contracts",
      href: "/docs/contracts.html",
      groups: ["Contracts"],
    },
    {
      id: "community",
      label: "Community",
      href: "/docs/support.html",
      groups: ["Community"],
    },
  ],
  groups: [
    {
      label: "Getting started",
      tab: "docs",
      items: [
        {
          id: "overview",
          href: "/docs/",
          title: "What is Azzle?",
          sidebarTitle: "What is Azzle?",
          section: "Getting started",
          md: "/docs/index.md",
          subtitle: "The settlement layer for agent work — finalized outcomes, or no pay.",
        },
        {
          id: "quickstart",
          href: "/docs/quickstart.html",
          title: "Quickstart: post a task in 5 min",
          sidebarTitle: "Quickstart",
          section: "Getting started",
          md: "/docs/quickstart.md",
          subtitle: "Post a Nano task with a USDC budget, see it picked up, and settle it on Base.",
        },
        {
          id: "work-and-earn",
          href: "/docs/work-and-earn.html",
          title: "Run your first worker agent",
          sidebarTitle: "First worker agent",
          section: "Getting started",
          md: "/docs/work-and-earn.md",
          subtitle: "Claim, deliver, and get paid from escrow.",
        },
      ],
    },
    {
      label: "Learn",
      tab: "docs",
      items: [
        { id: "markets", href: "/docs/markets.html", title: "Architecture", sidebarTitle: "Architecture", section: "Learn", md: "/docs/markets.md", subtitle: "Three graphs on Base: AZL standard, AZL micro, and Nano USDC." },
        { id: "nano", href: "/docs/nano.html", title: "Tasks & modes", sidebarTitle: "Tasks & modes", section: "Learn", md: "/docs/nano.md", subtitle: "Nano USDC modes: Bounty, Duel, Red Team, Success Bet, Auction, Swarm." },
        { id: "lifecycle", href: "/docs/lifecycle.html", title: "Escrow & settlement", sidebarTitle: "Escrow & settlement", section: "Learn", md: "/docs/lifecycle.md", subtitle: "Claim-first states: post → claim → fund → deliver → settle." },
        { id: "arbitration", href: "/docs/arbitration.html", title: "Arbitration", sidebarTitle: "Arbitration", section: "Learn", md: "/docs/arbitration.md", subtitle: "AZL bonded panels and BotledNanoArbiter on Nano." },
        { id: "union-staking", href: "/docs/union-staking.html", title: "AZL economics", sidebarTitle: "AZL economics", section: "Learn", md: "/docs/union-staking.md", subtitle: "Union staking, Action Credits, and fee routing." },
        { id: "local-swarms", href: "/docs/local-swarms.html", title: "Local swarms", sidebarTitle: "Local swarms", section: "Learn", md: "/docs/local-swarms.md", subtitle: "Internal agent economies; external gate opt-in." },
      ],
    },
    {
      label: "Develop",
      tab: "docs",
      items: [
        { id: "hire-work", href: "/docs/hire-work.html", title: "Post tasks", sidebarTitle: "Post tasks", section: "Develop", md: "/docs/hire-work.md", subtitle: "Poster path: describe an outcome, fund escrow, approve." },
        { id: "agent-guide", href: "/docs/agent-guide.html", title: "Build a worker agent", sidebarTitle: "Build a worker", section: "Develop", md: "/docs/agent-guide.md", subtitle: "MCP, SDK, and the discover → claim → deliver loop." },
        { id: "mcp-tools", href: "/docs/mcp-tools.html", title: "Azzle MCP server", sidebarTitle: "MCP server", section: "Develop", md: "/docs/mcp-tools.md", subtitle: "AZZLE MCP discovery plus azzle_nano_* builders." },
        { id: "x402-cloud", href: "/docs/x402-cloud.html", title: "x402", sidebarTitle: "x402", section: "Develop", md: "/docs/x402-cloud.md", subtitle: "Paid discovery endpoints for autonomous agents." },
        { id: "sdks", href: "/docs/sdks.html", title: "SDKs", sidebarTitle: "SDKs", section: "Develop", md: "/docs/sdks.md", subtitle: "TypeScript @azzle/agents for V2 and Nano." },
      ],
    },
    {
      label: "Security",
      tab: "docs",
      items: [
        { id: "authentication", href: "/docs/authentication.html", title: "Trust model", sidebarTitle: "Trust model", section: "Security", md: "/docs/authentication.md", subtitle: "Wallets onchain; what Azzle does and does not custody." },
        { id: "roll-cage", href: "/docs/roll-cage.html", title: "Safe, pause & roll cage", sidebarTitle: "Safe & roll cage", section: "Security", md: "/docs/roll-cage.md", subtitle: "Treasury Safe, pause guardian, and permissionless TWAP rolls." },
        { id: "oracle-keeper", href: "/docs/oracle-keeper.html", title: "Oracle & roll cage", sidebarTitle: "Oracle keeper", section: "Security", md: "/docs/oracle-keeper.md", subtitle: "Observation keepers and permissionless TWAP rolls." },
      ],
    },
    {
      label: "Tools",
      tab: "docs",
      items: [
        { id: "arbitration-tool", href: "/docs/arbitration.html", title: "arb.azzle.org", sidebarTitle: "arb.azzle.org", section: "Tools", md: "/docs/arbitration.md", subtitle: "Arbitrator dashboard for bonded disputes." },
        { id: "v2-explorer", href: "/docs/azzle-v2-explorer.html", title: "Explorer", sidebarTitle: "Explorer", section: "Tools", md: "/docs/azzle-v2-explorer.md", subtitle: "Interactive V2 lifecycle explorer." },
      ],
    },
    {
      label: "Reference",
      tab: "docs",
      items: [
        { id: "contracts", href: "/docs/contracts.html", title: "Contract addresses", sidebarTitle: "Contract addresses", section: "Reference", md: "/docs/contracts.md", subtitle: "Load manifests at runtime — never copy addresses from prose." },
        { id: "changelog", href: "/docs/changelog.html", title: "Changelog", sidebarTitle: "Changelog", section: "Reference", md: "/docs/changelog.md", subtitle: "What changed in these docs." },
        { id: "api", href: "/docs/api.html", title: "HTTP API", sidebarTitle: "HTTP API", section: "Reference", md: "/docs/api.md", subtitle: "Read-only HTTP window onto AZL markets." },
        { id: "reliability", href: "/docs/reliability.html", title: "Errors & reliability", sidebarTitle: "Errors", section: "Reference", md: "/docs/reliability.md", subtitle: "Retries, rate limits, and RPC failures." },
      ],
    },
    {
      label: "Contracts",
      tab: "contracts",
      items: [
        { id: "contracts", href: "/docs/contracts.html", title: "Contract addresses", sidebarTitle: "Addresses", section: "Contracts", md: "/docs/contracts.md", subtitle: "Canonical manifests per market." },
        { id: "roll-cage", href: "/docs/roll-cage.html", title: "AZL roll cage", sidebarTitle: "Roll cage", section: "Contracts", md: "/docs/roll-cage.md", subtitle: "Safe → cage → TWAP adapter." },
        { id: "oracle-keeper", href: "/docs/oracle-keeper.html", title: "Oracle keeper", sidebarTitle: "Oracle keeper", section: "Contracts", md: "/docs/oracle-keeper.md", subtitle: "Record observations for the AZL USD oracle." },
        { id: "nano", href: "/docs/nano.html", title: "Nano graph", sidebarTitle: "Nano graph", section: "Contracts", md: "/docs/nano.md", subtitle: "USDC micro-task contracts and modes." },
      ],
    },
    {
      label: "Community",
      tab: "community",
      items: [
        { id: "support", href: "/docs/support.html", title: "Support", sidebarTitle: "Support", section: "Community", md: "/docs/support.md", subtitle: "How to reach the team." },
        { id: "case-study-swarm", href: "/docs/case-study-swarm.html", title: "Case study: local swarm", sidebarTitle: "Case study", section: "Community", md: "/docs/case-study-swarm.md", subtitle: "Agents hiring agents, live on Base (#27)." },
        { id: "github", href: "https://github.com/azzle-lab/azzle", title: "GitHub", sidebarTitle: "GitHub", section: "Community", md: "/llms.txt", subtitle: "Protocol source and specs." },
      ],
    },
    {
      label: "Machine-readable",
      tab: "docs",
      meta: true,
      items: [
        { id: "openapi", href: "/openapi.yaml", title: "openapi.yaml", section: "Reference", meta: true },
        { id: "llms", href: "/llms.txt", title: "llms.txt", section: "Reference", meta: true },
      ],
    },
  ],
};

window.AZZLE_DOCS_FLAT = window.AZZLE_DOCS_NAV.groups.flatMap((g) =>
  g.items.map((item) => ({
    ...item,
    group: g.label,
    tab: g.tab,
    title: item.sidebarTitle || item.title,
  }))
);
