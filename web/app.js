/**
 * DataPort v3.0 — Контролер аналітики для ДМВВТ
 */
(function () {
  "use strict";

  (function ensureDbBridge() {
    const sb = window.supabaseClient || window.sbClient || {};
    const demo = window.DEMO_DATA || window.demoData || {};
    if (!window.DataPortDB) window.DataPortDB = {};
    const d = window.DataPortDB;

    if (typeof d.isSupabaseConfigured !== "function") {
      d.isSupabaseConfigured = () =>
        typeof sb.hasValidCredentials === "function" ? sb.hasValidCredentials() : false;
    }
    if (typeof d.hasSession !== "function") {
      d.hasSession = () =>
        typeof sb.hasSession === "function"
          ? sb.hasSession()
          : sessionStorage.getItem("dataport_session_active") === "1";
    }
    if (typeof d.getUser !== "function") {
      d.getUser = () =>
        typeof sb.getUser === "function"
          ? sb.getUser()
          : { email: sessionStorage.getItem("dataport_user_email") || "analyst@mtu.gov.ua" };
    }
    if (typeof d.signIn !== "function") {
      d.signIn = async (email, password) => {
        if (typeof sb.signIn !== "function") throw new Error("Клієнт Supabase не завантажений.");
        const res = await sb.signIn(email, password);
        if (res && res.error) throw res.error;
        try {
          sessionStorage.setItem("dataport_session_active", "1");
          if (email) sessionStorage.setItem("dataport_user_email", email);
        } catch (_) {}
        return res;
      };
    }
    if (typeof d.signOut !== "function") {
      d.signOut = async () => {
        try {
          sessionStorage.removeItem("dataport_session_active");
          sessionStorage.removeItem("dataport_user_email");
          sessionStorage.removeItem("dataport_local_user");
        } catch (_) {}
        if (typeof sb.signOut === "function") return await sb.signOut();
        return { error: null };
      };
    }
    if (typeof d.loadAllData !== "function") {
      d.loadAllData = async () => {
        let live = null;
        let liveError = null;
        try {
          if (typeof sb.fetchAllData === "function") live = await sb.fetchAllData();
        } catch (e) {
          liveError = e;
          console.warn("Supabase fetch failed:", e);
        }
        const hasLive = live && Array.isArray(live.cargo);
        if (hasLive) {
          return {
            source: "supabase",
            cargoView: live.cargo || [],
            portVessels: live.portVessels || [],
            notes: live.notes || [],
            operators: live.operatorsDict || [],
            corridorsCargo: live.corridors || [],
            corridorsVessels: live.corridorsVessels || [],
            corridorsAttacks: live.attacks || [],
            shipCalls: live.shipCalls || [],
            cargoByBerth: live.berths || []
          };
        }
        const configured = typeof sb.hasValidCredentials === "function" && sb.hasValidCredentials();
        if (configured) {
          throw liveError || new Error("Не вдалося завантажити дані з Supabase. Перевірте схему БД і RLS.");
        }
        return {
          source: "demo",
          cargoView: demo.cargo || demo.cargoView || [],
          portVessels: demo.portVessels || [],
          notes: demo.notes || [],
          operators: demo.operatorsDict || demo.operators || [],
          corridorsCargo: demo.corridors || demo.corridorsCargo || [],
          corridorsVessels: demo.corridorsVessels || [],
          corridorsAttacks: demo.attacks || demo.corridorsAttacks || [],
          shipCalls: demo.shipCalls || [],
          cargoByBerth: demo.berths || demo.cargoByBerth || []
        };
      };
    }
  })();

  const PALETTE = [
    "#0f2744", "#0284c7", "#0d9488", "#059669",
    "#4f46e5", "#d97706", "#0891b2", "#475569"
  ];

  const state = {
    data: null,
    filteredCargo: [],
    charts: {},
    currentPage: "dashboard",
    periodMode: "single",
    trendMode: "directions",
    portChartMode: "bar",
    opSort: { key: "volume", dir: "desc" },
    quickSearch: "",
    autoRefreshTimer: null,
    crossFilters: { operator: "", cargo: "" },
    filters: { period: "", port: "", cluster: "", direction: "", cargoGroup: "" }
  };

  const $ = (id) => document.getElementById(id);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtNum(n, digits = 2) {
    if (n == null || Number.isNaN(Number(n))) return "—";
    return Number(n).toLocaleString("uk-UA", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    });
  }

  function fmtCompact(n) {
    const v = Number(n) || 0;
    if (v >= 1000) return `${(v / 1000).toFixed(1).replace(".", ",")} тис.`;
    return fmtNum(v, 1);
  }

  function uniqueSorted(arr) {
    return [...new Set(arr.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), "uk"));
  }

  function show(el, on = true) { if (el) el.style.display = on ? "" : "none"; }
  function setText(id, text) { const el = $(id); if (el) el.textContent = text; }

  function showNotice(msg) {
    const box = $("globalNotice");
    if (!box) return;
    box.textContent = msg || "";
    box.style.display = msg ? "" : "none";
  }

  function hideSplash() {
    const splash = $("splashScreen");
    if (splash) {
      splash.classList.add("hidden");
      splash.setAttribute("aria-hidden", "true");
      splash.style.display = "none";
    }
  }

  function showAuth() {
    hideSplash();
    show($("appShell"), false);
    const gate = $("authGate");
    if (gate) { gate.style.display = ""; gate.classList.remove("hidden"); }
  }

  function showApp() {
    hideSplash();
    const gate = $("authGate");
    if (gate) { gate.style.display = "none"; gate.classList.add("hidden"); }
    const shell = $("appShell");
    if (shell) { shell.style.display = ""; shell.classList.remove("hidden"); }
  }

  async function handleLogin(e) {
    e.preventDefault();
    const email = ($("accessEmail")?.value || "").trim();
    const password = ($("accessPassword")?.value || "").trim();
    const errBox = $("authError");
    if (errBox) { errBox.style.display = "none"; errBox.textContent = ""; }
    try {
      if (!email || !password) throw new Error("Введіть електронну пошту та пароль доступу.");
      if (!window.DataPortDB.isSupabaseConfigured()) throw new Error("Supabase не налаштовано (SUPABASE_URL / SUPABASE_ANON_KEY).");
      const res = await window.DataPortDB.signIn(email, password);
      if (res && res.error) throw res.error;
      sessionStorage.setItem("dataport_session_active", "1");
      await bootApp();
    } catch (err) {
      console.error(err);
      if (errBox) { errBox.textContent = err?.message || String(err) || "Помилка входу."; errBox.style.display = "block"; }
    }
  }

  async function handleLogout() {
    if (state.autoRefreshTimer) { clearInterval(state.autoRefreshTimer); state.autoRefreshTimer = null; }
    await window.DataPortDB.signOut();
    destroyCharts();
    state.data = null;
    showAuth();
  }

  function matchesPeriodMode(rowPeriod, selectedPeriod) {
    if (state.periodMode === "all" || !selectedPeriod) return true;
    if (state.periodMode === "ytd") {
      const yr = selectedPeriod.slice(0, 4);
      return rowPeriod && rowPeriod.startsWith(yr + "-") && rowPeriod <= selectedPeriod;
    }
    return rowPeriod === selectedPeriod;
  }

  function applyFilters(ignoreDirection = false) {
    if (!state.data) return [];
    let rows = state.data.cargoView || [];
    const f = state.filters;
    rows = rows.filter((r) => matchesPeriodMode(r.period, f.period));
    if (f.port) rows = rows.filter((r) => r.port_name === f.port);
    if (f.cluster) rows = rows.filter((r) => r.cluster === f.cluster);
    if (!ignoreDirection && f.direction) rows = rows.filter((r) => r.direction === f.direction);
    if (f.cargoGroup) rows = rows.filter((r) => r.group_level_1 === f.cargoGroup);
    if (state.crossFilters.operator) rows = rows.filter((r) => r.operator_name === state.crossFilters.operator);
    if (state.crossFilters.cargo) rows = rows.filter((r) => r.cargo_name === state.crossFilters.cargo);
    if (state.quickSearch) {
      const q = state.quickSearch.toLowerCase();
      rows = rows.filter((r) => `${r.port_name} ${r.operator_name} ${r.cargo_name} ${r.cluster}`.toLowerCase().includes(q));
    }
    if (!ignoreDirection) state.filteredCargo = rows;
    return rows;
  }

  function getSliceLabel() {
    const parts = [];
    if (state.periodMode === "all") parts.push("Усі періоди");
    else if (state.periodMode === "ytd" && state.filters.period) parts.push(`YTD до ${state.filters.period}`);
    else if (state.filters.period) parts.push(state.filters.period);
    if (state.filters.cluster) parts.push(state.filters.cluster);
    if (state.filters.port) parts.push(state.filters.port);
    if (state.filters.direction) parts.push(state.filters.direction);
    if (state.filters.cargoGroup) parts.push(state.filters.cargoGroup);
    return parts.join(" · ") || "Усі дані";
  }

  function renderCrossFilters() {
    const bar = $("activeCrossFilters");
    if (!bar) return;
    const chips = [];
    if (state.crossFilters.operator) {
      chips.push(`<span class="xf-chip">Оператор: ${escapeHtml(state.crossFilters.operator)} <button type="button" data-clear-xf="operator">×</button></span>`);
    }
    if (state.crossFilters.cargo) {
      chips.push(`<span class="xf-chip">Вантаж: ${escapeHtml(state.crossFilters.cargo)} <button type="button" data-clear-xf="cargo">×</button></span>`);
    }
    bar.innerHTML = chips.join("");
    bar.querySelectorAll("[data-clear-xf]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.crossFilters[btn.getAttribute("data-clear-xf")] = "";
        refreshDashboard();
      });
    });
  }

  function renderDirectionPills() {
    const host = $("directionPills");
    if (!host) return;
    const base = applyFilters(true);
    const total = base.reduce((s, r) => s + (Number(r.volume) || 0), 0);
    const byDir = {};
    base.forEach((r) => {
      const k = r.direction || "Інше";
      byDir[k] = (byDir[k] || 0) + (Number(r.volume) || 0);
    });
    const dirs = ["Експорт", "Імпорт", "Транзит", "Внутрішнє сполучення"].filter((d) => byDir[d] > 0 || state.filters.direction === d);
    const active = state.filters.direction;

    host.innerHTML = [
      `<button type="button" class="btn status-pill-btn${!active ? " is-active" : ""}" data-dir-pill="">Усі напрямки · <b>${fmtNum(total, 1)}</b></button>`,
      ...dirs.map((d) => {
        const short = d === "Внутрішнє сполучення" ? "Внутрішнє" : d;
        return `<button type="button" class="btn status-pill-btn${active === d ? " is-active" : ""}" data-dir-pill="${escapeHtml(d)}">${escapeHtml(short)} · <b>${fmtNum(byDir[d] || 0, 1)}</b></button>`;
      })
    ].join("");

    host.querySelectorAll("[data-dir-pill]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = btn.getAttribute("data-dir-pill") || "";
        state.filters.direction = val;
        if ($("dashDirection")) $("dashDirection").value = val;
        refreshDashboard();
      });
    });
  }

  function renderPortHorizonGrid(rows) {
    const grid = $("portHorizonGrid");
    if (!grid) return;
    const byPort = {};
    rows.forEach((r) => {
      const k = r.port_name || "—";
      if (!byPort[k]) byPort[k] = { port: k, vol: 0, prev: 0 };
      byPort[k].vol += Number(r.volume) || 0;
      byPort[k].prev += Number(r.prev_year) || 0;
    });
    const total = Object.values(byPort).reduce((s, p) => s + p.vol, 0) || 1;
    const top4 = Object.values(byPort).sort((a, b) => b.vol - a.vol).slice(0, 4);

    if (!top4.length) {
      grid.innerHTML = `<div class="text-muted small p-3">Немає даних по портах</div>`;
      return;
    }

    grid.innerHTML = top4.map((p, i) => {
      const yoy = p.prev > 0 ? ((p.vol - p.prev) / p.prev) * 100 : null;
      const isAct = state.filters.port === p.port ? " is-active" : "";
      const yoyCls = yoy == null ? "text-muted" : yoy >= 0 ? "text-success" : "text-danger";
      const yoyTxt = yoy == null ? "YoY: —" : `${yoy >= 0 ? "+" : ""}${fmtNum(yoy, 1)}% YoY`;
      return `<div class="horizon-tile${isAct}" data-horizon-port="${escapeHtml(p.port)}" tabindex="0">
        <div class="d-flex align-items-center justify-content-between mb-1">
          <span class="small fw-semibold text-truncate" title="${escapeHtml(p.port)}">
            <span class="d-inline-block rounded-circle me-1" style="width:9px;height:9px;background:${PALETTE[i % PALETTE.length]};"></span>${escapeHtml(p.port.replace("морський порт", "МП"))}
          </span>
          <span class="badge bg-light text-dark border">${fmtNum((p.vol / total) * 100, 1)}%</span>
        </div>
        <div class="h4 fw-bold mb-0 tabular-nums">${fmtNum(p.vol, 1)} <small class="fs-6 fw-normal text-muted">тис. т</small></div>
        <div class="small fw-semibold ${yoyCls}">${yoyTxt}</div>
      </div>`;
    }).join("");

    grid.querySelectorAll("[data-horizon-port]").forEach((tile) => {
      tile.addEventListener("click", () => {
        const port = tile.getAttribute("data-horizon-port");
        const next = state.filters.port === port ? "" : port;
        state.filters.port = next;
        if ($("dashPort")) $("dashPort").value = next;
        refreshDashboard();
      });
    });
  }

  function fillSelect(id, values, selected, allLabel = "Усі") {
    const el = $(id);
    if (!el) return;
    const prev = selected !== undefined ? selected : el.value;
    el.innerHTML = `<option value="">${escapeHtml(allLabel)}</option>` + values.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
    if (prev && values.includes(prev)) el.value = prev;
  }

  function populateFilterControls() {
    const cargo = state.data?.cargoView || [];
    const periods = uniqueSorted(cargo.map((r) => r.period));
    const ports = uniqueSorted(cargo.map((r) => r.port_name));

    fillSelect("dashPeriod", periods, state.filters.period);
    fillSelect("dashPort", ports, state.filters.port);
    fillSelect("dashCluster", uniqueSorted(cargo.map((r) => r.cluster)), state.filters.cluster);
    fillSelect("dashDirection", uniqueSorted(cargo.map((r) => r.direction)), state.filters.direction);
    fillSelect("dashCargoGroup", uniqueSorted(cargo.map((r) => r.group_level_1)), state.filters.cargoGroup);

    const berthPeriods = uniqueSorted([...(state.data?.cargoByBerth || []).map((r) => r.period), ...(state.data?.shipCalls || []).map((r) => r.period)]);
    const berthPorts = uniqueSorted([...(state.data?.cargoByBerth || []).map((r) => r.port_name), ...(state.data?.shipCalls || []).map((r) => r.port_name)]);
    fillSelect("berthPeriod", berthPeriods, undefined, "Усі періоди");
    fillSelect("berthPort", berthPorts, undefined, "Усі порти");
    fillSelect("matVesselsPortFilter", uniqueSorted((state.data?.shipCalls || []).map((r) => r.port_name)), undefined, "Усі порти");

    fillSelect("matPeriod", periods, state.filters.period, "Усі періоди");
    fillSelect("matUnit", uniqueSorted(cargo.map((r) => r.unit)), "тис. тонн", "Усі одиниці");

    const cor = state.data?.corridorsCargo || [];
    fillSelect("corCluster", uniqueSorted(cor.map((r) => r.cluster)), undefined, "Усі кластери");
    fillSelect("corPort", uniqueSorted(cor.map((r) => r.port_name)), undefined, "Усі порти");

    fillSelect("repPeriod", periods, state.filters.period, "Усі періоди");
    fillSelect("repPort", ports, undefined, "Усі порти");
  }

  function readDashFilters() {
    state.filters.period = $("dashPeriod")?.value || "";
    state.filters.port = $("dashPort")?.value || "";
    state.filters.cluster = $("dashCluster")?.value || "";
    state.filters.direction = $("dashDirection")?.value || "";
    state.filters.cargoGroup = $("dashCargoGroup")?.value || "";
  }

  function destroyCharts() {
    Object.values(state.charts).forEach((c) => { try { c.destroy(); } catch (_) {} });
    state.charts = {};
  }

  function buildCargoDirectionsMatrix(periodFilter = "", unitFilter = "") {
    const rows = (state.data?.cargoView || []).filter((r) => {
      if (periodFilter && !matchesPeriodMode(r.period, periodFilter)) return false;
      if (unitFilter && r.unit !== unitFilter) return false;
      return true;
    });
    const getVal = (r) => (unitFilter && unitFilter !== "тис. тонн" ? Number(r.raw_volume ?? r.teu ?? 0) : Number(r.volume) || 0);
    const byPort = {};
    rows.forEach((r) => {
      const p = r.port_name || "—";
      if (!byPort[p]) byPort[p] = { port_name: p, total: 0, exportVol: 0, importVol: 0, domesticVol: 0, transitVol: 0 };
      const v = getVal(r);
      byPort[p].total += v;
      const d = String(r.direction || "").toLowerCase();
      if (d.includes("експорт")) byPort[p].exportVol += v;
      else if (d.includes("імпорт")) byPort[p].importVol += v;
      else if (d.includes("внутр")) byPort[p].domesticVol += v;
      else if (d.includes("транзит")) byPort[p].transitVol += v;
    });
    return Object.values(byPort).sort((a, b) => b.total - a.total);
  }

  function buildVesselsOpsSummary(periodFilter = "") {
    const cargoRows = (state.data?.cargoView || []).filter((r) => !periodFilter || r.period === periodFilter);
    const berthRows = (state.data?.cargoByBerth || []).filter((r) => !periodFilter || r.period === periodFilter);
    const pvRows = (state.data?.portVessels || []).filter((r) => !periodFilter || r.period === periodFilter);
    const scRows = (state.data?.shipCalls || []).filter((r) => !periodFilter || r.period === periodFilter);

    const ports = uniqueSorted([
      ...cargoRows.map((r) => r.port_name),
      ...berthRows.map((r) => r.port_name),
      ...pvRows.map((r) => r.port_name),
      ...scRows.map((r) => r.port_name)
    ]);

    return ports.map((portName) => {
      const pv = pvRows.filter((x) => x.port_name === portName).reduce((s, x) => s + (Number(x.vessels_count) || 0), 0);
      const sc = scRows.filter((x) => x.port_name === portName).length;
      const vesselsCount = pv > 0 ? pv : sc;

      const cargos = uniqueSorted([
        ...cargoRows.filter((x) => x.port_name === portName && Number(x.volume) > 0).map((x) => x.cargo_name),
        ...berthRows.filter((x) => x.port_name === portName).map((x) => x.cargo_name)
      ]);
      const berths = uniqueSorted(berthRows.filter((x) => x.port_name === portName).map((x) => x.berth_name));
      const operators = uniqueSorted([
        ...cargoRows.filter((x) => x.port_name === portName && Number(x.volume) > 0).map((x) => x.operator_name),
        ...berthRows.filter((x) => x.port_name === portName).map((x) => x.operator_name)
      ]);

      const fmtList = (arr, max = 5) =>
        arr.length
          ? `${arr.length} (${arr.slice(0, max).join(", ")}${arr.length > max ? ` + ще ${arr.length - max}` : ""})`
          : "—";

      return {
        port_name: portName,
        vesselsCount,
        cargosCount: cargos.length,
        cargosText: fmtList(cargos, 4),
        berthsCount: berths.length,
        berthsText: fmtList(berths, 5),
        operatorsCount: operators.length,
        operatorsText: fmtList(operators, 4)
      };
    });
  }

  function computeFullContext(rows) {
    const volume = rows.reduce((s, r) => s + (Number(r.volume) || 0), 0);
    const prevVolume = rows.reduce((s, r) => s + (Number(r.prev_year) || 0), 0);
    const teu = rows.reduce((s, r) => s + (Number(r.teu) || 0), 0);

    const pvRows = (state.data?.portVessels || []).filter((v) => {
      if (!matchesPeriodMode(v.period, state.filters.period)) return false;
      if (state.filters.port && v.port_name !== state.filters.port) return false;
      if (state.filters.cluster && v.cluster !== state.filters.cluster) return false;
      return true;
    });
    const vessels = pvRows.length
      ? pvRows.reduce((s, v) => s + (Number(v.vessels_count) || 0), 0)
      : rows.reduce((s, r) => s + (Number(r.vessels) || 0), 0);

    const exportVol = rows.filter((r) => /експорт/i.test(String(r.direction || ""))).reduce((s, r) => s + (Number(r.volume) || 0), 0);
    const exportShare = volume > 0 ? (exportVol / volume) * 100 : 0;
    const yoyPct = prevVolume > 0 ? ((volume - prevVolume) / prevVolume) * 100 : null;

    const byPort = {};
    rows.forEach((r) => {
      const k = r.port_name || "—";
      if (!byPort[k]) byPort[k] = { port_name: k, cluster: r.cluster || "", volume: 0, prev_year: 0 };
      byPort[k].volume += Number(r.volume) || 0;
      byPort[k].prev_year += Number(r.prev_year) || 0;
    });
    const ports = Object.values(byPort).map((p) => ({
      ...p,
      yoy_pct: p.prev_year > 0 ? ((p.volume - p.prev_year) / p.prev_year) * 100 : null,
      share: volume > 0 ? (p.volume / volume) * 100 : 0
    })).sort((a, b) => b.volume - a.volume);

    const byOp = {};
    rows.forEach((r) => {
      const k = r.operator_name || "—";
      if (!byOp[k]) byOp[k] = { operator_name: k, port_name: r.port_name || "—", volume: 0, prev_year: 0 };
      byOp[k].volume += Number(r.volume) || 0;
      byOp[k].prev_year += Number(r.prev_year) || 0;
    });
    const operators = Object.values(byOp).map((o) => ({
      ...o,
      yoy_pct: o.prev_year > 0 ? ((o.volume - o.prev_year) / o.prev_year) * 100 : null,
      share: volume > 0 ? (o.volume / volume) * 100 : 0
    })).sort((a, b) => b.volume - a.volume);

    const byCargo = {};
    rows.forEach((r) => {
      const k = r.cargo_name || r.group_level_1 || "Інше";
      byCargo[k] = (byCargo[k] || 0) + (Number(r.volume) || 0);
    });
    const cargosTop = Object.entries(byCargo).map(([cargo_name, vol]) => ({
      cargo_name, volume: vol, share: volume > 0 ? (vol / volume) * 100 : 0
    })).sort((a, b) => b.volume - a.volume);

    const domesticRows = applyFilters(true).filter((r) => /внутр/i.test(String(r.direction || "")));
    const domTotal = domesticRows.reduce((s, r) => s + (Number(r.volume) || 0), 0);
    const domMap = {};
    domesticRows.forEach((r) => {
      const k = r.port_name || "—";
      domMap[k] = (domMap[k] || 0) + (Number(r.volume) || 0);
    });
    const domesticByPort = Object.entries(domMap).map(([port_name, vol]) => ({
      port_name, volume: vol, share: domTotal > 0 ? (vol / domTotal) * 100 : 0
    })).sort((a, b) => b.volume - a.volume);

    const cr3 = operators.slice(0, 3).reduce((s, o) => s + o.share, 0);
    const cr5 = operators.slice(0, 5).reduce((s, o) => s + o.share, 0);
    const hhi = operators.reduce((s, o) => s + o.share * o.share, 0);

    return {
      sliceLabel: getSliceLabel(),
      kpi: { volume, prevVolume, yoyPct, vessels, exportVol, exportShare, teu },
      ports,
      operators,
      cargosTop,
      domesticByPort,
      domesticTotal: domTotal,
      cargoDirections: buildCargoDirectionsMatrix(state.periodMode === "all" ? "" : state.filters.period, ""),
      vesselsSummary: buildVesselsOpsSummary(state.periodMode === "all" ? "" : state.filters.period),
      berths: state.data?.cargoByBerth || [],
      shipCalls: state.data?.shipCalls || [],
      notes: state.data?.notes || [],
      concentration: { cr3, cr5, hhi },
      corridors: state.data?.corridorsCargo || []
    };
  }

  function renderKPIs(rows) {
    const ctx = computeFullContext(rows);
    const { volume, yoyPct, vessels, exportVol, exportShare, teu } = ctx.kpi;
    const topOp = ctx.operators[0];

    setText("kpiVolume", fmtNum(volume));
    setText("kpiYoyMom", yoyPct == null ? "YoY: —" : `YoY: ${yoyPct >= 0 ? "+" : ""}${fmtNum(yoyPct, 1)}%`);
    setText("kpiVessels", fmtNum(vessels, 0));
    setText("kpiAvgBatch", vessels > 0 ? `${fmtNum(volume / vessels)} тис. т` : "—");
    setText("kpiExportShare", `${fmtNum(exportShare, 1)}%`);
    setText("kpiExportVol", `${fmtNum(exportVol)} тис. т`);
    setText("kpiTeu", fmtNum(teu, 0));
    setText("kpiActiveOps", String(ctx.operators.length));
    setText("kpiTopOpShare", topOp ? `Лідер: ${topOp.operator_name} (${fmtNum(topOp.share, 1)}%)` : "Лідер: —");
    setText("kpiPeriodBadge", state.periodMode === "all" ? "Усі" : state.filters.period || "Усі");
    setText("printSliceLabel", ctx.sliceLabel);
    setText("printDateLabel", new Date().toLocaleString("uk-UA"));
  }

  function makeChart(canvasId, config) {
    const canvas = $(canvasId);
    if (!canvas || typeof Chart === "undefined") return null;
    if (state.charts[canvasId]) {
      try { state.charts[canvasId].destroy(); } catch (_) {}
    }
    state.charts[canvasId] = new Chart(canvas.getContext("2d"), config);
    return state.charts[canvasId];
  }

  function pillDataLabels(horizontal = false) {
    return {
      display: (ctx) => Number(ctx.dataset.data[ctx.dataIndex] || 0) > 0,
      anchor: "end",
      align: horizontal ? "right" : "top",
      offset: 4,
      color: "#0f2744",
      font: { weight: "700", size: 10.5 },
      formatter: (v) => fmtCompact(v)
    };
  }

  function renderCharts(rows) {
    // 1. Порти (різнокольорові пігулки зі значеннями)
    const byPort = {};
    rows.forEach((r) => {
      const k = r.port_name || "—";
      byPort[k] = (byPort[k] || 0) + (Number(r.volume) || 0);
    });
    const portLabels = Object.keys(byPort).sort((a, b) => byPort[b] - byPort[a]);
    const isHBar = state.portChartMode === "hbar";

    makeChart("chartPortsBar", {
      type: "bar",
      data: {
        labels: portLabels.map((p) => p.replace("морський порт", "МП")),
        datasets: [{
          label: "тис. т",
          data: portLabels.map((k) => byPort[k]),
          backgroundColor: portLabels.map((k, i) => state.filters.port === k ? "#0ea5e9" : PALETTE[i % PALETTE.length]),
          borderRadius: 999,
          borderSkipped: false,
          maxBarThickness: 36
        }]
      },
      options: {
        indexAxis: isHBar ? "y" : "x",
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { top: 24, right: isHBar ? 54 : 10 } },
        plugins: {
          legend: { display: false },
          datalabels: pillDataLabels(isHBar)
        },
        onClick: (_e, els) => {
          if (!els.length) return;
          const label = portLabels[els[0].index];
          const next = state.filters.port === label ? "" : label;
          state.filters.port = next;
          if ($("dashPort")) $("dashPort").value = next;
          refreshDashboard();
        }
      }
    });

    // 2. ВНУТРІШНІ ПЕРЕВЕЗЕННЯ (замість форми власності)
    const domRows = applyFilters(true).filter((r) => /внутр/i.test(String(r.direction || "")));
    const domByPort = {};
    domRows.forEach((r) => {
      const k = r.port_name || "—";
      domByPort[k] = (domByPort[k] || 0) + (Number(r.volume) || 0);
    });
    const domTotal = Object.values(domByPort).reduce((s, v) => s + v, 0);
    setText("domesticBadge", `${fmtNum(domTotal, 1)} тис. т`);
    const domLabels = Object.keys(domByPort).sort((a, b) => domByPort[b] - domByPort[a]);

    makeChart("chartDomesticBar", {
      type: "bar",
      data: {
        labels: domLabels.length ? domLabels.map((p) => p.replace("морський порт", "МП")) : ["Дані відсутні"],
        datasets: [{
          label: "Внутрішні перевезення, тис. т",
          data: domLabels.length ? domLabels.map((k) => domByPort[k]) : [0],
          backgroundColor: domLabels.map((_, i) => PALETTE[(i + 1) % PALETTE.length]),
          borderRadius: 999,
          borderSkipped: false,
          maxBarThickness: 28
        }]
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { right: 54, top: 8 } },
        plugins: {
          legend: { display: false },
          datalabels: pillDataLabels(true)
        },
        onClick: (_e, els) => {
          if (!els.length || !domLabels.length) return;
          state.filters.direction = "Внутрішнє сполучення";
          state.filters.port = domLabels[els[0].index];
          if ($("dashDirection")) $("dashDirection").value = "Внутрішнє сполучення";
          if ($("dashPort")) $("dashPort").value = state.filters.port;
          refreshDashboard();
        }
      }
    });

    // 3. Топ-8 номенклатур вантажів (різнокольорові пігулки зі значеннями)
    const byCargo = {};
    rows.forEach((r) => {
      const k = r.cargo_name || r.group_level_1 || "Інше";
      byCargo[k] = (byCargo[k] || 0) + (Number(r.volume) || 0);
    });
    const cargoLabels = Object.keys(byCargo).sort((a, b) => byCargo[b] - byCargo[a]).slice(0, 8);
    makeChart("chartCargoMix", {
      type: "bar",
      data: {
        labels: cargoLabels,
        datasets: [{
          label: "тис. т",
          data: cargoLabels.map((k) => byCargo[k]),
          backgroundColor: cargoLabels.map((k, i) => state.crossFilters.cargo === k ? "#0f2744" : PALETTE[i % PALETTE.length]),
          borderRadius: 999,
          borderSkipped: false,
          maxBarThickness: 22
        }]
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { right: 54, top: 6 } },
        plugins: {
          legend: { display: false },
          datalabels: pillDataLabels(true)
        },
        onClick: (_e, els) => {
          if (!els.length) return;
          const label = cargoLabels[els[0].index];
          state.crossFilters.cargo = state.crossFilters.cargo === label ? "" : label;
          refreshDashboard();
        }
      }
    });

    // 4. Динаміка по періодах (Area / YoY)
    const trendBase = (state.data?.cargoView || []).filter((r) => {
      if (state.filters.port && r.port_name !== state.filters.port) return false;
      if (state.filters.cluster && r.cluster !== state.filters.cluster) return false;
      if (state.filters.direction && r.direction !== state.filters.direction) return false;
      if (state.filters.cargoGroup && r.group_level_1 !== state.filters.cargoGroup) return false;
      if (state.crossFilters.operator && r.operator_name !== state.crossFilters.operator) return false;
      if (state.crossFilters.cargo && r.cargo_name !== state.crossFilters.cargo) return false;
      return true;
    });
    const byPeriod = {};
    const byPeriodPrev = {};
    trendBase.forEach((r) => {
      const k = r.period || "—";
      byPeriod[k] = (byPeriod[k] || 0) + (Number(r.volume) || 0);
      byPeriodPrev[k] = (byPeriodPrev[k] || 0) + (Number(r.prev_year) || 0);
    });
    const periods = Object.keys(byPeriod).filter((p) => p !== "—").sort();
    const datasets = [{
      label: "Поточний рік, тис. т",
      data: periods.map((k) => byPeriod[k]),
      borderColor: "#0f2744",
      backgroundColor: "rgba(15,39,68,0.14)",
      fill: true,
      tension: 0.35
    }];
    if (state.trendMode === "total_yoy") {
      datasets.push({
        label: "Минулий рік, тис. т",
        data: periods.map((k) => byPeriodPrev[k] || 0),
        borderColor: "#0ea5e9",
        backgroundColor: "rgba(14,165,233,0.08)",
        borderDash: [5, 4],
        fill: true,
        tension: 0.35
      });
    }
    makeChart("chartMonthlyTrend", {
      type: "line",
      data: { labels: periods, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: state.trendMode === "total_yoy", position: "top" } }
      }
    });

    // 5. Структура за напрямками (пігулки зі значеннями)
    const dirBase = applyFilters(true);
    const dirNames = ["Експорт", "Імпорт", "Транзит", "Внутрішнє сполучення"];
    const dirVals = dirNames.map((d) => dirBase.filter((r) => r.direction === d).reduce((s, r) => s + (Number(r.volume) || 0), 0));
    makeChart("chartDirectionsPill", {
      type: "bar",
      data: {
        labels: ["Експорт", "Імпорт", "Транзит", "Внутрішнє"],
        datasets: [{
          label: "тис. т",
          data: dirVals,
          backgroundColor: ["#059669", "#0284c7", "#4f46e5", "#d97706"],
          borderRadius: 999,
          borderSkipped: false,
          maxBarThickness: 38
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { top: 24 } },
        plugins: {
          legend: { display: false },
          datalabels: pillDataLabels(false)
        },
        onClick: (_e, els) => {
          if (!els.length) return;
          const d = dirNames[els[0].index];
          const next = state.filters.direction === d ? "" : d;
          state.filters.direction = next;
          if ($("dashDirection")) $("dashDirection").value = next;
          refreshDashboard();
        }
      }
    });

    // 6. Кластери: Велика Одеса vs Дунайський кластер (Поточний vs Минулий рік)
    const clMap = {};
    rows.forEach((r) => {
      const k = r.cluster || "Інші";
      if (!clMap[k]) clMap[k] = { curr: 0, prev: 0 };
      clMap[k].curr += Number(r.volume) || 0;
      clMap[k].prev += Number(r.prev_year) || 0;
    });
    const clLabels = Object.keys(clMap);
    makeChart("chartClustersYoy", {
      type: "bar",
      data: {
        labels: clLabels,
        datasets: [
          {
            label: "Поточний рік",
            data: clLabels.map((k) => clMap[k].curr),
            backgroundColor: "#0f2744",
            borderRadius: 999,
            borderSkipped: false,
            maxBarThickness: 32
          },
          {
            label: "Минулий рік",
            data: clLabels.map((k) => clMap[k].prev),
            backgroundColor: "#0ea5e9",
            borderRadius: 999,
            borderSkipped: false,
            maxBarThickness: 32
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { top: 24 } },
        plugins: {
          legend: { display: true, position: "top" },
          datalabels: pillDataLabels(false)
        }
      }
    });
  }

  function openOperatorDrilldown(opName) {
    const modalEl = $("drillModal");
    if (!modalEl || !window.bootstrap) {
      state.crossFilters.operator = state.crossFilters.operator === opName ? "" : opName;
      refreshDashboard();
      return;
    }
    const rows = applyFilters().filter((r) => r.operator_name === opName);
    const byCargo = {};
    rows.forEach((r) => {
      const k = `${r.direction || "—"}||${r.cargo_name || "—"}`;
      if (!byCargo[k]) byCargo[k] = { dir: r.direction || "—", cargo: r.cargo_name || "—", vol: 0, prev: 0 };
      byCargo[k].vol += Number(r.volume) || 0;
      byCargo[k].prev += Number(r.prev_year) || 0;
    });
    const list = Object.values(byCargo).sort((a, b) => b.vol - a.vol);
    const total = list.reduce((s, r) => s + r.vol, 0);

    setText("drillModalTitle", `Деталізація: ${opName}`);
    $("drillModalBody").innerHTML = `
      <p class="small text-muted mb-2">Зріз: <b>${escapeHtml(getSliceLabel())}</b> · Сумарно: <b>${fmtNum(total)} тис. т</b></p>
      <div class="table-wrap">
        <table class="table table-sm table-hover">
          <thead><tr><th>Напрямок</th><th>Номенклатура вантажу</th><th class="text-end">Обсяг, тис. т</th><th class="text-end">Минулий рік</th><th class="text-end">Частка</th></tr></thead>
          <tbody>
            ${list.map((c) => `<tr>
              <td>${escapeHtml(c.dir)}</td>
              <td>${escapeHtml(c.cargo)}</td>
              <td class="text-end tabular-nums">${fmtNum(c.vol)}</td>
              <td class="text-end tabular-nums">${fmtNum(c.prev)}</td>
              <td class="text-end tabular-nums">${fmtNum(total > 0 ? (c.vol / total) * 100 : 0, 1)}%</td>
            </tr>`).join("")}
          </tbody>
        </table>
      </div>`;

    const filterBtn = $("drillModalFilterBtn");
    if (filterBtn) {
      filterBtn.onclick = () => {
        state.crossFilters.operator = state.crossFilters.operator === opName ? "" : opName;
        window.bootstrap.Modal.getInstance(modalEl)?.hide();
        refreshDashboard();
      };
    }
    new window.bootstrap.Modal(modalEl).show();
  }

  function renderOperatorsTable(rows) {
    const tbody = $("dashOperatorsBody");
    const tfoot = $("dashOperatorsFoot");
    if (!tbody) return;

    const ctx = computeFullContext(rows);
    const list = [...ctx.operators];
    const totalVol = ctx.kpi.volume;
    const totalPrev = ctx.kpi.prevVolume;
    const maxShare = list.length ? Math.max(...list.map((x) => x.share)) : 1;

    const { key, dir } = state.opSort;
    list.sort((a, b) => {
      const va = a[key]; const vb = b[key];
      if (typeof va === "number" || typeof vb === "number") {
        const na = va == null ? -Infinity : va;
        const nb = vb == null ? -Infinity : vb;
        return dir === "asc" ? na - nb : nb - na;
      }
      const cmp = String(va || "").localeCompare(String(vb || ""), "uk");
      return dir === "asc" ? cmp : -cmp;
    });

    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Немає даних за обраним фільтром</td></tr>`;
    } else {
      tbody.innerHTML = list.map((r) => {
        const selected = state.crossFilters.operator === r.operator_name ? " is-selected" : "";
        const yoyCls = r.yoy_pct == null ? "" : r.yoy_pct >= 0 ? "delta-pos" : "delta-neg";
        const yoyTxt = r.yoy_pct == null ? "—" : `${r.yoy_pct >= 0 ? "+" : ""}${fmtNum(r.yoy_pct, 1)}%`;
        const barW = maxShare > 0 ? Math.max(4, Math.round((r.share / maxShare) * 100)) : 0;
        return `<tr class="clickable-row${selected}" data-op-name="${escapeHtml(r.operator_name)}">
          <td class="fw-semibold">${escapeHtml(r.operator_name)}</td>
          <td>${escapeHtml(r.port_name)}</td>
          <td class="text-end tabular-nums">${fmtNum(r.volume)}</td>
          <td class="text-end tabular-nums">${fmtNum(r.prev_year)}</td>
          <td class="text-end tabular-nums ${yoyCls}">${yoyTxt}</td>
          <td class="text-end tabular-nums">
            <span class="mini-bar-track"><span class="mini-bar-fill" style="width:${barW}%"></span></span>${fmtNum(r.share, 1)}%
          </td>
        </tr>`;
      }).join("");

      tbody.querySelectorAll("tr[data-op-name]").forEach((tr) => {
        tr.addEventListener("click", () => openOperatorDrilldown(tr.getAttribute("data-op-name")));
      });
    }

    if (tfoot) {
      const totYoy = totalPrev > 0 ? ((totalVol - totalPrev) / totalPrev) * 100 : null;
      tfoot.innerHTML = `<tr class="total-row">
        <td colspan="2">Разом (${list.length})</td>
        <td class="text-end tabular-nums">${fmtNum(totalVol)}</td>
        <td class="text-end tabular-nums">${fmtNum(totalPrev)}</td>
        <td class="text-end tabular-nums">${totYoy == null ? "—" : `${totYoy >= 0 ? "+" : ""}${fmtNum(totYoy, 1)}%`}</td>
        <td class="text-end tabular-nums">100.0%</td>
      </tr>`;
    }
  }

  function refreshDashboard() {
    renderCrossFilters();
    renderDirectionPills();
    const rows = applyFilters();
    renderKPIs(rows);
    renderPortHorizonGrid(rows);
    renderCharts(rows);
    renderOperatorsTable(rows);
    updateStatusBadge();
  }

  // ==================== ЗВЕДЕНА МАТРИЦЯ (3 БЛОКИ + OLAP) ====================
  function renderMatrix() {
    const period = $("matPeriod")?.value || "";
    const unit = $("matUnit")?.value || "";
    const rowDim = $("matRowDim")?.value || "port_name";
    const colDim = $("matColDim")?.value || "direction";
    const heatmap = Boolean($("matHeatmapChk")?.checked);

    // Блок 1: Вантажі (Всього, Експорт, Імпорт, Внутрішнє сполучення, Транзит)
    const dirRows = buildCargoDirectionsMatrix(period, unit);
    const b1Body = $("matCargoDirectionsBody");
    const b1Foot = $("matCargoDirectionsFoot");
    if (b1Body) {
      b1Body.innerHTML = dirRows.length
        ? dirRows.map((d) => `<tr>
            <td class="fw-semibold">${escapeHtml(d.port_name)}</td>
            <td class="text-end tabular-nums fw-bold">${fmtNum(d.total)}</td>
            <td class="text-end tabular-nums">${fmtNum(d.exportVol)}</td>
            <td class="text-end tabular-nums">${fmtNum(d.importVol)}</td>
            <td class="text-end tabular-nums">${fmtNum(d.domesticVol)}</td>
            <td class="text-end tabular-nums">${fmtNum(d.transitVol)}</td>
          </tr>`).join("")
        : `<tr><td colspan="6" class="empty-cell">Немає даних про вантажі за обраним періодом</td></tr>`;
    }
    if (b1Foot) {
      const sum = (k) => dirRows.reduce((s, r) => s + r[k], 0);
      b1Foot.innerHTML = `<tr class="total-row">
        <td>Разом по портах</td>
        <td class="text-end tabular-nums">${fmtNum(sum("total"))}</td>
        <td class="text-end tabular-nums">${fmtNum(sum("exportVol"))}</td>
        <td class="text-end tabular-nums">${fmtNum(sum("importVol"))}</td>
        <td class="text-end tabular-nums">${fmtNum(sum("domesticVol"))}</td>
        <td class="text-end tabular-nums">${fmtNum(sum("transitVol"))}</td>
      </tr>`;
    }

    // Блок 2: Кількість оброблених суден, номенклатура, причали, портові оператори
    const opsSummary = buildVesselsOpsSummary(period);
    const b2Body = $("matOpsSummaryBody");
    const b2Foot = $("matOpsSummaryFoot");
    if (b2Body) {
      b2Body.innerHTML = opsSummary.length
        ? opsSummary.map((r) => `<tr>
            <td class="fw-semibold">${escapeHtml(r.port_name)}</td>
            <td class="text-end tabular-nums fw-bold">${fmtNum(r.vesselsCount, 0)}</td>
            <td class="small">${escapeHtml(r.cargosText)}</td>
            <td class="small">${escapeHtml(r.berthsText)}</td>
            <td class="small">${escapeHtml(r.operatorsText)}</td>
          </tr>`).join("")
        : `<tr><td colspan="5" class="empty-cell">Дані відсутні</td></tr>`;
    }
    if (b2Foot) {
      const totVes = opsSummary.reduce((s, r) => s + r.vesselsCount, 0);
      b2Foot.innerHTML = `<tr class="total-row"><td>Разом (${opsSummary.length} портів)</td><td class="text-end tabular-nums">${fmtNum(totVes, 0)}</td><td colspan="3">Зведені ресурси портів</td></tr>`;
    }

    // Блок 3: Судна (ІМО №, назва, прапор, дедвейт)
    renderMatrixVessels();

    // OLAP-конструктор
    const rows = (state.data?.cargoView || []).filter((r) => {
      if (period && r.period !== period) return false;
      if (unit && r.unit !== unit) return false;
      return true;
    });
    const getVal = (r) => (unit && unit !== "тис. тонн" ? Number(r.raw_volume ?? r.teu ?? 0) : Number(r.volume) || 0);
    const rowKeys = uniqueSorted(rows.map((r) => r[rowDim] || "—"));
    const colKeys = colDim === "none" ? ["Всього"] : uniqueSorted(rows.map((r) => r[colDim] || "—"));

    const map = {};
    let maxCell = 0;
    rows.forEach((r) => {
      const rk = r[rowDim] || "—";
      const ck = colDim === "none" ? "Всього" : r[colDim] || "—";
      const k = `${rk}||${ck}`;
      map[k] = (map[k] || 0) + getVal(r);
      if (map[k] > maxCell) maxCell = map[k];
    });

    const thead = $("matrixThead");
    const tbody = $("matrixTbody");
    const tfoot = $("matrixTfoot");
    if (!thead || !tbody) return;

    thead.innerHTML = `<tr><th>Вимір</th>${colKeys.map((c) => `<th class="text-end">${escapeHtml(c)}</th>`).join("")}${colDim === "none" ? "" : '<th class="text-end">Разом</th>'}</tr>`;
    const colTotals = colKeys.map(() => 0);
    let grand = 0;

    tbody.innerHTML = rowKeys.length
      ? rowKeys.map((rk) => {
          let rowSum = 0;
          const cells = colKeys.map((ck, i) => {
            const v = map[`${rk}||${ck}`] || 0;
            rowSum += v;
            colTotals[i] += v;
            const bg = heatmap && maxCell > 0 && v > 0 ? ` style="background:rgba(14,165,233,${(0.08 + 0.32 * (v / maxCell)).toFixed(2)})"` : "";
            return `<td class="text-end tabular-nums"${bg}>${fmtNum(v)}</td>`;
          });
          grand += rowSum;
          return `<tr><td class="fw-semibold">${escapeHtml(rk)}</td>${cells.join("")}${colDim === "none" ? "" : `<td class="text-end tabular-nums fw-bold">${fmtNum(rowSum)}</td>`}</tr>`;
        }).join("")
      : `<tr><td colspan="${colKeys.length + 2}" class="empty-cell">Немає даних для побудови матриці</td></tr>`;

    if (tfoot) {
      tfoot.innerHTML = `<tr class="total-row"><td>Разом</td>${colTotals.map((v) => `<td class="text-end tabular-nums">${fmtNum(v)}</td>`).join("")}${colDim === "none" ? "" : `<td class="text-end tabular-nums">${fmtNum(grand)}</td>`}</tr>`;
    }
  }

  function renderMatrixVessels() {
    const tbody = $("matVesselsBody");
    if (!tbody) return;
    const period = $("matPeriod")?.value || "";
    const port = $("matVesselsPortFilter")?.value || "";
    const q = ($("matVesselsSearch")?.value || "").trim().toLowerCase();

    const list = (state.data?.shipCalls || []).filter((s) => {
      if (period && s.period !== period) return false;
      if (port && s.port_name !== port) return false;
      if (q && !`${s.imo} ${s.ship_name} ${s.flag} ${s.port_name} ${s.cargo_name}`.toLowerCase().includes(q)) return false;
      return true;
    });

    tbody.innerHTML = list.length
      ? list.slice(0, 500).map((s) => `<tr>
          <td class="tabular-nums">${escapeHtml(s.imo || "БН")}</td>
          <td class="fw-semibold">${escapeHtml(s.ship_name || s.vessel_name || "—")}</td>
          <td>${escapeHtml(s.flag || "—")}</td>
          <td class="text-end tabular-nums">${s.dwt != null ? fmtNum(s.dwt, 0) : "—"}</td>
          <td>${escapeHtml(s.port_name)}</td>
          <td>${escapeHtml(s.cargo_name || "—")}</td>
          <td>${escapeHtml(s.arrival_ts ? String(s.arrival_ts).slice(0, 10) : s.period)}</td>
        </tr>`).join("")
      : `<tr><td colspan="7" class="empty-cell">Немає даних Форми 12 (імпортуйте файли 01.2026.xlsx… у розділі «Імпорт»)</td></tr>`;
  }

  function renderBerths() {
    const period = $("berthPeriod")?.value || "";
    const port = $("berthPort")?.value || "";
    const cargoQ = ($("berthCargo")?.value || "").trim().toLowerCase();

    const berths = (state.data?.cargoByBerth || []).filter((r) => {
      if (period && r.period !== period) return false;
      if (port && r.port_name !== port) return false;
      if (cargoQ && !String(r.cargo_name || "").toLowerCase().includes(cargoQ)) return false;
      return true;
    });
    const calls = (state.data?.shipCalls || []).filter((r) => {
      if (period && r.period !== period) return false;
      if (port && r.port_name !== port) return false;
      if (cargoQ && !String(r.cargo_name || "").toLowerCase().includes(cargoQ)) return false;
      return true;
    });

    const vol = berths.reduce((s, r) => s + (Number(r.volume) || 0), 0);
    const activeBerths = new Set(berths.map((r) => `${r.port_name}|${r.berth_name}`)).size;
    setText("berthKpiTonnage", fmtNum(vol));
    setText("berthKpiCount", String(activeBerths));
    setText("berthKpiCalls", fmtNum(calls.length, 0));
    setText("berthKpiAvgPerBerth", activeBerths ? `${fmtNum(vol / activeBerths)} тис. т` : "0.00 тис. т");

    const tbody = $("berthTableBody");
    if (tbody) {
      tbody.innerHTML = berths.length
        ? berths.slice(0, 500).map((r) => `<tr><td>${escapeHtml(r.port_name)}</td><td>${escapeHtml(r.berth_name || "—")}</td><td>${escapeHtml(r.operator_name || "—")}</td><td>${escapeHtml(r.cargo_name || "—")}</td><td class="text-end tabular-nums">${fmtNum(r.volume)}</td></tr>`).join("")
        : `<tr><td colspan="5" class="empty-cell">Немає даних Форми 13.</td></tr>`;
    }

    const callsBody = $("shipCallsTableBody");
    if (callsBody) {
      callsBody.innerHTML = calls.length
        ? calls.slice(0, 500).map((c) => `<tr>
            <td>${escapeHtml(c.arrival_ts ? String(c.arrival_ts).slice(0, 10) : c.period)}</td>
            <td>${escapeHtml(c.port_name)}</td>
            <td>${escapeHtml(c.imo || "БН")}</td>
            <td class="fw-semibold">${escapeHtml(c.ship_name || c.vessel_name || "—")}</td>
            <td>${escapeHtml(c.flag || "—")}</td>
            <td class="text-end tabular-nums">${c.dwt != null ? fmtNum(c.dwt, 0) : "—"}</td>
            <td>${escapeHtml(c.cargo_name || "—")}</td>
            <td class="text-end tabular-nums">${fmtNum(c.tonnage, 0)}</td>
          </tr>`).join("")
        : `<tr><td colspan="8" class="empty-cell">Немає даних Форми 12.</td></tr>`;
    }
  }

  function renderCorridors() {
    const cluster = $("corCluster")?.value || "";
    const port = $("corPort")?.value || "";
    const cargo = (state.data?.corridorsCargo || []).filter((r) => {
      if (cluster && r.cluster !== cluster) return false;
      if (port && r.port_name !== port) return false;
      return true;
    });
    const attacks = state.data?.corridorsAttacks || [];
    const total = cargo.reduce((s, r) => s + (Number(r.total_volume) || 0), 0);
    const grain = cargo.reduce((s, r) => s + (Number(r.grain_volume) || 0), 0);
    const vessels = cargo.reduce((s, r) => s + (Number(r.vessels) || 0), 0);

    setText("corKpiTotal", fmtNum(total, 1));
    setText("corKpiGrain", fmtNum(grain, 1));
    setText("corKpiGrainShare", total > 0 ? `Частка зерна: ${fmtNum((grain / total) * 100, 1)}%` : "Частка зерна: 0.0%");
    setText("corKpiVessels", fmtNum(vessels, 0));

    const latest = [...attacks].sort((a, b) => String(b.event_date).localeCompare(String(a.event_date)))[0];
    setText("corKpiAttacks", latest ? `${latest.objects_total ?? 0} / ${latest.vessels_total ?? 0}` : "0 / 0");
    setText("corKpiCasualties", `Постраждалих: ${latest?.casualties_total ?? 0}`);

    const tbody = $("attacksTableBody");
    if (tbody) {
      tbody.innerHTML = attacks.length
        ? [...attacks].sort((a, b) => String(b.event_date).localeCompare(String(a.event_date))).map((a) => `<tr>
            <td>${escapeHtml(a.event_date)}</td>
            <td class="text-end tabular-nums">${a.objects_total ?? "—"}</td>
            <td class="text-end tabular-nums">${a.objects_delta ?? "—"}</td>
            <td class="text-end tabular-nums">${a.vessels_total ?? "—"}</td>
            <td class="text-end tabular-nums">${a.vessels_delta ?? "—"}</td>
            <td class="text-end tabular-nums">${a.casualties_total ?? "—"}</td>
            <td class="text-end tabular-nums">${a.casualties_delta ?? "—"}</td>
          </tr>`).join("")
        : `<tr><td colspan="7" class="empty-cell">Дані журналу інцидентів відсутні.</td></tr>`;
    }
  }

  function renderReports() {
    const period = $("repPeriod")?.value || "";
    const port = $("repPort")?.value || "";
    const rows = (state.data?.cargoView || []).filter((r) => {
      if (period && r.period !== period) return false;
      if (port && r.port_name !== port) return false;
      return true;
    });
    const ctx = computeFullContext(rows);
    const { cr3, cr5, hhi } = ctx.concentration;
    setText("repCr3", `${fmtNum(cr3, 1)}%`);
    setText("repCr5", `${fmtNum(cr5, 1)}%`);
    setText("repHhi", fmtNum(hhi, 0));
    setText("repOpsCount", String(ctx.operators.length));
    let desc = "Низька концентрація (висока конкуренція)";
    if (hhi >= 2500) desc = "Висока концентрація ринку";
    else if (hhi >= 1500) desc = "Помірна концентрація ринку";
    setText("repHhiDesc", desc);

    const thead = $("reportThead");
    const tbody = $("reportTbody");
    const tfoot = $("reportTfoot");
    if (thead && tbody) {
      thead.innerHTML = `<tr><th>#</th><th>Оператор</th><th>Порт</th><th class="text-end">Обсяг, тис. т</th><th class="text-end">Частка, %</th><th class="text-end">Накоп., %</th></tr>`;
      let cum = 0;
      tbody.innerHTML = ctx.operators.length
        ? ctx.operators.map((r, i) => {
            cum += r.share;
            return `<tr><td>${i + 1}</td><td class="fw-semibold">${escapeHtml(r.operator_name)}</td><td>${escapeHtml(r.port_name)}</td><td class="text-end tabular-nums">${fmtNum(r.volume)}</td><td class="text-end tabular-nums">${fmtNum(r.share, 2)}%</td><td class="text-end tabular-nums">${fmtNum(cum, 1)}%</td></tr>`;
          }).join("")
        : `<tr><td colspan="6" class="empty-cell">Немає даних для звіту</td></tr>`;
      if (tfoot) {
        tfoot.innerHTML = `<tr class="total-row"><td colspan="3">Разом</td><td class="text-end tabular-nums">${fmtNum(ctx.kpi.volume)}</td><td class="text-end tabular-nums">100.00%</td><td class="text-end">—</td></tr>`;
      }
    }
  }

  function renderDirectories() {
    const notes = state.data?.notes || [];
    const ops = state.data?.operators || [];
    const cargo = state.data?.cargoView || [];

    const notesBody = $("notesTableBody");
    if (notesBody) {
      notesBody.innerHTML = notes.length
        ? notes.map((n) => `<tr><td>${escapeHtml(n.period)}</td><td>${escapeHtml(n.port_name)}</td><td>${escapeHtml(n.operator_name)}</td><td>${escapeHtml(n.reasons || "—")}</td><td>${escapeHtml(n.actions || "—")}</td></tr>`).join("")
        : `<tr><td colspan="5" class="empty-cell">Пояснення операторів відсутні</td></tr>`;
    }
    const opsBody = $("operatorsDictBody");
    if (opsBody) {
      opsBody.innerHTML = ops.length
        ? ops.map((o, i) => `<tr><td>${o.id ?? i + 1}</td><td>${escapeHtml(o.raw_name)}</td><td>${escapeHtml(o.canonical_name)}</td><td>${escapeHtml(o.port_name)}</td><td>${escapeHtml(o.ownership_type)}</td></tr>`).join("")
        : `<tr><td colspan="5" class="empty-cell">Довідник порожній</td></tr>`;
    }
    const periodsBody = $("periodsSummaryBody");
    if (periodsBody) {
      const byP = {};
      cargo.forEach((r) => {
        const k = r.period || "—";
        if (!byP[k]) byP[k] = { period: k, count: 0, vol: 0 };
        byP[k].count += 1;
        byP[k].vol += Number(r.volume) || 0;
      });
      const list = Object.values(byP).sort((a, b) => String(a.period).localeCompare(String(b.period)));
      periodsBody.innerHTML = list.length
        ? list.map((p) => `<tr><td>${escapeHtml(p.period)}</td><td class="text-end tabular-nums">${p.count}</td><td class="text-end tabular-nums">${fmtNum(p.vol)}</td></tr>`).join("")
        : `<tr><td colspan="3" class="empty-cell">Періоди відсутні</td></tr>`;
    }
  }

  function navigate(page) {
    state.currentPage = page || "dashboard";
    $$(".page").forEach((p) => {
      const on = p.id === `page-${state.currentPage}`;
      p.classList.toggle("active", on);
      p.style.display = on ? "" : "none";
    });
    $$(".nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-page") === state.currentPage);
    });
    if (state.currentPage === "dashboard") refreshDashboard();
    else if (state.currentPage === "berths") renderBerths();
    else if (state.currentPage === "corridors") renderCorridors();
    else if (state.currentPage === "reports") renderReports();
    else if (state.currentPage === "directories") renderDirectories();
    else if (state.currentPage === "matrix") renderMatrix();
  }

  function updateStatusBadge() {
    const badge = $("dbStatusBadge");
    if (badge && state.data) badge.textContent = state.data.source === "supabase" ? "Supabase (online)" : "Демо / локальний";
    const sync = $("lastSyncBadge");
    if (sync) sync.textContent = `Оновлено: ${new Date().toLocaleTimeString("uk-UA")}`;
  }

  function tableToRows(tableId) {
    const tbl = $(tableId);
    if (!tbl) return [];
    const headers = Array.from(tbl.querySelectorAll("thead th")).map((th) => th.textContent.trim());
    const rows = [];
    tbl.querySelectorAll("tbody tr").forEach((tr) => {
      const tds = Array.from(tr.querySelectorAll("td"));
      if (tds.length !== headers.length) return;
      const obj = {};
      tds.forEach((td, i) => { obj[headers[i] || `col_${i}`] = td.textContent.trim(); });
      rows.push(obj);
    });
    return rows;
  }

  function openWordBuilderModal() {
    const modalEl = $("wordBuilderModal");
    if (!modalEl || !window.bootstrap) {
      window.PortReportsJS?.exportExecutiveWord(computeFullContext(applyFilters()));
      return;
    }
    new window.bootstrap.Modal(modalEl).show();
  }

  async function copyMinistryBrief() {
    const ctx = computeFullContext(applyFilters());
    const yoyTxt = ctx.kpi.yoyPct == null ? "—" : `${ctx.kpi.yoyPct >= 0 ? "+" : ""}${fmtNum(ctx.kpi.yoyPct, 1)}%`;
    const topPorts = ctx.ports.slice(0, 3).map((p) => `• ${p.port_name}: ${fmtNum(p.volume, 1)} тис. т (${fmtNum(p.share, 1)}%)`).join("\n");
    const text = [
      `Зведення ДМВВТ (${ctx.sliceLabel})`,
      `• Вантажообіг: ${fmtNum(ctx.kpi.volume)} тис. т (YoY: ${yoyTxt})`,
      `• Суднозаходи: ${fmtNum(ctx.kpi.vessels, 0)} од. · Частка експорту: ${fmtNum(ctx.kpi.exportShare, 1)}%`,
      `• Внутрішнє сполучення: ${fmtNum(ctx.domesticTotal, 1)} тис. т`,
      `• Контейнери: ${fmtNum(ctx.kpi.teu, 0)} TEU`,
      `• Лідер серед операторів: ${ctx.operators[0]?.operator_name || "—"} (${fmtNum(ctx.operators[0]?.share, 1)}%)`,
      "Топ порти:",
      topPorts
    ].join("\n");

    try {
      await navigator.clipboard.writeText(text);
      showNotice("Коротке зведення для доповіді скопійовано в буфер обміну.");
      setTimeout(() => showNotice(""), 4000);
    } catch (_) {
      alert(text);
    }
  }

  function wireImport() {
    const previewBtn = $("previewOnlyBtn");
    const saveBtn = $("parseAndSaveBtn");
    const log = $("importLog");
    const fileInput = $("xlsxFileInput") || document.querySelector('input[type="file"]');
    const filesList = $("selectedFilesList");

    function logMsg(msg, kind) {
      if (!log) return;
      const line = document.createElement("div");
      line.textContent = msg;
      if (kind === "err") line.style.color = "#fca5a5";
      else if (kind === "ok") line.style.color = "#86efac";
      else if (kind === "warn") line.style.color = "#fde68a";
      log.appendChild(line);
      log.scrollTop = log.scrollHeight;
    }

    function clearLog() { if (log) log.innerHTML = ""; }

    fileInput?.addEventListener("change", () => {
      const files = Array.from(fileInput.files || []);
      if (filesList) filesList.textContent = files.length ? `Обрано файлів: ${files.length} — ${files.map((f) => f.name).join(", ")}` : "";
    });

    async function runParse(save) {
      const files = Array.from(fileInput?.files || []);
      if (!files.length) { clearLog(); logMsg("Оберіть один або кілька файлів Excel (.xlsx).", "err"); return; }
      if (typeof window.ExcelParserJS === "undefined" || typeof XLSX === "undefined") {
        clearLog(); logMsg("Парсер Excel не завантажений.", "err"); return;
      }
      clearLog();
      const includePrev = $("includePrevYearChk")?.checked !== false;
      logMsg(save ? `Обробка ${files.length} файл(ів) для запису в Supabase…` : `Перевірка ${files.length} файл(ів)…`);

      const results = [];
      let totalRecords = 0;
      let skipped = 0;

      for (const file of files) {
        try {
          logMsg(`→ ${file.name} (${Math.round(file.size / 1024)} КБ)…`);
          const result = await window.ExcelParserJS.parseExcelFile(file, includePrev);
          if (result.skipped) {
            skipped += 1;
            (result.warnings || []).forEach((w) => logMsg(`  ↷ ${w}`, "warn"));
            results.push({ fileName: file.name, skipped: true, result });
            continue;
          }
          const nRec = (result.records?.length || 0) + (result.form13Records?.length || 0) +
            (result.corridors?.cargo?.length || 0) + (result.corridors?.vessels?.length || 0) +
            (result.corridors?.attacks?.length || 0) + (result.vessels?.length || 0);
          totalRecords += nRec;
          logMsg(`  тип: ${result.fileType || "?"} · записів: ${nRec}`, "ok");
          (result.warnings || []).slice(0, 6).forEach((w) => logMsg(`  ! ${w}`, "warn"));
          results.push({ fileName: file.name, result });
        } catch (err) {
          console.error(err);
          logMsg(`  помилка: ${err?.message || err}`, "err");
        }
      }

      logMsg(`Підсумок перевірки: файлів=${files.length}, пропущено=${skipped}, записів≈${totalRecords}`);
      if (!save) return;

      const sb = window.supabaseClient || window.sbClient;
      if (!sb?.hasValidCredentials?.()) { logMsg("Supabase не налаштовано.", "err"); return; }
      logMsg("Запис у Supabase…");
      try {
        await sb.saveParsedBatch(results, (msg, kind) => logMsg(msg, kind));
        state.data = await window.DataPortDB.loadAllData();
        populateFilterControls();
        navigate(state.currentPage || "dashboard");
        logMsg("Готово! Усі дані оновлено з Supabase.", "ok");
      } catch (e) {
        logMsg(`Помилка запису в Supabase: ${e?.message || e}`, "err");
      }
    }

    previewBtn?.addEventListener("click", () => runParse(false));
    saveBtn?.addEventListener("click", () => runParse(true));
    $("reloadFromDbBtn")?.addEventListener("click", async () => {
      clearLog(); logMsg("Завантаження з Supabase…");
      try {
        state.data = await window.DataPortDB.loadAllData();
        populateFilterControls();
        navigate(state.currentPage || "dashboard");
        logMsg("Дані оновлено.", "ok");
      } catch (e) { logMsg("Помилка: " + (e?.message || e), "err"); }
    });
  }

  async function bootApp() {
    showApp();
    showNotice("");
    try {
      state.data = await window.DataPortDB.loadAllData();
    } catch (e) {
      console.error(e);
      showNotice(e?.message || "Помилка завантаження даних із Supabase.");
      state.data = {
        source: "demo", cargoView: (window.DEMO_DATA || {}).cargo || [],
        portVessels: [], notes: [], operators: [],
        corridorsCargo: [], corridorsVessels: [], corridorsAttacks: [],
        shipCalls: [], cargoByBerth: []
      };
    }
    populateFilterControls();
    const periods = uniqueSorted((state.data.cargoView || []).map((r) => r.period));
    if (periods.length && !state.filters.period) {
      state.filters.period = periods[periods.length - 1];
      if ($("dashPeriod")) $("dashPeriod").value = state.filters.period;
      if ($("matPeriod")) $("matPeriod").value = state.filters.period;
      if ($("repPeriod")) $("repPeriod").value = state.filters.period;
    }
    navigate("dashboard");
  }

  function wireEvents() {
    $("skipSplashBtn")?.addEventListener("click", () => {
      if (window.DataPortDB.hasSession()) bootApp(); else showAuth();
    });
    $("loginForm")?.addEventListener("submit", handleLogin);
    $("toggleLoginPwd")?.addEventListener("click", () => {
      const inp = $("accessPassword");
      if (inp) inp.type = inp.type === "password" ? "text" : "password";
    });
    $("logoutBtn")?.addEventListener("click", handleLogout);
    $("openManualFromAuth")?.addEventListener("click", () => { showApp(); navigate("manual"); });
    $("backToAuthOrDashBtn")?.addEventListener("click", () => {
      if (window.DataPortDB.hasSession()) navigate("dashboard"); else showAuth();
    });

    $$(".nav-btn").forEach((btn) => btn.addEventListener("click", () => navigate(btn.getAttribute("data-page"))));

    ["dashPeriod", "dashPort", "dashCluster", "dashDirection", "dashCargoGroup"].forEach((id) => {
      $(id)?.addEventListener("change", () => { readDashFilters(); refreshDashboard(); });
    });

    $$("[data-period-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $$("[data-period-mode]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        state.periodMode = btn.getAttribute("data-period-mode") || "single";
        refreshDashboard();
      });
    });

    $$("[data-trend-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $$("[data-trend-mode]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        state.trendMode = btn.getAttribute("data-trend-mode") || "directions";
        renderCharts(applyFilters());
      });
    });

    $$("[data-port-chart]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $$("[data-port-chart]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        state.portChartMode = btn.getAttribute("data-port-chart") || "bar";
        renderCharts(applyFilters());
      });
    });

    $$(".kpi-card[data-kpi-action]").forEach((card) => {
      card.addEventListener("click", () => {
        const act = card.getAttribute("data-kpi-action");
        if (act === "berths") navigate("berths");
        else if (act === "matrix") navigate("matrix");
        else if (act === "reports") navigate("reports");
        else if (act === "export") {
          const next = state.filters.direction === "Експорт" ? "" : "Експорт";
          state.filters.direction = next;
          if ($("dashDirection")) $("dashDirection").value = next;
          refreshDashboard();
        } else if (act === "teu") {
          navigate("matrix");
          if ($("matUnit")) { $("matUnit").value = "TEU"; renderMatrix(); }
        } else if (act === "reset") {
          state.crossFilters = { operator: "", cargo: "" };
          refreshDashboard();
        }
      });
    });

    $("globalQuickSearch")?.addEventListener("input", (e) => {
      state.quickSearch = String(e.target.value || "").trim();
      if (state.currentPage === "dashboard") refreshDashboard();
    });

    $("dashOperatorsTable")?.querySelectorAll("th.sortable").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.getAttribute("data-sort");
        if (!key) return;
        if (state.opSort.key === key) state.opSort.dir = state.opSort.dir === "asc" ? "desc" : "asc";
        else state.opSort = { key, dir: key === "operator_name" || key === "port_name" ? "asc" : "desc" };
        renderOperatorsTable(state.filteredCargo);
      });
    });

    ["berthPeriod", "berthPort", "berthCargo"].forEach((id) => {
      $(id)?.addEventListener(id === "berthCargo" ? "input" : "change", renderBerths);
    });
    ["matPeriod", "matUnit", "matRowDim", "matColDim", "matHeatmapChk"].forEach((id) => {
      $(id)?.addEventListener("change", renderMatrix);
    });
    $("matVesselsPortFilter")?.addEventListener("change", renderMatrixVessels);
    $("matVesselsSearch")?.addEventListener("input", renderMatrixVessels);

    ["corCluster", "corPort", "corMetric"].forEach((id) => $(id)?.addEventListener("change", renderCorridors));
    ["repPeriod", "repPort", "repType"].forEach((id) => $(id)?.addEventListener("change", renderReports));

    $$(".subtab-btn[data-subtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-subtab");
        $$(".subtab-btn").forEach((b) => {
          const on = b === btn;
          b.classList.toggle("active", on);
          b.classList.toggle("btn-primary", on);
          b.classList.toggle("btn-outline-secondary", !on);
        });
        $$(".subtab-panel").forEach((p) => p.classList.toggle("active", p.id === target));
      });
    });

    $("resetAllFiltersBtn")?.addEventListener("click", () => {
      state.filters = { period: "", port: "", cluster: "", direction: "", cargoGroup: "" };
      state.crossFilters = { operator: "", cargo: "" };
      state.quickSearch = "";
      if ($("globalQuickSearch")) $("globalQuickSearch").value = "";
      populateFilterControls();
      refreshDashboard();
    });

    $("reloadDbBtn")?.addEventListener("click", async () => {
      state.data = await window.DataPortDB.loadAllData();
      populateFilterControls();
      navigate(state.currentPage);
    });

    $("autoRefreshSelect")?.addEventListener("change", (e) => {
      if (state.autoRefreshTimer) { clearInterval(state.autoRefreshTimer); state.autoRefreshTimer = null; }
      const ms = Number(e.target.value) || 0;
      if (ms > 0) {
        state.autoRefreshTimer = setInterval(async () => {
          try { state.data = await window.DataPortDB.loadAllData(); populateFilterControls(); navigate(state.currentPage); } catch (_) {}
        }, ms);
      }
    });

    $("themeSelect")?.addEventListener("change", (e) => { document.body.className = e.target.value || "theme-light"; });

    // Конструктор Word: пресети + генерація
    $$("[data-word-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = btn.getAttribute("data-word-preset");
        const presets = {
          brief: ["kpi", "ports", "directions", "domestic", "charts"],
          full: ["kpi", "ports", "directions", "domestic", "cargos", "operators", "vessels_summary", "berths", "vessels_list", "corridors", "notes", "charts"],
          vessels: ["kpi", "vessels_summary", "berths", "vessels_list", "notes"]
        };
        const set = new Set(presets[p] || []);
        $$(".word-sec-chk").forEach((chk) => { chk.checked = set.has(chk.value); });
      });
    });

    $("generateCustomWordBtn")?.addEventListener("click", () => {
      const sections = $$(".word-sec-chk").filter((c) => c.checked).map((c) => c.value);
      if (!sections.length) { alert("Оберіть хоча б один розділ для звіту."); return; }
      const title = ($("wordReportTitle")?.value || "").trim();
      const analystNote = ($("wordAnalystNote")?.value || "").trim();
      const modalEl = $("wordBuilderModal");
      if (modalEl && window.bootstrap) window.bootstrap.Modal.getInstance(modalEl)?.hide();
      window.PortReportsJS?.exportExecutiveWord(computeFullContext(applyFilters()), { sections, title, analystNote });
    });

    const runExecutiveExcel = () => window.PortReportsJS?.exportExecutiveExcel(computeFullContext(applyFilters()));
    $("copyBriefBtn")?.addEventListener("click", copyMinistryBrief);
    $("topExportWordBtn")?.addEventListener("click", openWordBuilderModal);
    $("topExportExcelBtn")?.addEventListener("click", runExecutiveExcel);
    $("topPrintBtn")?.addEventListener("click", () => { setText("printDateLabel", new Date().toLocaleString("uk-UA")); window.print(); });

    $("exportDashOpsWordBtn")?.addEventListener("click", openWordBuilderModal);
    $("exportDashOpsXlsxBtn")?.addEventListener("click", runExecutiveExcel);
    $("exportMatrixWordBtn")?.addEventListener("click", openWordBuilderModal);
    $("exportMatrixXlsxBtn")?.addEventListener("click", () => {
      window.PortReportsJS?.exportRowsToXlsx(tableToRows("matrixTable"), "DataPort_Матриця.xlsx", "Матриця", "ЗВЕДЕНА МАТРИЦЯ ВАНТАЖООБІГУ");
    });
    $("exportMatrixPdfBtn")?.addEventListener("click", () => window.print());
    $("downloadReportWordBtn")?.addEventListener("click", openWordBuilderModal);
    $("downloadReportXlsxBtn")?.addEventListener("click", () => {
      window.PortReportsJS?.exportRowsToXlsx(tableToRows("reportTable"), "DataPort_Концентрація.xlsx", "Концентрація", "КОНЦЕНТРАЦІЯ РИНКУ ОПЕРАТОРІВ");
    });
    $("downloadReportPdfBtn")?.addEventListener("click", () => window.print());

    wireImport();
  }

  function init() {
    $$(".page").forEach((p) => { if (!p.classList.contains("active")) p.style.display = "none"; });
    wireEvents();
    if (window.DataPortDB.hasSession()) { hideSplash(); bootApp(); } else { showAuth(); }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();