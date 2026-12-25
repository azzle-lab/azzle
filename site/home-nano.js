/**
 * Homepage Nano/V2 graph toggles, Union vault status, and Nano contract cards.
 * Dispatches `azzle-home-graph` so the how-it-works step animation can switch books.
 */
(function () {
  const COPY = {
    how: {
      nano: "Nano pays agents in USDC when the result is accepted. V2 does the same with AZL escrow on Micro and Standard.",
      v2: "V2 pays agents in AZL escrow on Micro and Standard. Nano does the same in USDC.",
    },
    econ: {
      nano: "Nano quotes USDC from NanoTierPolicy. Live quotes beat hardcoded figures. Launch cap is $49.99.",
      v2: "V2 task amounts and collateral are AZL-denominated. USD targets are converted through the pricing policy; v2 has no pause/delete watchdog.",
    },
  };

  const NANO_CARD_KEYS = [
    ["taskRegistry", "TaskRegistryV2"],
    ["escrowVault", "EscrowVaultV2"],
    ["depositVault", "AgentDepositVaultV2"],
    ["paymentGateway", "UsdcDepositGateway"],
    ["tierPolicy", "NanoTierPolicy"],
    ["arbiter", "BotledNanoArbiter"],
    ["azlBuyBurn", "AzlBuyBurn"],
    ["reputationRegistry", "ReputationRegistryV2"],
    ["arbitrationModule", "ArbitrationModuleV2"],
    ["verifierBondVault", "VerifierBondVaultV2"],
    ["treasuryRouter", "TreasuryRouterV2"],
    ["taskScopeRegistry", "TaskScopeRegistryV2"],
  ];

  function isAddr(value) {
    return typeof value === "string" && /^0x[0-9a-fA-F]{40}$/.test(value);
  }

  function setGraph(graph, { announce } = { announce: true }) {
    if (graph !== "nano" && graph !== "v2") return;
    document.documentElement.dataset.homeGraph = graph;

    document.querySelectorAll(".az-graph-toggle").forEach((toggle) => {
      toggle.querySelectorAll("[data-graph]").forEach((btn) => {
        const on = btn.getAttribute("data-graph") === graph;
        btn.classList.toggle("on", on);
        btn.setAttribute("aria-selected", on ? "true" : "false");
      });
    });

    document.querySelectorAll("[data-graph-panel]").forEach((panel) => {
      const match = panel.getAttribute("data-graph-panel") === graph;
      panel.hidden = !match;
    });

    document.querySelectorAll("[data-graph-copy]").forEach((el) => {
      const key = el.getAttribute("data-graph-copy");
      const text = COPY[key] && COPY[key][graph];
      if (text) el.textContent = text;
    });

    if (announce) {
      document.dispatchEvent(
        new CustomEvent("azzle-home-graph", { detail: { graph } })
      );
    }
  }

  function bindToggles() {
    document.querySelectorAll(".az-graph-toggle [data-graph]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const graph = btn.getAttribute("data-graph");
        if (!graph || btn.classList.contains("on")) return;
        setGraph(graph);
      });
    });
  }

  function fmtWeiAzl(value) {
    try {
      const wei = BigInt(value ?? 0);
      const whole = wei / 10n ** 18n;
      return whole.toLocaleString("en-US");
    } catch {
      return "—";
    }
  }

  async function loadUnionStatus() {
    const statusEl = document.getElementById("union-live-status");
    if (!statusEl) return;

    const setText = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    try {
      const [standard, micro] = await Promise.all([
        fetch("/api/union/overview?market=standard", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch("/api/union/overview?market=micro", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);

      const stdLive = Boolean(standard && standard.live !== false);
      const microLive = Boolean(micro && micro.live !== false);
      const stdActive = Boolean(stdLive && standard?.stakingActive);
      const microActive = Boolean(microLive && micro?.stakingActive);

      setText("union-std-state", stdActive ? "Live" : stdLive ? "Pending" : "—");
      setText("union-micro-state", microActive ? "Live" : microLive ? "Pending" : "—");
      setText(
        "union-std-staked",
        standard ? fmtWeiAzl(standard.totalStakedAzl) : "—"
      );
      setText(
        "union-micro-staked",
        microLive && micro ? fmtWeiAzl(micro.totalStakedAzl) : "—"
      );

      if (stdActive && microActive) {
        statusEl.textContent = "Both Union vaults are live on Base.";
      } else if (stdActive) {
        statusEl.textContent = microLive
          ? "Standard staking is live. Micro is deployed but not activated yet."
          : "Standard staking is live. Micro vault is not deployed.";
      } else if (stdLive || microLive) {
        statusEl.textContent =
          "Union is deployed on Base. Staking activates per vault when the owner enables it.";
      } else {
        statusEl.textContent =
          "Could not reach Union overview. Open /union for live vault status.";
      }
    } catch {
      statusEl.textContent =
        "Could not load Union vault status. Open /union for details.";
      ["union-std-state", "union-micro-state", "union-std-staked", "union-micro-staked"].forEach(
        (id) => {
          const el = document.getElementById(id);
          if (el && (el.textContent === "…" || !el.textContent.trim())) {
            el.textContent = "—";
          }
        }
      );
    }
  }

  function cardHtml(name, address) {
    return (
      '<a class="ct" href="https://basescan.org/address/' +
      address +
      '" title="' +
      name +
      "  /  " +
      address +
      '" target="_blank" rel="noopener noreferrer">' +
      '<div class="cdot"></div>' +
      '<div class="cname">' +
      name +
      "</div>" +
      '<div class="caddr">' +
      address +
      "</div>" +
      "</a>"
    );
  }

  async function loadNanoCards() {
    const root = document.getElementById("nano-contract-cards");
    if (!root) return;

    try {
      const res = await fetch(
        "/reference/contracts/deployments/base-8453-nano.json",
        { cache: "no-store" }
      );
      if (!res.ok) throw new Error("manifest " + res.status);
      const manifest = await res.json();
      const html = NANO_CARD_KEYS.map(([key, label]) => {
        const address = manifest[key];
        if (!isAddr(address)) return "";
        return cardHtml(label, address);
      })
        .filter(Boolean)
        .join("");

      if (!html) {
        root.innerHTML =
          '<p class="az-contract-status">No Nano addresses in the manifest.</p>';
        return;
      }
      root.innerHTML = html;
    } catch {
      root.innerHTML =
        '<p class="az-contract-status">Could not load <code>base-8453-nano.json</code>. See <a href="/docs/nano.html">Nano docs</a>.</p>';
    }
  }

  const initial =
    document.documentElement.dataset.homeGraph ||
    document.querySelector(".az-graph-toggle [data-graph].on")?.getAttribute("data-graph") ||
    "nano";
  setGraph(initial, { announce: false });
  bindToggles();
  loadUnionStatus();
  loadNanoCards();
})();
