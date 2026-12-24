(function () {

  "use strict";



  let refreshTimer = null;

  let openTaskId = null;

  let currentView = "open";

  let closeModalTimer = 0;

  let activeTask = null;

  let pendingClaimTask = null;

  let azlUsdPrice = null;

  const v2Tasks = new Map();

  const legacyTasks = new Map();



  const $ = (id) => document.getElementById(id);

  const BASESCAN = "https://basescan.org";



  function walletApi() {

    return window.azzlePoster ?? null;

  }



  function setStatus(text, kind) {

    const el = $("rd-market-status");

    if (!el) return;

    el.textContent = text;

    el.classList.remove("busy", "ok", "err");

    if (kind) el.classList.add(kind);

  }



  function shortAddr(addr) {

    if (!addr || addr.length < 10) return addr ?? " / ";

    return addr.slice(0, 6) + "…" + addr.slice(-4);

  }



  function fmtAzl(n) {

    const v = Number(n);

    if (!Number.isFinite(v)) return " / ";

    return (Math.round(v / 1e18 * 100) / 100).toLocaleString() + " AZL";

  }



  function fmtUsd(n) {

    const azl = Number(n);

    const price = Number(azlUsdPrice);

    if (!Number.isFinite(azl) || !Number.isFinite(price) || price <= 0) return "USD unavailable";

    const value = (azl / 1e18) * price;

    return "$" + value.toLocaleString(undefined, {

      minimumFractionDigits: value < 1 ? 4 : 2,

      maximumFractionDigits: value < 1 ? 4 : 2,

    });

  }



  async function fetchAzlUsdPrice() {

    try {

      const res = await fetch("/api/azl/market", { cache: "no-store" });

      if (!res.ok) throw new Error("AZL price unavailable");

      const data = await res.json();

      const price = Number(data?.market?.priceUsd);

      if (Number.isFinite(price) && price > 0) azlUsdPrice = price;

    } catch {

      azlUsdPrice = null;

    }

  }



  function formatWholeAzl(wei) {
    try {
      const whole = Number(BigInt(wei ?? "0") / 10n ** 18n);
      return Number.isFinite(whole) ? whole.toLocaleString() + " AZL" : " / ";
    } catch {
      return " / ";
    }
  }

  function setBoardValue(id, value) {
    const element = $(id);
    if (element) element.textContent = String(value);
  }

  function lockedUsdAmount(lockedAzlWei, lockedUsdc) {
    let usd = 0;
    let known = false;
    const azl = Number(lockedAzlWei);
    const price = Number(azlUsdPrice);
    if (Number.isFinite(azl) && Number.isFinite(price) && price > 0) {
      usd += (azl / 1e18) * price;
      known = true;
    }
    try {
      usd += Number(BigInt(lockedUsdc ?? "0")) / 1e6;
      known = true;
    } catch {
      /* ignore bad USDC totals */
    }
    if (!known) return "USD unavailable";
    return "$" + usd.toLocaleString(undefined, {
      minimumFractionDigits: usd < 1 ? 4 : 2,
      maximumFractionDigits: usd < 1 ? 4 : 2,
    });
  }

  async function loadMarketTotals() {
    try {
      await fetchAzlUsdPrice();
      const res = await fetch("/api/market/totals", { cache: "no-store" });
      const totals = await parseJsonResponse(res);
      if (!res.ok) throw new Error(totals.message || totals.error || "Market totals unavailable");
      const standard = totals.markets?.standard ?? {};
      const micro = totals.markets?.micro ?? {};
      let lockedUsdc = "0";
      let nanoIncluded = false;
      setBoardValue("rd-market-board-completed", totals.completed ?? 0);
      setBoardValue("rd-market-board-open", totals.open ?? 0);
      setBoardValue("rd-market-board-claimed", totals.claimed ?? 0);
      setBoardValue("rd-market-board-active", totals.active ?? 0);
      setBoardValue("rd-market-board-disputed", totals.disputed ?? 0);
      setBoardValue("rd-market-board-resolved", totals.resolved ?? 0);
      setBoardValue("rd-market-board-locked", formatWholeAzl(totals.lockedAzlWei));
      setBoardValue("rd-market-board-total", totals.taskCount ?? 0);
      setBoardValue("rd-market-board-standard", standard.taskCount ?? 0);
      setBoardValue("rd-market-board-micro", micro.taskCount ?? 0);
      setBoardValue("rd-market-board-disputed-meta", totals.disputed ?? 0);
      setBoardValue("rd-market-board-resolved-meta", totals.resolved ?? 0);
      try {
        const nano = await window.azzleNanoMarket?.summarizeNanoTasks?.();
        if (nano) {
          nanoIncluded = true;
          lockedUsdc = nano.lockedUsdc ?? "0";
          setBoardValue("rd-market-board-nano", nano.taskCount ?? 0);
          setBoardValue("rd-market-board-open", (totals.open ?? 0) + (nano.open ?? 0));
          setBoardValue("rd-market-board-claimed", (totals.claimed ?? 0) + (nano.claimed ?? 0));
          setBoardValue("rd-market-board-active", (totals.active ?? 0) + (nano.active ?? 0));
          setBoardValue("rd-market-board-disputed", (totals.disputed ?? 0) + (nano.disputed ?? 0));
          setBoardValue("rd-market-board-resolved", (totals.resolved ?? 0) + (nano.resolved ?? 0));
          setBoardValue("rd-market-board-completed", (totals.completed ?? 0) + (nano.completed ?? 0));
          setBoardValue("rd-market-board-total", (totals.taskCount ?? 0) + (nano.taskCount ?? 0));
          setBoardValue("rd-market-board-disputed-meta", (totals.disputed ?? 0) + (nano.disputed ?? 0));
          setBoardValue("rd-market-board-resolved-meta", (totals.resolved ?? 0) + (nano.resolved ?? 0));
        }
      } catch (nanoError) {
        console.error("[nano market totals]", nanoError);
      }
      setBoardValue(
        "rd-market-board-locked",
        nanoIncluded
          ? formatWholeAzl(totals.lockedAzlWei) + " · " + fmtUsdc(lockedUsdc)
          : formatWholeAzl(totals.lockedAzlWei)
      );
      setBoardValue("rd-market-board-funded", formatWholeAzl(totals.fundedAzlWei));
      setBoardValue("rd-market-board-paid", formatWholeAzl(totals.releasedAzlWei));
      const completedNote = $("rd-market-board-completed-note");
      if (completedNote) completedNote.textContent = formatWholeAzl(totals.releasedAzlWei) + " paid to workers";
      const lockedUsd = $("rd-market-board-locked-usd");
      if (lockedUsd) {
        lockedUsd.textContent = lockedUsdAmount(totals.lockedAzlWei, lockedUsdc) +
          (nanoIncluded ? " · Standard + Micro + Nano" : " · Standard + Micro");
      }
    } catch (error) {
      console.error("[market totals]", error);
    }
  }

  function amountCell(amount) {

    return (

      '<span class="rd-market-amount">' +

      escapeHtml(fmtAzl(amount)) +

      '</span><span class="rd-market-usd">' +

      escapeHtml(fmtUsd(amount)) +

      "</span>"

    );

  }



  function fmtUsdc(raw) {

    if (window.azzleNanoMarket?.formatUsdc) return window.azzleNanoMarket.formatUsdc(raw) + " USDC";

    try {

      const n = Number(BigInt(raw ?? "0")) / 1e6;

      return Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: 6 }) + " USDC" : " / ";

    } catch {

      return " / ";

    }

  }



  function taskAmountCell(task) {

    if (taskMarket(task) === "nano") {

      return (

        '<span class="rd-market-amount">' +

        escapeHtml(fmtUsdc(task.totalAmountUsdc)) +

        '</span><span class="rd-market-usd">USDC Nano</span>'

      );

    }

    return amountCell(taskAmount(task));

  }



  function taskAmount(task) {

    if (taskMarket(task) === "nano") return task?.totalAmountUsdc;

    return task?.taskAmountAzl ?? task?.totalAmountAzlWei ?? task?.budgetAzl;

  }



  function fmtAgo(ts) {

    if (!ts) return " / ";

    const s = Math.floor(Date.now() / 1000) - Number(ts);

    if (s < 60) return s + "s ago";

    if (s < 3600) return Math.floor(s / 60) + "m ago";

    if (s < 86400) return Math.floor(s / 3600) + "h ago";

    return Math.floor(s / 86400) + "d ago";

  }



  function fmtDate(ts) {

    if (!ts) return " / ";

    return new Date(Number(ts) * 1000).toLocaleString(undefined, {

      month: "short",

      day: "numeric",

      year: "numeric",

      hour: "numeric",

      minute: "2-digit",

    });

  }



  function fmtDigest(digest) {

    if (!digest || typeof digest !== "string") return " / ";

    const hex = digest.startsWith("0x") ? digest : "0x" + digest;

    if (hex.length <= 18) return hex;

    return hex.slice(0, 10) + "…" + hex.slice(-8);

  }



  function escapeHtml(s) {

    return String(s)

      .replace(/&/g, "&amp;")

      .replace(/</g, "&lt;")

      .replace(/>/g, "&gt;")

      .replace(/"/g, "&quot;");

  }



  async function parseJsonResponse(res) {

    const text = await res.text();

    try {

      return text ? JSON.parse(text) : {};

    } catch {

      throw new Error(text.slice(0, 120) || "HTTP " + res.status);

    }

  }



  function taskMarket(task) {

    if (task?.market === "nano" || /^v2:nano:/i.test(String(task?.id || ""))) return "nano";

    if (task?.market === "micro" || /^v2:micro:/i.test(String(task?.id || ""))) return "micro";

    return "standard";

  }



  function marketLabel(task) {

    const market = taskMarket(task);

    if (market === "nano") return "Nano";

    if (market === "micro") return "Micro";

    return "Standard";

  }



  function displayTaskId(task) {

    return String(task?.localTaskId || task?.id || "").replace(/^v2:(standard|micro|nano):/i, "");

  }



  function namespacedTaskId(task) {

    const id = String(task?.id || "");

    if (/^v2:(standard|micro|nano):[1-9]\d*$/i.test(id)) return id;

    return "v2:" + taskMarket(task) + ":" + displayTaskId(task);

  }



  function normalizeListedTask(task, market) {

    return {

      ...task,

      market: task.market || market,

      taskAmountAzl: task.totalAmountAzlWei,

      fundedAzl: task.fundedAzlWei,

      lockedAzl: task.fundedAzlWei,

      registryAddress: task.registryAddress,

      state: task.state,

    };

  }



  async function fetchMarketTasks(params, market) {

    const query = new URLSearchParams(params);

    query.set("market", market);

    const res = await fetch("/api/get-open-tasks-v2?" + query, { cache: "no-store" });

    const data = await parseJsonResponse(res);

    if (!res.ok) throw new Error(data.message || data.error || "Could not load " + market + " tasks");

    return (data.tasks ?? []).map((task) => normalizeListedTask(task, market));

  }



  async function fetchNanoTasks({ openOnly = false, state = null } = {}) {

    const api = window.azzleNanoMarket;

    if (!api?.listNanoTasks) throw new Error("Nano market reader unavailable");

    const data = await api.listNanoTasks({ limit: 50, openOnly, state });

    return data.tasks ?? [];

  }



  async function fetchBothMarkets(params) {

    const requested = String(params?.state || "").toUpperCase();

    const openOnly = !requested || requested === "POSTED";

    const nanoState = !requested || requested === "POSTED" || requested === "ALL" ? null : requested;

    const results = await Promise.allSettled([

      fetchMarketTasks(params, "standard"),

      fetchMarketTasks(params, "micro"),

      fetchNanoTasks({ openOnly, state: nanoState }),

    ]);

    const tasks = [];

    const errors = [];

    results.forEach((result) => {

      if (result.status === "fulfilled") tasks.push(...result.value);

      else errors.push(result.reason);

    });

    if (!tasks.length && errors.length === 3) {

      throw errors[0] || new Error("Could not load open tasks");

    }

    return tasks.sort(

      (a, b) =>

        Number(b.deadline || 0) - Number(a.deadline || 0) ||

        Number(b.localTaskId || 0) - Number(a.localTaskId || 0)

    );

  }



  async function fetchOpenTasks() {

    const params = { limit: "100" };

    const type = $("rd-market-filter-type")?.value.trim();

    const capability = $("rd-market-filter-capability")?.value.trim();

    const minimum = $("rd-market-filter-min")?.value.trim();

    if (type) params.taskType = type;

    if (capability) params.capability = capability;

    if (minimum) params.minAmountAzlWei = (BigInt(Math.max(0, Number(minimum))) * 10n ** 18n).toString();

    const tasks = await fetchBothMarkets(params);

    const filtered = tasks.filter((task) => {
      if (taskMarket(task) !== "nano") return true;
      if (type || capability || minimum) return false;
      return true;
    });

    filtered.forEach((task) => v2Tasks.set(task.id, task));

    return filtered;

  }



  async function fetchRecentTasks() {

    const tasks = await fetchBothMarkets({ limit: "50", state: "ALL" });

    tasks.forEach((task) => v2Tasks.set(task.id, task));

    return tasks;

  }



  async function fetchStateTasks(state) {

    const params = { limit: "100", state };

    const type = $("rd-market-filter-type")?.value.trim();

    const capability = $("rd-market-filter-capability")?.value.trim();

    const minimum = $("rd-market-filter-min")?.value.trim();

    if (type) params.taskType = type;

    if (capability) params.capability = capability;

    if (minimum) params.minAmountAzlWei = (BigInt(Math.max(0, Number(minimum))) * 10n ** 18n).toString();

    const tasks = await fetchBothMarkets(params);

    const filtered = tasks.filter((task) => {
      if (taskMarket(task) !== "nano") return true;
      if (type || capability || minimum) return false;
      return String(task.state || "").toUpperCase() === String(state).toUpperCase();
    });

    filtered.forEach((task) => v2Tasks.set(task.id, task));

    return filtered;

  }



  async function fetchLegacyTasks() {

    const res = await fetch("/api/market/legacy?limit=100", { cache: "no-store" });

    const data = await parseJsonResponse(res);

    if (!res.ok) throw new Error(data.error || "Could not load archived V1 tasks");

    const tasks = (data.tasks ?? []).map((task) => ({

      ...task,

      protocolVersion: "v1-archived",

      taskAmountAzl: task.totalAmountWei,

      registryAddress: task.registry,

    }));

    tasks.forEach((task) => legacyTasks.set(task.id, task));

    return tasks;

  }



  function stateTone(state) {

    if (state === "POSTED") return "open";

    if (state === "CLAIMED" || state === "ACTIVE") return "live";

    if (state === "COMPLETED" || state === "RESOLVED") return "done";

    if (state === "DISPUTED") return "warn";

    return "other";

  }



  function stateBadge(state) {

    const tone = stateTone(state);

    return (

      '<span class="rd-market-state rd-market-state--' +

      tone +

      '">' +

      escapeHtml(state) +

      "</span>"

    );

  }



  function bindRowClicks(tbody) {

    if (!tbody) return;

    tbody.querySelectorAll(".rd-market-row").forEach((row) => {

      row.addEventListener("click", (event) => {
        if (event.target.closest("[data-claim-task], .rd-market-row-claim")) return;
        openDetail(row.dataset.id);
      });

      row.addEventListener("keydown", (e) => {

        if (e.key === "Enter" || e.key === " ") {

          e.preventDefault();

          openDetail(row.dataset.id);

        }

      });

    });

  }



  async function fetchTaskDetail(taskId) {

    if (currentView === "legacy" && legacyTasks.has(taskId)) return legacyTasks.get(taskId);

    const cached = v2Tasks.get(taskId);

    if (cached && taskMarket(cached) === "nano") return cached;

    if (/^v2:nano:/i.test(String(taskId))) {
      const localId = String(taskId).replace(/^v2:nano:/i, "");
      const task = await window.azzleNanoMarket.loadTask(localId);
      v2Tasks.set(task.id, task);
      return task;
    }

    const market = cached?.market || (/^v2:micro:/i.test(String(taskId)) ? "micro" : "standard");

    const res = await fetch(

      "/api/get-task?id=" + encodeURIComponent(taskId) + "&market=" + encodeURIComponent(market),

      { cache: "no-store" }

    );

    const data = await parseJsonResponse(res);

    if (!res.ok) throw new Error(data.error || "Could not load task");

    return data.task;

  }



  function detailRow(label, valueHtml) {

    return (

      "<div class=\"rd-market-detail-row\"><dt>" +

      escapeHtml(label) +

      "</dt><dd>" +

      valueHtml +

      "</dd></div>"

    );

  }



  function basescanAddr(addr) {

    if (!addr) return " / ";

    return (

      '<a href="' +

      BASESCAN +

      "/address/" +

      encodeURIComponent(addr) +

      '" target="_blank" rel="noopener">' +

      escapeHtml(shortAddr(addr)) +

      "</a>"

    );

  }



  function renderDetail(task) {

    const grid = $("rd-market-detail-grid");

    const scope = $("rd-market-detail-scope");

    const scopeText = $("rd-market-detail-description");

    const note = $("rd-market-detail-note");

    const links = $("rd-market-detail-links");

    const title = $("rd-market-detail-title");

    const sub = $("rd-market-detail-sub");

    const status = $("rd-market-detail-status");

    const actions = $("rd-market-detail-actions");



    if (!grid || !task) return;



    if (title) {

      title.textContent =

        task.protocolVersion === "v1-archived"

          ? "V1 archive task #" + task.id

          : marketLabel(task) + " · Task #" + displayTaskId(task);

    }

    if (sub) {

      if (task.protocolVersion === "v1-archived") {

        sub.textContent = "Archived V1 task · read-only historical reference · not actively maintained";

      } else {

      sub.textContent = task.discoveryPrivate

        ? "Private listing · negotiate scope via XMTP before claiming"

        : task.claimable

          ? (taskMarket(task) === "nano"
            ? "Open on Nano · USDC task. Join or submit from the Nano task page."
            : "Open on " + marketLabel(task) + " · claim access is an oracle-priced AZL fee; Action Credits cover eligible claims")

          : "State: " + task.state;

      }

    }

    if (status) {

      status.textContent = "";

      status.className = "rd-market-detail-status";

    }



    if (scope && scopeText) {

      if (task.description) {

        scopeText.textContent = task.description;

        scope.hidden = false;

      } else if (task.discoveryPrivate) {

        scopeText.textContent =

          "Private listing  /  scope is not published onchain. Agents must negotiate terms via XMTP before claiming.";

        scope.hidden = false;

      } else {

        scopeText.textContent = "";

        scope.hidden = true;

      }

    }



    const stateBadge =

      '<span class="rd-market-detail-badge rd-market-detail-badge--' +

      (task.claimable ? "open" : stateTone(task.state)) +

      '">' +

      escapeHtml(task.state) +

      "</span>";



    grid.innerHTML =

      detailRow("Market", marketLabel(task)) +

      detailRow("Status", stateBadge) +

      detailRow(

        "Task amount",

        taskMarket(task) === "nano"
          ? '<span class="rd-market-amount">' + escapeHtml(fmtUsdc(task.totalAmountUsdc)) + "</span>"
          : '<span class="rd-market-amount">' +

          escapeHtml(fmtAzl(taskAmount(task))) +

          '</span><span class="rd-market-usd">' +

          escapeHtml(fmtUsd(taskAmount(task))) +

          "</span>"

      ) +

      detailRow("Escrow locked", taskMarket(task) === "nano" ? escapeHtml(fmtUsdc(task.fundedUsdc)) : escapeHtml(fmtAzl(task.lockedAzl))) +

      detailRow(

        "Escrow funded",

        task.funded ? "Yes  /  full budget locked" : "Not yet  /  locks when poster funds"

      ) +

      detailRow("Deadline", escapeHtml(fmtDate(task.deadline))) +

      (task.listingDeadlineDays

        ? detailRow("Duration posted", escapeHtml(task.listingDeadlineDays + " days"))

        : "") +

      detailRow("Posted", escapeHtml(fmtDate(task.createdAt) + " (" + fmtAgo(task.createdAt) + ")")) +

      (task.updatedAt

        ? detailRow("Updated", escapeHtml(fmtDate(task.updatedAt)))

        : "") +

      detailRow("Poster", basescanAddr(task.poster)) +

      (task.worker ? detailRow("Worker", basescanAddr(task.worker)) : "") +

      detailRow("Settlement digest", "<code>" + escapeHtml(fmtDigest(task.settlementDigest)) + "</code>") +

      (task.protocolVersion === "v1-archived"

        ? detailRow("Protocol", "V1 archive  /  no V2 actions available")

        : "");



    grid.hidden = false;

    if (note) note.hidden = !task.description;



    if (links) {

      links.innerHTML =

        '<a href="' +

        BASESCAN +

        "/address/" +

        task.registryAddress +

        '" target="_blank" rel="noopener">TaskRegistry on BaseScan</a>' +

        '<a href="' +

        BASESCAN +

        "/address/" +

        task.escrowAddress +

        '" target="_blank" rel="noopener">Escrow vault</a>' +

        (task.protocolVersion === "v1-archived"

          ? '<span class="rd-market-archive-inline">Archived V1 only  /  do not use with the V2 wallet.</span>'

          : taskMarket(task) === "nano"
            ? '<a href="' + escapeHtml(task.nanoHref || ("/nano/task?id=" + displayTaskId(task))) + '">Open Nano task</a>'
            : "");

      links.hidden = false;

    }



    if (actions) {

      const api = walletApi();

      const address = api?.address?.toLowerCase();

      const canClaim =

        task.protocolVersion !== "v1-archived" &&

        taskMarket(task) !== "nano" &&

        task.state === "POSTED" &&

        address &&

        address !== task.poster?.toLowerCase();

      actions.innerHTML = canClaim

        ? '<button type="button" class="rd-action rd-action--primary" id="rd-market-claim">Claim task</button>' +

          '<p class="rd-market-claim-note" id="rd-market-claim-note">Checking AZL collateral and Base gas…</p>'

        : "";

      actions.hidden = !canClaim;

      if (canClaim) {

        $("rd-market-claim")?.addEventListener("click", () => claimTask(task));

        showClaimReadiness(api, namespacedTaskId(task));

      }

    }

    renderMarketSocial(task);

  }



  function renderMarketSocial(task) {

    const slot = $("rd-market-social");

    if (!slot || !window.azzleSocialCard || !task) return;

    const lane = task.protocolVersion === "v1-archived"

      ? "V1 archive"

      : marketLabel(task);

    const publicScope = Boolean(task.description) && !task.discoveryPrivate;

    const url = new URL(window.location.href);

    url.searchParams.set("task", String(task.id));

    const summary = String(task.description || "").replace(/\s+/g, " ").trim();

    slot.innerHTML = window.azzleSocialCard.render({

      kicker: "AZZLE · " + lane,

      title: lane + " · Task #" + displayTaskId(task),

      body: task.discoveryPrivate

        ? "Private listing. The brief stays off the open market."

        : (summary ? summary.slice(0, 160) : "Open on the AZZLE market."),

      meta: [

        taskMarket(task) === "nano" ? fmtUsdc(task.totalAmountUsdc) : fmtAzl(taskAmount(task)),

        publicScope ? "Public scope onchain" : task.discoveryPrivate ? "Private" : task.state,

      ].filter(Boolean).join(" · "),

      url: url.toString(),

      shareText: lane + " task #" + displayTaskId(task) + " on the AZZLE open market.",

    });

    window.azzleSocialCard.bind(slot);

  }



  async function showClaimReadiness(api, taskId) {

    const note = $("rd-market-claim-note");

    try {

      const readiness = await api.claimReadiness(taskId);

      if (!note) return;

      const collateral = readiness.hasCollateral

        ? "Collateral ready"

        : "Need " + fmtAzl(Number(readiness.shortfallAzl) * 1e18) + " more available AZL";

      const accessFee = readiness.usesActionCredit

        ? "1 Action Credit will be used for this claim"

        : "access fee " + fmtAzl(Number(readiness.chargedAccessFeeAzl) * 1e18);

      note.textContent =

        "Latched at posting: entry floor " +

        fmtAzl(Number(readiness.entryDepositAzl) * 1e18) +

        ", reserve locked " +

        fmtAzl(Number(readiness.liveTaskReserveAzl) * 1e18) +

        ", " +

        accessFee +

        ". Required available: " +

        fmtAzl(Number(readiness.requiredAvailableAzl) * 1e18) +

        " · " +

        collateral +

        " · " +

        (readiness.hasGas ? "Base gas ready" : "add ETH for Base gas") +

        ". Final eligibility is checked onchain.";

    } catch {

      if (note) note.textContent = "Latched claim quote unavailable. The contract checks eligibility when you claim.";

    }

  }



  function closeClaimConfirmation() {
    const modal = $("rd-claim-confirm-modal");
    if (!modal) return;
    modal.classList.remove("is-open");
    setTimeout(() => { modal.hidden = true; }, 180);
    pendingClaimTask = null;
  }

  async function openClaimConfirmation(task) {
    const modal = $("rd-claim-confirm-modal");
    const summary = $("rd-claim-confirm-summary");
    const fee = $("rd-claim-confirm-fee");
    const status = $("rd-claim-confirm-status");
    const submit = $("rd-claim-confirm-submit");
    if (!modal || !summary || !fee || !status || !submit) return;
    pendingClaimTask = task;
    modal.hidden = false;
    requestAnimationFrame(() => modal.classList.add("is-open"));
    summary.textContent = (taskMarket(task) === "micro" ? "Micro" : "Standard") +
      " task #" + displayTaskId(task) + " ? " + fmtAzl(taskAmount(task));
    fee.textContent = "Checking claim requirements...";
    status.textContent = "";
    submit.disabled = true;

    const api = walletApi();
    if (!api?.address) {
      fee.textContent = "Claim fee: " + (taskMarket(task) === "micro" ? "$0.50" : "$5") + " in oracle-priced AZL";
      status.textContent = "Sign in top-right before confirming.";
      return;
    }
    if (api.address.toLowerCase() === task.poster?.toLowerCase()) {
      status.textContent = "The task poster cannot claim their own task.";
      return;
    }
    try {
      const readiness = await api.claimReadiness(namespacedTaskId(task));
      fee.textContent = readiness.usesActionCredit
        ? "1 Action Credit will be used"
        : "Claim fee: " + (taskMarket(task) === "micro" ? "$0.50" : "$5") +
          " \u00b7 " + fmtAzl(Number(readiness.chargedAccessFeeAzl) * 1e18);
      const issues = [];
      if (!readiness.hasCollateral) issues.push("add " + fmtAzl(Number(readiness.shortfallAzl) * 1e18) + " collateral");
      if (!readiness.hasGas) issues.push("add ETH for Base gas");
      if (issues.length) {
        status.textContent = "Cannot claim yet: " + issues.join(" and ") + ".";
      } else {
        status.textContent = "Collateral and gas are ready. This transaction assigns the task to your wallet.";
        submit.disabled = false;
      }
    } catch (error) {
      status.textContent = error?.message ?? "Could not check claim requirements.";
    }
  }

  async function confirmPendingClaim() {
    if (!pendingClaimTask) return;
    const task = pendingClaimTask;
    const submit = $("rd-claim-confirm-submit");
    if (submit) submit.disabled = true;
    try {
      await claimTask(task, (message) => {
        const status = $("rd-claim-confirm-status");
        if (status) status.textContent = message;
      });
      closeClaimConfirmation();
    } catch {
      if (submit) submit.disabled = false;
    }
  }

  async function claimTask(task, onProgress) {

    const api = walletApi();

    if (!api?.address) {

      setDetailStatus("Sign in top-right to claim.", "err");

      return;

    }

    const button = $("rd-market-claim");

    if (button) button.disabled = true;

    try {

      setDetailStatus("Confirm the claim in your wallet…", "busy");

      const result = await api.claimV2(namespacedTaskId(task), (message) => {

        setDetailStatus(message, "busy");
        onProgress?.(message);

      });

      setDetailStatus("Claimed on Base: " + result.hash, "ok");

      await loadOpenTasks();

      if (openTaskId) await openDetail(openTaskId);

    } catch (error) {

      setDetailStatus(error?.message ?? "Could not claim task", "err");

      if (button) button.disabled = false;
      throw error;

    }

  }



  function setDetailStatus(text, kind) {

    const el = $("rd-market-detail-status");

    if (!el) return;

    el.textContent = text;

    el.className = "rd-market-detail-status" + (kind ? " " + kind : "");

  }



  function syncUrl(taskId) {

    const url = new URL(window.location.href);

    if (taskId) {

      url.searchParams.set("task", taskId);

    } else {

      url.searchParams.delete("task");

      url.searchParams.delete("id");

    }

    history.replaceState(null, "", url.pathname + url.search + url.hash);

  }



  let pageScrollY = 0;

  let pageScrollLocked = false;

  function lockPageScroll() {

    if (pageScrollLocked) return;

    pageScrollLocked = true;

    pageScrollY = window.scrollY || document.documentElement.scrollTop || 0;

    document.documentElement.classList.add("rd-market-modal-open");

    document.body.classList.add("rd-market-modal-open");

    document.body.style.position = "fixed";

    document.body.style.top = "-" + pageScrollY + "px";

    document.body.style.left = "0";

    document.body.style.right = "0";

    document.body.style.width = "100%";

  }

  function unlockPageScroll() {

    if (!pageScrollLocked) return;

    pageScrollLocked = false;

    document.documentElement.classList.remove("rd-market-modal-open");

    document.body.classList.remove("rd-market-modal-open");

    document.body.style.position = "";

    document.body.style.top = "";

    document.body.style.left = "";

    document.body.style.right = "";

    document.body.style.width = "";

    window.scrollTo(0, pageScrollY);

  }



  function closeDetail() {

    const modal = $("rd-market-detail-modal");

    if (!modal || modal.hidden) return;

    if (closeModalTimer) window.clearTimeout(closeModalTimer);

    modal.classList.remove("rd-market-detail-modal--open");

    let done = false;

    const finish = () => {

      if (done) return;

      done = true;

      if (!modal.classList.contains("rd-market-detail-modal--open")) modal.hidden = true;

    };

    modal.addEventListener("transitionend", (e) => {

      if (e.target === modal && e.propertyName === "opacity") finish();

    }, { once: true });

    closeModalTimer = window.setTimeout(finish, 320);

    openTaskId = null;

    syncUrl(null);

    unlockPageScroll();

    document.querySelector(".rd-market-detail-panel")?.scrollTo({ top: 0, behavior: "auto" });

  }



  async function openDetail(taskId) {

    const modal = $("rd-market-detail-modal");

    const grid = $("rd-market-detail-grid");

    const note = $("rd-market-detail-note");

    const links = $("rd-market-detail-links");

    if (!modal || !taskId) return;



    if (closeModalTimer) window.clearTimeout(closeModalTimer);

    openTaskId = String(taskId);

    modal.hidden = false;

    modal.querySelector(".rd-market-detail-panel")?.scrollTo({ top: 0, behavior: "auto" });

    modal.classList.remove("rd-market-detail-modal--open");

    requestAnimationFrame(() => {

      requestAnimationFrame(() => modal.classList.add("rd-market-detail-modal--open"));

    });

    lockPageScroll();

    syncUrl(openTaskId);



    if (grid) grid.hidden = true;

    if ($("rd-market-detail-scope")) $("rd-market-detail-scope").hidden = true;

    if ($("rd-market-social")) $("rd-market-social").replaceChildren();

    if (note) note.hidden = true;

    if (links) links.hidden = true;

    setDetailStatus("Loading task #" + openTaskId + "…", "busy");



    try {

      const task = await fetchTaskDetail(openTaskId);

      activeTask = task;

      renderDetail(task);

    } catch (e) {

      setDetailStatus((e && e.message) || "Could not load task", "err");

    }

  }



  function marketBadge(task) {

    const market = taskMarket(task);

    return (

      '<span class="rd-market-lane' +

      (market === "micro" ? " rd-market-lane--micro" : "") +

      (market === "nano" ? " rd-market-lane--nano" : "") +

      '">' +

      marketLabel(task) +

      "</span>"

    );

  }



  function renderOpenRows(tasks) {

    const tbody = $("rd-market-rows");

    if (!tbody) return;

    tbody.innerHTML = tasks

      .map(

        (t) =>

          "<tr class=\"rd-market-row\" data-id=\"" +

          escapeHtml(t.id) +

          "\" tabindex=\"0\" role=\"button\" aria-label=\"Open task #" +

          escapeHtml(displayTaskId(t)) +

          "\">" +

          "<td><span class=\"rd-market-id\">#" +

          escapeHtml(displayTaskId(t)) +

          "</span>" +

          marketBadge(t) +

          "</td>" +

          "<td>" +

          taskAmountCell(t) +

          "</td>" +

          "<td><span class=\"rd-market-addr\" title=\"" +

          escapeHtml(t.poster || "") +

          "\">" +

          shortAddr(t.poster) +

          "</span></td>" +

          "<td>" +

          fmtAgo(t.createdAt) +

          "</td>" +

          "<td><span class=\"rd-market-row-actions\">" +
          (taskMarket(t) === "nano"
            ? "<a class=\"rd-market-row-claim\" href=\"" + escapeHtml(t.nanoHref || ("/nano/task?id=" + displayTaskId(t))) + "\">Open Nano</a>"
            : "<button type=\"button\" class=\"rd-market-row-claim\" data-claim-task=\"" +
              escapeHtml(t.id) +
              "\">Claim <span class=\"rd-market-claim-dot\" aria-hidden=\"true\"></span> " +
              (taskMarket(t) === "micro" ? "$0.50" : "$5") +
              "</button>") +
          "<span class=\"rd-market-open-hint\">View</span></span></td>" +

          "</tr>"

      )

      .join("");

    bindRowClicks(tbody);
    tbody.querySelectorAll("[data-claim-task]").forEach((button) => {
      button.addEventListener("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        const task = v2Tasks.get(button.dataset.claimTask);
        if (!task || taskMarket(task) === "nano") return;
        await openClaimConfirmation(task);
      });
    });

  }


  function renderHistoryRows(tasks, tbodyId) {

    const tbody = $(tbodyId || "rd-market-history-rows");

    if (!tbody) return;

    tbody.innerHTML = tasks

      .map(

        (t) =>

          "<tr class=\"rd-market-row\" data-id=\"" +

          escapeHtml(t.id) +

          "\" tabindex=\"0\" role=\"button\" aria-label=\"Open task #" +

          escapeHtml(displayTaskId(t)) +

          "\">" +

          "<td><span class=\"rd-market-id\">#" +

          escapeHtml(displayTaskId(t)) +

          "</span>" +

          marketBadge(t) +

          "</td>" +

          "<td>" +

          stateBadge(t.state) +

          "</td>" +

          "<td>" +

          taskAmountCell(t) +

          "</td>" +

          "<td><span class=\"rd-market-addr\" title=\"" +

          escapeHtml(t.poster || "") +

          "\">" +

          shortAddr(t.poster) +

          "</span></td>" +

          "<td><span class=\"rd-market-addr\" title=\"" +

          escapeHtml(t.worker || "") +

          "\">" +

          (t.worker ? shortAddr(t.worker) : " / ") +

          "</span></td>" +

          "<td>" +

          fmtAgo(t.createdAt) +

          "</td>" +

          "<td><span class=\"rd-market-open-hint\">View</span></td>" +

          "</tr>"

      )

      .join("");

    bindRowClicks(tbody);

  }



  function renderLegacyRows(tasks) {

    const tbody = $("rd-market-legacy-rows");

    if (!tbody) return;

    tbody.innerHTML = tasks.map((t) =>

      "<tr class=\"rd-market-row\" data-id=\"" + escapeHtml(t.id) + "\" tabindex=\"0\" role=\"button\">" +

      "<td><span class=\"rd-market-id\">#" + escapeHtml(t.id) + "</span></td>" +

      "<td>" + escapeHtml(fmtAzl(t.taskAmountAzl)) + "</td>" +

      "<td><span class=\"rd-market-addr\" title=\"" + escapeHtml(t.poster || "") + "\">" + shortAddr(t.poster) + "</span></td>" +

      "<td>" + escapeHtml(fmtAgo(t.createdAt)) + "</td>" +

      "<td><span class=\"rd-market-open-hint\">Read only</span></td></tr>"

    ).join("");

    bindRowClicks(tbody);

  }



  async function loadOpenTasks() {

    const tableWrap = $("rd-market-table-wrap");

    const empty = $("rd-market-empty");

    const foot = $("rd-market-foot");



    setStatus("Loading Standard, Micro, and Nano tasks…", "busy");

    if (tableWrap) tableWrap.hidden = true;

    if (empty) empty.hidden = true;

    if (foot) foot.hidden = true;



    try {

      const [, tasks] = await Promise.all([fetchAzlUsdPrice(), fetchOpenTasks()]);

      if (!tasks.length) {

        setStatus("No open tasks on Standard, Micro, or Nano.", undefined);

        if (empty) empty.hidden = false;

        if (currentView === "open") closeDetail();

        return;

      }



      renderOpenRows(tasks);

      if (tableWrap) tableWrap.hidden = false;

      if (foot) foot.hidden = false;

      setStatus(

        tasks.length +

          " open task" +

          (tasks.length === 1 ? "" : "s") +

          " on Standard, Micro, and Nano · click a row for details.",

        "ok"

      );



      if (openTaskId) {

        openDetail(openTaskId);

      }

    } catch (e) {

      const msg = (e && e.message) || "Could not load open tasks";

      setStatus(msg, "err");

      if (msg.includes("429") || msg.toLowerCase().includes("rate")) {

        setTimeout(loadOpenTasks, 30000);

      }

    }

  }



  async function loadHistoryTasks() {

    const tableWrap = $("rd-market-history-wrap");

    const empty = $("rd-market-history-empty");

    const foot = $("rd-market-history-foot");



    setStatus("Loading task history…", "busy");

    if (tableWrap) tableWrap.hidden = true;

    if (empty) empty.hidden = true;

    if (foot) foot.hidden = true;



    try {

      const [, tasks] = await Promise.all([fetchAzlUsdPrice(), fetchRecentTasks()]);

      if (!tasks.length) {

        setStatus("No tasks indexed yet.", undefined);

        if (empty) empty.hidden = false;

        return;

      }



      renderHistoryRows(tasks);

      if (tableWrap) tableWrap.hidden = false;

      if (foot) foot.hidden = false;

      setStatus(

        tasks.length + " recent task" + (tasks.length === 1 ? "" : "s") + " on Base · click a row for details.",

        "ok"

      );



      if (openTaskId) {

        openDetail(openTaskId);

      }

    } catch (e) {

      const msg = (e && e.message) || "Could not load task history";

      setStatus(msg, "err");

      if (msg.includes("429") || msg.toLowerCase().includes("rate")) {

        setTimeout(loadHistoryTasks, 30000);

      }

    }

  }



  const STATE_VIEWS = {

    claimed: { state: "CLAIMED", title: "Claimed tasks", lead: "Claimed Standard, Micro, and Nano jobs waiting on the next lifecycle step." },

    active: { state: "ACTIVE", title: "Active tasks", lead: "Funded Standard, Micro, and Nano jobs with work underway." },

    completed: { state: "COMPLETED", title: "Completed tasks", lead: "Settled Standard, Micro, and Nano jobs after the worker was paid." },

    disputed: { state: "DISPUTED", title: "Disputed tasks", lead: "Standard, Micro, and Nano jobs with escrow frozen until a ruling or timeout." },

    resolved: { state: "RESOLVED", title: "Resolved tasks", lead: "Standard, Micro, and Nano jobs closed by a ruling." },

  };



  async function loadStateTasks(view) {

    const meta = STATE_VIEWS[view];

    if (!meta) return loadOpenTasks();

    const tableWrap = $("rd-market-" + view + "-wrap");

    const empty = $("rd-market-" + view + "-empty");

    const foot = $("rd-market-" + view + "-foot");

    setStatus("Loading " + view + " tasks…", "busy");

    if (tableWrap) tableWrap.hidden = true;

    if (empty) empty.hidden = true;

    if (foot) foot.hidden = true;

    try {

      const [, tasks] = await Promise.all([fetchAzlUsdPrice(), fetchStateTasks(meta.state)]);

      if (!tasks.length) {

        setStatus("No " + view + " tasks on Standard, Micro, or Nano.", undefined);

        if (empty) empty.hidden = false;

        if (currentView === view) closeDetail();

        return;

      }

      renderHistoryRows(tasks, "rd-market-" + view + "-rows");

      if (tableWrap) tableWrap.hidden = false;

      if (foot) foot.hidden = false;

      setStatus(

        tasks.length + " " + view + " task" + (tasks.length === 1 ? "" : "s") + " on Standard, Micro, and Nano · click a row for details.",

        "ok"

      );

      if (openTaskId) openDetail(openTaskId);

    } catch (e) {

      const msg = (e && e.message) || ("Could not load " + view + " tasks");

      setStatus(msg, "err");

      if (msg.includes("429") || msg.toLowerCase().includes("rate")) {

        setTimeout(() => loadStateTasks(view), 30000);

      }

    }

  }



  async function loadLegacyTasks() {

    const tableWrap = $("rd-market-legacy-wrap");

    const empty = $("rd-market-legacy-empty");

    const foot = $("rd-market-legacy-foot");

    setStatus("Loading archived V1 tasks…", "busy");

    if (tableWrap) tableWrap.hidden = true;

    if (empty) empty.hidden = true;

    if (foot) foot.hidden = false;

    try {

      const [, tasks] = await Promise.all([fetchAzlUsdPrice(), fetchLegacyTasks()]);

      if (!tasks.length) {

        setStatus("No archived V1 tasks found.", undefined);

        if (empty) empty.hidden = false;

        return;

      }

      renderLegacyRows(tasks);

      if (tableWrap) tableWrap.hidden = false;

      setStatus(tasks.length + " archived V1 task" + (tasks.length === 1 ? "" : "s") + " · read only.", undefined);

    } catch (e) {

      const msg = (e && e.message) || "";

      if (msg === "not_found" || msg.toLowerCase().includes("not found")) {

        setStatus("Archived V1 data is unavailable in this deployment.", undefined);

        if (empty) {

          empty.textContent = "No archived V1 data is available here. V1 is historical and no longer maintained.";

          empty.hidden = false;

        }

      } else if (msg.toLowerCase().includes("rate") || msg.includes("429")) {

        setStatus("V1 archive RPC is busy. Try refresh in a moment.", undefined);

        if (empty) {

          empty.textContent = "The archived V1 registry is live, but its public RPC is rate-limited right now.";

          empty.hidden = false;

        }

      } else {

        setStatus(msg || "Could not load archived V1 tasks", "err");

      }

    }

  }



  function loadCurrentView() {

    if (currentView === "history") return loadHistoryTasks();

    if (currentView === "legacy") return loadLegacyTasks();

    if (STATE_VIEWS[currentView]) return loadStateTasks(currentView);

    return loadOpenTasks();

  }



  function syncViewUrl() {

    const url = new URL(window.location.href);

    if (currentView && currentView !== "open") {

      url.searchParams.set("view", currentView);

    } else {

      url.searchParams.delete("view");

    }

    history.replaceState(null, "", url.pathname + url.search + url.hash);

  }



  function setView(view) {

    const allowed = ["open", "claimed", "active", "completed", "disputed", "resolved", "history", "legacy"];

    const next = allowed.includes(view) ? view : "open";

    currentView = next;

    const filters = $("rd-market-filters");

    const title = $("rd-market-title");

    const lead = $("rd-market-lead");

    allowed.forEach((name) => {

      const tab = $("rd-market-view-" + name);

      const panel = $("rd-market-panel-" + name);

      if (tab) {

        tab.classList.toggle("on", next === name);

        tab.setAttribute("aria-selected", next === name ? "true" : "false");

      }

      if (panel) panel.hidden = next !== name;

    });

    if (filters) filters.hidden = next === "legacy";

    if (title) {

      title.textContent = next === "history"

        ? "Task history"

        : next === "legacy"

          ? "V1 archive"

          : STATE_VIEWS[next]

            ? STATE_VIEWS[next].title

            : "Open market";

    }

    if (lead) {

      lead.textContent =

        next === "history"

          ? "Recent tasks across all states on Base  /  settled, active, and closed."

          : next === "legacy"

            ? "Archived V1 tasks  /  read-only historical reference, not part of the actively maintained protocol."

          : STATE_VIEWS[next]

            ? STATE_VIEWS[next].lead

            : "Open Standard, Micro, and Nano tasks on Base. AZL claims use oracle-priced access; Nano jobs settle in USDC.";

    }

    syncViewUrl();

    loadCurrentView();

  }



  function scheduleRefresh() {

    clearInterval(refreshTimer);

    refreshTimer = setInterval(() => { loadMarketTotals(); loadCurrentView(); }, 120000);

  }



  document.addEventListener("DOMContentLoaded", () => {

    const detailModal = $("rd-market-detail-modal");
    const claimModal = $("rd-claim-confirm-modal");
    if (detailModal) document.body.appendChild(detailModal);
    if (claimModal) document.body.appendChild(claimModal);

    $("rd-market-refresh")?.addEventListener("click", () => { loadMarketTotals(); loadCurrentView(); });

    $("rd-market-filter-apply")?.addEventListener("click", loadCurrentView);

    ["open", "claimed", "active", "completed", "disputed", "resolved", "history", "legacy"].forEach((name) => {

      $("rd-market-view-" + name)?.addEventListener("click", () => setView(name));

    });

    document.querySelectorAll("[data-board-view]").forEach((cell) => {

      cell.addEventListener("click", () => setView(cell.getAttribute("data-board-view")));

    });

    $("rd-claim-confirm-cancel")?.addEventListener("click", closeClaimConfirmation);
    $("rd-claim-confirm-backdrop")?.addEventListener("click", closeClaimConfirmation);
    $("rd-claim-confirm-submit")?.addEventListener("click", confirmPendingClaim);
    $("rd-market-detail-close")?.addEventListener("click", closeDetail);

    $("rd-market-detail-backdrop")?.addEventListener("click", closeDetail);

    window.addEventListener("azzle-wallet-change", () => {

      if (activeTask && !($("rd-market-detail-modal")?.hidden)) renderDetail(activeTask);

    });

    document.addEventListener("keydown", (e) => {

      if (e.key === "Escape" && !$("rd-market-detail-modal")?.hidden) closeDetail();

    });



    const params = new URLSearchParams(window.location.search);

    openTaskId = params.get("task") || params.get("id");

    const view = params.get("view");

    if (view === "collaborative") {
      const crowd = params.get("crowd");
      window.location.replace(crowd ? "/crowdfund?crowd=" + encodeURIComponent(crowd) : "/crowdfund");
      return;
    }

    if (["claimed", "active", "completed", "disputed", "resolved", "history", "legacy"].includes(view)) currentView = view;



    loadMarketTotals();

    setView(currentView);

    scheduleRefresh();

  });

})();
