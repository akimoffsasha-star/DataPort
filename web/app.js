/**
 * DataPort v3.0 — Контролер аналітики ДМВВТ
 */
(function () {
  "use strict";

  // ---------- 1. Міст до Supabase / Demo ----------
  (function ensureDbBridge() {
    const sb = window.supabaseClient || window.sbClient || {};
    const demo = window.DEMO_DATA || window.demoData || {};
    if (!window.DataPortDB) window.DataPortDB = {};
    const d = window.DataPortDB;

    if (typeof d.isSupabaseConfigured !== "function") {
      d.isSupabaseConfigured = () => (typeof sb.hasValidCredentials === "function" ? sb.hasValidCredentials() : false);
    }
    if (typeof d.hasSession !== "function") {
      d.hasSession = () =>
        typeof sb.hasSession === "function" ? sb.hasSession() : sessionStorage.getItem("dataport_session_active") === "1";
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
        if (live && Array.isArray(live.cargo)) {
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
            cargoByBerth: live.berths || [],
            warnings: live.warnings || []
          };
        }
        if (typeof sb.hasValidCredentials === "function" && sb.hasValidCredentials()) {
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
          cargoByBerth: demo.berths || demo.cargoByBerth || [],
          warnings: []
        };
      };
    }
  })();

  // ---------- 2. Стан і палітра ----------
  const PALETTE = ["#0b1f3a", "#0284c7", "#0d9488", "#059669", "#4f46e5", "#d97706", "#0891b2", "#475569"];
  const PLANNER_KEY = "dataport_planner_tasks_v1";
  const THEME_KEY = "dataport_theme_v1";

  const state = {
    data: null,
    filteredCargo: [],
    charts: {},
    currentPage: "dashboard",
    periodMode: "single",
    chartTypes: {
      ports: "bar",
      cargo: "hbar",
      trend: "area",
      directions: "bar",
      clusters: "bar_yoy"
    },
    opSort: { key: "volume", dir: "desc" },
    quickSearch: "",
    autoRefreshTimer: null,
    crossFilters: { operator: "", cargo: "" },
    filters: { period: "", port: "", cluster: "", direction: "", cargoGroup: "" },
    pages: {
      dashOps: { page: 1, size: 25 },
      olap: { page: 1, size: 25 },
      matVessels: { page: 1, size: 25 },
      berths: { page: 1, size: 25 },
      calls: { page: 1, size: 25 },
      attacks: { page: 1, size: 25 },
      report: { page: 1, size: 25 },
      notes: { page: 1, size: 25 },
      opsDict: { page: 1, size: 25 }
    },
    calMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
    calSelectedDate: toIsoDate(new Date()),
    importParsed: []
  };

  const $ = (id) => document.getElementById(id);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function toIsoDate(d) {
    const dt = d instanceof Date ? d : new Date();
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  }

  function escapeHtml(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function fmtNum(n, digits = 2) {
    if (n == null || Number.isNaN(Number(n))) return "—";
    return Number(n).toLocaleString("uk-UA", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  function fmtCompact(n) {
    const v = Number(n) || 0;
    if (v >= 1000) return `${(v / 1000).toFixed(1).replace(".", ",")} тис.`;
    return fmtNum(v, 1);
  }

  function uniqueSorted(arr) {
    return [...new Set(arr.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), "uk"));
  }

  function inferCluster(portName, existing) {
    const low = String(portName || "").toLowerCase();
    if (/одес|півден|чорномор/.test(low)) return "Велика Одеса";
    if (/ізмаїл|рені|дунай/.test(low)) return "Дунайський кластер";
    return existing && existing !== "Інші" ? existing : "Інші";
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
    if (splash) { splash.classList.add("hidden"); splash.setAttribute("aria-hidden", "true"); splash.style.display = "none"; }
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

  // ---------- 3. Пагінація ----------
  function renderPagedList(items, pagerKey, pagerId, onPageChange) {
    const pg = state.pages[pagerKey];
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / pg.size));
    if (pg.page > totalPages) pg.page = totalPages;
    if (pg.page < 1) pg.page = 1;
    const start = (pg.page - 1) * pg.size;
    const slice = items.slice(start, start + pg.size);

    const host = $(pagerId);
    if (host) {
      if (!total) {
        host.innerHTML = `<span class="text-muted">Записів: 0</span>`;
      } else {
        const fromN = start + 1;
        const toN = Math.min(start + pg.size, total);
        host.innerHTML = `
          <div class="text-muted">Показано <b>${fromN}–${toN}</b> з <b>${total}</b></div>
          <div class="d-flex align-items-center gap-2">
            <select class="form-select form-select-sm pager-size" style="width:auto;" aria-label="Рядків на сторінці">
              ${[25, 50, 100, 250].map((s) => `<option value="${s}"${pg.size === s ? " selected" : ""}>${s} / стор.</option>`).join("")}
            </select>
            <div class="btn-group btn-group-sm">
              <button type="button" class="btn btn-outline-secondary pager-prev"${pg.page <= 1 ? " disabled" : ""}>‹</button>
              <span class="btn btn-outline-secondary disabled">${pg.page} / ${totalPages}</span>
              <button type="button" class="btn btn-outline-secondary pager-next"${pg.page >= totalPages ? " disabled" : ""}>›</button>
            </div>
          </div>`;
        host.querySelector(".pager-size")?.addEventListener("change", (e) => {
          pg.size = Number(e.target.value) || 25;
          pg.page = 1;
          onPageChange();
        });
        host.querySelector(".pager-prev")?.addEventListener("click", () => {
          if (pg.page > 1) { pg.page -= 1; onPageChange(); }
        });
        host.querySelector(".pager-next")?.addEventListener("click", () => {
          if (pg.page < totalPages) { pg.page += 1; onPageChange(); }
        });
      }
    }
    return slice;
  }

  // ---------- 4. Авторизація ----------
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

  // ---------- 5. Фільтрація та агрегати ----------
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
    if (f.cluster) rows = rows.filter((r) => inferCluster(r.port_name, r.cluster) === f.cluster);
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
    const clusters = uniqueSorted(cargo.map((r) => inferCluster(r.port_name, r.cluster)));

    fillSelect("dashPeriod", periods, state.filters.period);
    fillSelect("dashPort", ports, state.filters.port);
    fillSelect("dashCluster", clusters, state.filters.cluster);
    fillSelect("dashDirection", uniqueSorted(cargo.map((r) => r.direction)), state.filters.direction);
    fillSelect("dashCargoGroup", uniqueSorted(cargo.map((r) => r.group_level_1)), state.filters.cargoGroup);

    const f1213Periods = uniqueSorted([
      ...(state.data?.cargoByBerth || []).map((r) => r.period),
      ...(state.data?.shipCalls || []).map((r) => r.period)
    ]);
    const f1213Ports = uniqueSorted([
      ...(state.data?.cargoByBerth || []).map((r) => r.port_name),
      ...(state.data?.shipCalls || []).map((r) => r.port_name)
    ]);
    fillSelect("berthPeriod", f1213Periods, f1213Periods[f1213Periods.length - 1] || "", "Усі періоди");
    fillSelect("berthPort", f1213Ports, undefined, "Усі порти");

    fillSelect("matVesselsPeriodFilter", f1213Periods, f1213Periods[f1213Periods.length - 1] || "", "Усі періоди Ф12");
    fillSelect("matVesselsPortFilter", uniqueSorted((state.data?.shipCalls || []).map((r) => r.port_name)), undefined, "Усі порти");

    fillSelect("matPeriod", periods, state.filters.period, "Усі періоди");
    fillSelect("matUnit", uniqueSorted(cargo.map((r) => r.unit)), "тис. тонн", "Усі одиниці");

    const cor = state.data?.corridorsCargo || [];
    fillSelect("corCluster", uniqueSorted(cor.map((r) => inferCluster(r.port_name, r.cluster))), undefined, "Усі кластери");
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
    state.pages.dashOps.page = 1;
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

  function resolveForm1213Period(requestedPeriod) {
    const sc = state.data?.shipCalls || [];
    const bh = state.data?.cargoByBerth || [];
    if (!requestedPeriod) return { period: "", fallback: false };
    const hasReq = sc.some((x) => x.period === requestedPeriod) || bh.some((x) => x.period === requestedPeriod);
    if (hasReq) return { period: requestedPeriod, fallback: false };
    const avail = uniqueSorted([...sc.map((x) => x.period), ...bh.map((x) => x.period)]);
    if (avail.length) return { period: avail[avail.length - 1], fallback: true };
    return { period: requestedPeriod, fallback: false };
  }

  function buildVesselsOpsSummary(periodFilter = "") {
    const cargoRows = (state.data?.cargoView || []).filter((r) => !periodFilter || r.period === periodFilter);
    const pvRows = (state.data?.portVessels || []).filter((r) => !periodFilter || r.period === periodFilter);
    const resolvedF12 = resolveForm1213Period(periodFilter);
    const berthRows = (state.data?.cargoByBerth || []).filter((r) => !resolvedF12.period || r.period === resolvedF12.period);
    const scRows = (state.data?.shipCalls || []).filter((r) => !resolvedF12.period || r.period === resolvedF12.period);

    const ports = uniqueSorted([
      ...cargoRows.map((r) => r.port_name),
      ...berthRows.map((r) => r.port_name),
      ...pvRows.map((r) => r.port_name),
      ...scRows.map((r) => r.port_name)
    ]);

    return {
      f12PeriodUsed: resolvedF12.period,
      f12Fallback: resolvedF12.fallback,
      rows: ports.map((portName) => {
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
        const fmtList = (arr, max = 4) =>
          arr.length ? `${arr.length} (${arr.slice(0, max).join(", ")}${arr.length > max ? ` + ще ${arr.length - max}` : ""})` : "—";
        return {
          port_name: portName,
          vesselsCount,
          cargosText: fmtList(cargos, 4),
          berthsText: fmtList(berths, 4),
          operatorsText: fmtList(operators, 4)
        };
      })
    };
  }

  function computeFullContext(rows) {
    const volume = rows.reduce((s, r) => s + (Number(r.volume) || 0), 0);
    const prevVolume = rows.reduce((s, r) => s + (Number(r.prev_year) || 0), 0);
    const teu = rows.reduce((s, r) => s + (Number(r.teu) || 0), 0);

    const pvRows = (state.data?.portVessels || []).filter((v) => {
      if (!matchesPeriodMode(v.period, state.filters.period)) return false;
      if (state.filters.port && v.port_name !== state.filters.port) return false;
      if (state.filters.cluster && inferCluster(v.port_name, v.cluster) !== state.filters.cluster) return false;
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
      if (!byPort[k]) byPort[k] = { port_name: k, cluster: inferCluster(k, r.cluster), volume: 0, prev_year: 0 };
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

    const cr3 = operators.slice(0, 3).reduce((s, o) => s + o.share, 0);
    const cr5 = operators.slice(0, 5).reduce((s, o) => s + o.share, 0);
    const hhi = operators.reduce((s, o) => s + o.share * o.share, 0);
    const vs = buildVesselsOpsSummary(state.periodMode === "all" ? "" : state.filters.period);

    return {
      sliceLabel: getSliceLabel(),
      kpi: { volume, prevVolume, yoyPct, vessels, exportVol, exportShare, teu },
      ports,
      operators,
      cargosTop,
      cargoDirections: buildCargoDirectionsMatrix(state.periodMode === "all" ? "" : state.filters.period, ""),
      vesselsSummary: vs.rows,
      berths: state.data?.cargoByBerth || [],
      shipCalls: state.data?.shipCalls || [],
      notes: state.data?.notes || [],
      concentration: { cr3, cr5, hhi },
      corridors: state.data?.corridorsCargo || []
    };
  }

  // ---------- 6. Дашборд: KPI, Плитки, Графіки (усі типи) ----------
  function renderCrossFilters() {
    const bar = $("activeCrossFilters");
    if (!bar) return;
    const chips = [];
    if (state.crossFilters.operator) chips.push(`<span class="xf-chip">Оператор: ${escapeHtml(state.crossFilters.operator)} <button type="button" data-clear-xf="operator">×</button></span>`);
    if (state.crossFilters.cargo) chips.push(`<span class="xf-chip">Вантаж: ${escapeHtml(state.crossFilters.cargo)} <button type="button" data-clear-xf="cargo">×</button></span>`);
    bar.innerHTML = chips.join("");
    bar.querySelectorAll("[data-clear-xf]").forEach((btn) => {
      btn.addEventListener("click", () => { state.crossFilters[btn.getAttribute("data-clear-xf")] = ""; refreshDashboard(); });
    });
  }

  function renderDirectionPills() {
    const host = $("directionPills");
    if (!host) return;
    const base = applyFilters(true);
    const total = base.reduce((s, r) => s + (Number(r.volume) || 0), 0);
    const byDir = {};
    base.forEach((r) => { const k = r.direction || "Інше"; byDir[k] = (byDir[k] || 0) + (Number(r.volume) || 0); });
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

  function destroyCharts() {
    Object.values(state.charts).forEach((c) => { try { c.destroy(); } catch (_) {} });
    state.charts = {};
  }

  function makeChart(canvasId, config) {
    const canvas = $(canvasId);
    if (!canvas || typeof Chart === "undefined") return null;
    if (state.charts[canvasId]) { try { state.charts[canvasId].destroy(); } catch (_) {} }
    state.charts[canvasId] = new Chart(canvas.getContext("2d"), config);
    return state.charts[canvasId];
  }

  function barLabelOpts(horizontal = false) {
    const isDark = document.body.classList.contains("theme-dark");
    return {
      display: (ctx) => Number(ctx.dataset.data[ctx.dataIndex] || 0) > 0,
      anchor: "end",
      align: horizontal ? "right" : "top",
      offset: 3,
      color: isDark ? "#f1f5f9" : "#0b1f3a",
      font: { weight: "700", size: 10.5 },
      formatter: (v) => fmtCompact(v)
    };
  }

  function radialLabelOpts() {
    return {
      display: (ctx) => {
        const sum = ctx.dataset.data.reduce((a, b) => a + (Number(b) || 0), 0) || 1;
        return (Number(ctx.dataset.data[ctx.dataIndex] || 0) / sum) > 0.05;
      },
      color: "#ffffff",
      font: { weight: "700", size: 10.5 },
      formatter: (v, ctx) => {
        const sum = ctx.dataset.data.reduce((a, b) => a + (Number(b) || 0), 0) || 1;
        return `${((Number(v) / sum) * 100).toFixed(1)}%`;
      }
    };
  }

  function buildFlexibleChart(canvasId, labels, values, rawKeys, mode, onClickKey) {
    const isRadial = mode === "doughnut" || mode === "pie" || mode === "polarArea";
    const isHBar = mode === "hbar";
    const isLine = mode === "line";
    const chartJsType = isHBar ? "bar" : mode;
    const isDark = document.body.classList.contains("theme-dark");

    const cfg = {
      type: chartJsType,
      data: {
        labels,
        datasets: [{
          label: "тис. т",
          data: values,
          backgroundColor: isLine ? "rgba(2,132,199,0.16)" : labels.map((_, i) => PALETTE[i % PALETTE.length]),
          borderColor: isLine ? "#0284c7" : "#ffffff",
          borderWidth: isRadial ? 2 : (isLine ? 2.5 : 0),
          borderRadius: 4,
          borderSkipped: "start",
          maxBarThickness: 38,
          fill: isLine,
          tension: 0.3
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        _areaFill: isLine,
        indexAxis: isHBar ? "y" : "x",
        layout: isRadial ? { padding: 6 } : { padding: { top: 22, right: isHBar ? 54 : 8 } },
        plugins: {
          legend: { display: isRadial, position: "bottom", labels: { color: isDark ? "#e2e8f0" : "#1e293b", boxWidth: 12 } },
          datalabels: isRadial ? radialLabelOpts() : (isLine ? { display: false } : barLabelOpts(isHBar))
        },
        onClick: (_e, els) => {
          if (!els.length || typeof onClickKey !== "function") return;
          onClickKey(rawKeys[els[0].index]);
        }
      }
    };
    return makeChart(canvasId, cfg);
  }

  function renderCharts(rows) {
    // 1. Порти
    const byPort = {};
    rows.forEach((r) => { const k = r.port_name || "—"; byPort[k] = (byPort[k] || 0) + (Number(r.volume) || 0); });
    const portKeys = Object.keys(byPort).sort((a, b) => byPort[b] - byPort[a]);
    buildFlexibleChart(
      "chartPortsBar",
      portKeys.map((p) => p.replace("морський порт", "МП")),
      portKeys.map((k) => byPort[k]),
      portKeys,
      state.chartTypes.ports,
      (port) => {
        const next = state.filters.port === port ? "" : port;
        state.filters.port = next;
        if ($("dashPort")) $("dashPort").value = next;
        refreshDashboard();
      }
    );

    // 2. Топ-8 номенклатур вантажів
    const byCargo = {};
    rows.forEach((r) => { const k = r.cargo_name || r.group_level_1 || "Інше"; byCargo[k] = (byCargo[k] || 0) + (Number(r.volume) || 0); });
    const cargoKeys = Object.keys(byCargo).sort((a, b) => byCargo[b] - byCargo[a]).slice(0, 8);
    buildFlexibleChart(
      "chartCargoMix",
      cargoKeys,
      cargoKeys.map((k) => byCargo[k]),
      cargoKeys,
      state.chartTypes.cargo,
      (cargo) => {
        state.crossFilters.cargo = state.crossFilters.cargo === cargo ? "" : cargo;
        refreshDashboard();
      }
    );

    // 3. Динаміка по періодах
    const trendBase = (state.data?.cargoView || []).filter((r) => {
      if (state.filters.port && r.port_name !== state.filters.port) return false;
      if (state.filters.cluster && inferCluster(r.port_name, r.cluster) !== state.filters.cluster) return false;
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
    const tm = state.chartTypes.trend;
    const isTrendBar = tm === "bar" || tm === "yoy_bar";
    const showYoy = tm === "yoy_area" || tm === "yoy_bar";
    const isArea = tm === "area" || tm === "yoy_area";
    const isDark = document.body.classList.contains("theme-dark");

    const trendDatasets = [{
      label: "Поточний рік, тис. т",
      data: periods.map((k) => byPeriod[k]),
      borderColor: "#0284c7",
      backgroundColor: isTrendBar ? "#0b1f3a" : "rgba(2,132,199,0.14)",
      borderRadius: 4,
      fill: isArea,
      tension: 0.3
    }];
    if (showYoy) {
      trendDatasets.push({
        label: "Минулий рік, тис. т",
        data: periods.map((k) => byPeriodPrev[k] || 0),
        borderColor: "#d97706",
        backgroundColor: isTrendBar ? "#0ea5e9" : "rgba(217,119,6,0.10)",
        borderDash: isTrendBar ? undefined : [5, 4],
        borderRadius: 4,
        fill: isArea,
        tension: 0.3
      });
    }
    makeChart("chartMonthlyTrend", {
      type: isTrendBar ? "bar" : "line",
      data: { labels: periods, datasets: trendDatasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        _areaFill: isArea,
        layout: { padding: { top: isTrendBar ? 20 : 6 } },
        plugins: {
          legend: { display: showYoy, position: "top", labels: { color: isDark ? "#e2e8f0" : "#1e293b" } },
          datalabels: isTrendBar && !showYoy ? barLabelOpts(false) : { display: false }
        }
      }
    });

    // 4. Структура за напрямками
    const dirBase = applyFilters(true);
    const dirNames = ["Експорт", "Імпорт", "Транзит", "Внутрішнє сполучення"];
    buildFlexibleChart(
      "chartDirectionsPill",
      ["Експорт", "Імпорт", "Транзит", "Внутрішнє"],
      dirNames.map((d) => dirBase.filter((r) => r.direction === d).reduce((s, r) => s + (Number(r.volume) || 0), 0)),
      dirNames,
      state.chartTypes.directions,
      (d) => {
        const next = state.filters.direction === d ? "" : d;
        state.filters.direction = next;
        if ($("dashDirection")) $("dashDirection").value = next;
        refreshDashboard();
      }
    );

    // 5. Кластери: Велика Одеса vs Дунайський кластер
    const clMap = {};
    rows.forEach((r) => {
      const k = inferCluster(r.port_name, r.cluster);
      if (!clMap[k]) clMap[k] = { curr: 0, prev: 0 };
      clMap[k].curr += Number(r.volume) || 0;
      clMap[k].prev += Number(r.prev_year) || 0;
    });
    const clLabels = Object.keys(clMap).sort((a, b) => clMap[b].curr - clMap[a].curr);
    const cm = state.chartTypes.clusters;

    if (cm === "doughnut") {
      buildFlexibleChart("chartClustersYoy", clLabels, clLabels.map((k) => clMap[k].curr), clLabels, "doughnut", (cl) => {
        const next = state.filters.cluster === cl ? "" : cl;
        state.filters.cluster = next;
        if ($("dashCluster")) $("dashCluster").value = next;
        refreshDashboard();
      });
    } else {
      const isH = cm === "hbar_yoy";
      const isStacked = cm === "stacked";
      makeChart("chartClustersYoy", {
        type: "bar",
        data: {
          labels: clLabels,
          datasets: [
            { label: "Поточний рік", data: clLabels.map((k) => clMap[k].curr), backgroundColor: "#0b1f3a", borderRadius: 4, maxBarThickness: 36 },
            { label: "Минулий рік", data: clLabels.map((k) => clMap[k].prev), backgroundColor: "#0284c7", borderRadius: 4, maxBarThickness: 36 }
          ]
        },
        options: {
          indexAxis: isH ? "y" : "x",
          responsive: true,
          maintainAspectRatio: false,
          layout: { padding: { top: 20, right: isH ? 54 : 8 } },
          scales: isStacked ? { x: { stacked: true }, y: { stacked: true } } : undefined,
          plugins: {
            legend: { display: true, position: "top", labels: { color: isDark ? "#e2e8f0" : "#1e293b" } },
            datalabels: isStacked ? { display: false } : barLabelOpts(isH)
          },
          onClick: (_e, els) => {
            if (!els.length) return;
            const cl = clLabels[els[0].index];
            const next = state.filters.cluster === cl ? "" : cl;
            state.filters.cluster = next;
            if ($("dashCluster")) $("dashCluster").value = next;
            refreshDashboard();
          }
        }
      });
    }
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
      <div class="table-wrap"><table class="table table-sm table-hover mb-0">
        <thead><tr><th>Напрямок</th><th>Номенклатура вантажу</th><th class="text-end">Обсяг, тис. т</th><th class="text-end">Минулий рік</th><th class="text-end">Частка</th></tr></thead>
        <tbody>${list.map((c) => `<tr>
          <td>${escapeHtml(c.dir)}</td><td>${escapeHtml(c.cargo)}</td>
          <td class="text-end tabular-nums">${fmtNum(c.vol)}</td>
          <td class="text-end tabular-nums">${fmtNum(c.prev)}</td>
          <td class="text-end tabular-nums">${fmtNum(total > 0 ? (c.vol / total) * 100 : 0, 1)}%</td>
        </tr>`).join("")}</tbody>
      </table></div>`;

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

    const pageItems = renderPagedList(list, "dashOps", "dashOperatorsPager", () => renderOperatorsTable(state.filteredCargo));

    if (!pageItems.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Немає даних за обраним фільтром</td></tr>`;
    } else {
      tbody.innerHTML = pageItems.map((r) => {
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
          <td class="text-end tabular-nums"><span class="mini-bar-track"><span class="mini-bar-fill" style="width:${barW}%"></span></span>${fmtNum(r.share, 1)}%</td>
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

  // ---------- 7. Зведена матриця (OLAP зверху + Блоки 1, 2, 3) ----------
  function renderMatrix() {
    const period = $("matPeriod")?.value || "";
    const unit = $("matUnit")?.value || "";
    const rowDim = $("matRowDim")?.value || "port_name";
    const colDim = $("matColDim")?.value || "direction";
    const heatmap = Boolean($("matHeatmapChk")?.checked);

    // OLAP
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
    const rowTotals = {};
    const colTotals = colKeys.map(() => 0);
    let grand = 0;

    rows.forEach((r) => {
      const rk = r[rowDim] || "—";
      const ck = colDim === "none" ? "Всього" : r[colDim] || "—";
      const v = getVal(r);
      const k = `${rk}||${ck}`;
      map[k] = (map[k] || 0) + v;
      if (map[k] > maxCell) maxCell = map[k];
      rowTotals[rk] = (rowTotals[rk] || 0) + v;
      const ci = colKeys.indexOf(ck);
      if (ci >= 0) colTotals[ci] += v;
      grand += v;
    });

    const sortedRowKeys = [...rowKeys].sort((a, b) => (rowTotals[b] || 0) - (rowTotals[a] || 0));
    const pageRowKeys = renderPagedList(sortedRowKeys, "olap", "matrixOlapPager", renderMatrix);

    const thead = $("matrixThead");
    const tbody = $("matrixTbody");
    const tfoot = $("matrixTfoot");
    if (thead && tbody) {
      thead.innerHTML = `<tr><th>Вимір</th>${colKeys.map((c) => `<th class="text-end">${escapeHtml(c)}</th>`).join("")}${colDim === "none" ? "" : '<th class="text-end">Разом</th>'}</tr>`;
      tbody.innerHTML = pageRowKeys.length
        ? pageRowKeys.map((rk) => {
            const cells = colKeys.map((ck) => {
              const v = map[`${rk}||${ck}`] || 0;
              const bg = heatmap && maxCell > 0 && v > 0 ? ` style="background:rgba(2,132,199,${(0.08 + 0.30 * (v / maxCell)).toFixed(2)})"` : "";
              return `<td class="text-end tabular-nums"${bg}>${fmtNum(v)}</td>`;
            });
            return `<tr><td class="fw-semibold">${escapeHtml(rk)}</td>${cells.join("")}${colDim === "none" ? "" : `<td class="text-end tabular-nums fw-bold">${fmtNum(rowTotals[rk] || 0)}</td>`}</tr>`;
          }).join("")
        : `<tr><td colspan="${colKeys.length + 2}" class="empty-cell">Немає даних для побудови матриці</td></tr>`;
      if (tfoot) {
        tfoot.innerHTML = `<tr class="total-row"><td>Разом (${sortedRowKeys.length})</td>${colTotals.map((v) => `<td class="text-end tabular-nums">${fmtNum(v)}</td>`).join("")}${colDim === "none" ? "" : `<td class="text-end tabular-nums">${fmtNum(grand)}</td>`}</tr>`;
      }
    }

    // Блок 1: Вантажі (Всього, Експорт, Імпорт, Внутрішнє, Транзит)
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
        : `<tr><td colspan="6" class="empty-cell">Немає даних про вантажі</td></tr>`;
    }
    if (b1Foot) {
      const sum = (k) => dirRows.reduce((s, r) => s + r[k], 0);
      b1Foot.innerHTML = `<tr class="total-row"><td>Разом по портах</td><td class="text-end tabular-nums">${fmtNum(sum("total"))}</td><td class="text-end tabular-nums">${fmtNum(sum("exportVol"))}</td><td class="text-end tabular-nums">${fmtNum(sum("importVol"))}</td><td class="text-end tabular-nums">${fmtNum(sum("domesticVol"))}</td><td class="text-end tabular-nums">${fmtNum(sum("transitVol"))}</td></tr>`;
    }

    // Блок 2: Оброблені судна, номенклатури, причали, оператори
    const vs = buildVesselsOpsSummary(period);
    setText(
      "matOpsPeriodHint",
      vs.f12Fallback && vs.f12PeriodUsed
        ? `Зведення ресурсів (судна: ${period || "усі"} · причали/Форма 13: ${vs.f12PeriodUsed})`
        : "Зведений реєстр ресурсів портів"
    );
    const b2Body = $("matOpsSummaryBody");
    const b2Foot = $("matOpsSummaryFoot");
    if (b2Body) {
      b2Body.innerHTML = vs.rows.length
        ? vs.rows.map((r) => `<tr>
            <td class="fw-semibold">${escapeHtml(r.port_name)}</td>
            <td class="text-end tabular-nums fw-bold">${fmtNum(r.vesselsCount, 0)}</td>
            <td class="small">${escapeHtml(r.cargosText)}</td>
            <td class="small">${escapeHtml(r.berthsText)}</td>
            <td class="small">${escapeHtml(r.operatorsText)}</td>
          </tr>`).join("")
        : `<tr><td colspan="5" class="empty-cell">Дані відсутні</td></tr>`;
    }
    if (b2Foot) {
      b2Foot.innerHTML = `<tr class="total-row"><td>Разом (${vs.rows.length} портів)</td><td class="text-end tabular-nums">${fmtNum(vs.rows.reduce((s, r) => s + r.vesselsCount, 0), 0)}</td><td colspan="3">Зведені ресурси портів</td></tr>`;
    }

    // Блок 3: Судна (Форма 12)
    renderMatrixVessels();
  }

  function renderMatrixVessels() {
    const tbody = $("matVesselsBody");
    if (!tbody) return;
    const reqPeriod = $("matVesselsPeriodFilter")?.value || "";
    const port = $("matVesselsPortFilter")?.value || "";
    const q = ($("matVesselsSearch")?.value || "").trim().toLowerCase();

    const list = (state.data?.shipCalls || []).filter((s) => {
      if (reqPeriod && s.period !== reqPeriod) return false;
      if (port && s.port_name !== port) return false;
      if (q && !`${s.imo} ${s.ship_name} ${s.flag} ${s.port_name} ${s.cargo_name}`.toLowerCase().includes(q)) return false;
      return true;
    });

    setText("matVesselsPeriodHint", `Записів Форми 12: ${list.length}${reqPeriod ? ` (${reqPeriod})` : ""}`);
    const pageRows = renderPagedList(list, "matVessels", "matVesselsPager", renderMatrixVessels);

    tbody.innerHTML = pageRows.length
      ? pageRows.map((s) => `<tr>
          <td class="tabular-nums">${escapeHtml(s.imo || "БН")}</td>
          <td class="fw-semibold">${escapeHtml(s.ship_name || s.vessel_name || "—")}</td>
          <td>${escapeHtml(s.flag || "—")}</td>
          <td class="text-end tabular-nums">${s.dwt != null ? fmtNum(s.dwt, 0) : "—"}</td>
          <td>${escapeHtml(s.port_name)}</td>
          <td>${escapeHtml(s.cargo_name || "—")}</td>
          <td>${escapeHtml(s.arrival_ts ? String(s.arrival_ts).slice(0, 10) : s.period)}</td>
        </tr>`).join("")
      : `<tr><td colspan="7" class="empty-cell">Немає даних Форми 12 за обраним періодом (спробуйте обрати «Усі періоди Ф12» або 2026-07)</td></tr>`;
  }

  // ---------- 8. Причали (Ф13) та Суднозаходи (Ф12) з пагінацією ----------
  function renderBerths() {
    const period = $("berthPeriod")?.value || "";
    const port = $("berthPort")?.value || "";
    const q = ($("berthCargo")?.value || "").trim().toLowerCase();

    const berths = (state.data?.cargoByBerth || []).filter((r) => {
      if (period && r.period !== period) return false;
      if (port && r.port_name !== port) return false;
      if (q && !`${r.cargo_name} ${r.berth_name} ${r.operator_name} ${r.port_name}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const calls = (state.data?.shipCalls || []).filter((r) => {
      if (period && r.period !== period) return false;
      if (port && r.port_name !== port) return false;
      if (q && !`${r.cargo_name} ${r.ship_name} ${r.imo} ${r.flag} ${r.port_name}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const vol = berths.reduce((s, r) => s + (Number(r.volume) || 0), 0);
    const activeBerths = new Set(berths.map((r) => `${r.port_name}|${r.berth_name}`)).size;
    setText("berthKpiTonnage", fmtNum(vol));
    setText("berthKpiCount", String(activeBerths));
    setText("berthKpiCalls", fmtNum(calls.length, 0));
    setText("berthKpiAvgPerBerth", activeBerths ? `${fmtNum(vol / activeBerths)} тис. т` : "0.00 тис. т");

    const bSlice = renderPagedList(berths, "berths", "berthsPager", renderBerths);
    const tbody = $("berthTableBody");
    if (tbody) {
      tbody.innerHTML = bSlice.length
        ? bSlice.map((r) => `<tr>
            <td>${escapeHtml(r.period)}</td>
            <td>${escapeHtml(r.port_name)}</td>
            <td>${escapeHtml(r.berth_name || "—")}</td>
            <td>${escapeHtml(r.operator_name || "—")}</td>
            <td>${escapeHtml(r.cargo_name || "—")}</td>
            <td class="text-end tabular-nums">${fmtNum(r.volume)}</td>
          </tr>`).join("")
        : `<tr><td colspan="6" class="empty-cell">Немає даних Форми 13.</td></tr>`;
    }

    const cSlice = renderPagedList(calls, "calls", "callsPager", renderBerths);
    const callsBody = $("shipCallsTableBody");
    if (callsBody) {
      callsBody.innerHTML = cSlice.length
        ? cSlice.map((c) => `<tr>
            <td>${escapeHtml(c.arrival_ts ? String(c.arrival_ts).slice(0, 10) : c.period)}</td>
            <td>${escapeHtml(c.port_name)}</td>
            <td class="tabular-nums">${escapeHtml(c.imo || "БН")}</td>
            <td class="fw-semibold">${escapeHtml(c.ship_name || c.vessel_name || "—")}</td>
            <td>${escapeHtml(c.flag || "—")}</td>
            <td class="text-end tabular-nums">${c.dwt != null ? fmtNum(c.dwt, 0) : "—"}</td>
            <td>${escapeHtml(c.cargo_name || "—")}</td>
            <td class="text-end tabular-nums">${fmtNum(c.tonnage, 2)}</td>
          </tr>`).join("")
        : `<tr><td colspan="8" class="empty-cell">Немає даних Форми 12.</td></tr>`;
    }
  }

  // ---------- 9. Коридори та Звіти концентрації ----------
  function renderCorridors() {
    const cluster = $("corCluster")?.value || "";
    const port = $("corPort")?.value || "";
    const cargo = (state.data?.corridorsCargo || []).filter((r) => {
      if (cluster && inferCluster(r.port_name, r.cluster) !== cluster) return false;
      if (port && r.port_name !== port) return false;
      return true;
    });
    const attacks = [...(state.data?.corridorsAttacks || [])].sort((a, b) => String(b.event_date).localeCompare(String(a.event_date)));
    const total = cargo.reduce((s, r) => s + (Number(r.total_volume) || 0), 0);
    const grain = cargo.reduce((s, r) => s + (Number(r.grain_volume) || 0), 0);
    const vessels = cargo.reduce((s, r) => s + (Number(r.vessels) || 0), 0);

    setText("corKpiTotal", fmtNum(total, 1));
    setText("corKpiGrain", fmtNum(grain, 1));
    setText("corKpiGrainShare", total > 0 ? `Частка зерна: ${fmtNum((grain / total) * 100, 1)}%` : "Частка зерна: 0.0%");
    setText("corKpiVessels", fmtNum(vessels, 0));

    const latest = attacks[0];
    setText("corKpiAttacks", latest ? `${latest.objects_total ?? 0} / ${latest.vessels_total ?? 0}` : "0 / 0");
    setText("corKpiCasualties", `Постраждалих: ${latest?.casualties_total ?? 0}`);

    const aSlice = renderPagedList(attacks, "attacks", "attacksPager", renderCorridors);
    const tbody = $("attacksTableBody");
    if (tbody) {
      tbody.innerHTML = aSlice.length
        ? aSlice.map((a) => `<tr>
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

    let cum = 0;
    const enriched = ctx.operators.map((r, i) => { cum += r.share; return { ...r, rank: i + 1, cum }; });
    const slice = renderPagedList(enriched, "report", "reportPager", renderReports);

    const thead = $("reportThead");
    const tbody = $("reportTbody");
    const tfoot = $("reportTfoot");
    if (thead && tbody) {
      thead.innerHTML = `<tr><th>#</th><th>Оператор</th><th>Порт</th><th class="text-end">Обсяг, тис. т</th><th class="text-end">Частка, %</th><th class="text-end">Накоп., %</th></tr>`;
      tbody.innerHTML = slice.length
        ? slice.map((r) => `<tr><td>${r.rank}</td><td class="fw-semibold">${escapeHtml(r.operator_name)}</td><td>${escapeHtml(r.port_name)}</td><td class="text-end tabular-nums">${fmtNum(r.volume)}</td><td class="text-end tabular-nums">${fmtNum(r.share, 2)}%</td><td class="text-end tabular-nums">${fmtNum(r.cum, 1)}%</td></tr>`).join("")
        : `<tr><td colspan="6" class="empty-cell">Немає даних для звіту</td></tr>`;
      if (tfoot) tfoot.innerHTML = `<tr class="total-row"><td colspan="3">Разом (${enriched.length})</td><td class="text-end tabular-nums">${fmtNum(ctx.kpi.volume)}</td><td class="text-end tabular-nums">100.00%</td><td class="text-end">—</td></tr>`;
    }
  }

  // ---------- 10. Довідники та Клікабельний Календар-Планувальник ----------
  function loadPlannerTasks() {
    try { return JSON.parse(localStorage.getItem(PLANNER_KEY) || "[]"); } catch (_) { return []; }
  }
  function savePlannerTasks(tasks) {
    try { localStorage.setItem(PLANNER_KEY, JSON.stringify(tasks)); } catch (_) {}
  }

  function buildCalendarEventsMap() {
    const map = {};
    const addEv = (dateStr, ev) => {
      if (!dateStr || !/^\d{4}-\d{2}-\d{2}/.test(dateStr)) return;
      const d = dateStr.slice(0, 10);
      if (!map[d]) map[d] = [];
      map[d].push(ev);
    };

    // Періоди завантажених звітів 23-м (на 10 число наступного місяця або 1 число)
    const periods = uniqueSorted((state.data?.cargoView || []).map((r) => r.period));
    periods.forEach((p) => addEv(`${p}-01`, { title: `Звіт 23-м (${p})`, kind: "done", system: true }));

    // Атаки / Інциденти безпеки
    (state.data?.corridorsAttacks || []).forEach((a) => {
      addEv(a.event_date, { title: `Інцидент безпеки (Δоб'єктів: ${a.objects_delta ?? 0})`, kind: "danger", system: true });
    });

    // Кількість суднозаходів Ф12 по датах приходу
    const callsByDay = {};
    (state.data?.shipCalls || []).forEach((s) => {
      const d = s.arrival_ts ? String(s.arrival_ts).slice(0, 10) : "";
      if (d) callsByDay[d] = (callsByDay[d] || 0) + 1;
    });
    Object.entries(callsByDay).forEach(([d, cnt]) => {
      addEv(d, { title: `Суднозаходи (Ф12): ${cnt}`, kind: "done", system: true });
    });

    // Користувацькі завдання планувальника
    loadPlannerTasks().forEach((t) => addEv(t.date, t));
    return map;
  }

  function renderCalendar() {
    const grid = $("calGridContainer");
    if (!grid) return;
    const yr = state.calMonth.getFullYear();
    const mo = state.calMonth.getMonth();
    const monthNames = ["Січень", "Лютий", "Березень", "Квітень", "Травень", "Червень", "Липень", "Серпень", "Вересень", "Жовтень", "Листопад", "Грудень"];
    setText("calMonthTitle", `${monthNames[mo]} ${yr}`);

    const evMap = buildCalendarEventsMap();
    const firstDay = new Date(yr, mo, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // Пн = 0
    const startDate = new Date(yr, mo, 1 - startOffset);
    const todayIso = toIsoDate(new Date());

    const hdrs = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"].map((h) => `<div class="cal-hdr">${h}</div>`);
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const cur = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
      const iso = toIsoDate(cur);
      const isOther = cur.getMonth() !== mo;
      const isToday = iso === todayIso;
      const isSel = iso === state.calSelectedDate;
      const evs = evMap[iso] || [];
      const evHtml = evs.slice(0, 2).map((e) => `<div class="cal-ev cal-ev-${escapeHtml(e.kind || "plan")}" title="${escapeHtml(e.title)}">${escapeHtml(e.title)}</div>`).join("") +
        (evs.length > 2 ? `<div class="small text-muted fw-semibold">+ ще ${evs.length - 2}</div>` : "");
      cells.push(`<div class="cal-day${isOther ? " other-month" : ""}${isToday ? " is-today" : ""}${isSel ? " is-selected" : ""}" data-cal-date="${iso}">
        <div class="cal-day-num"><span>${cur.getDate()}</span>${evs.length ? `<span class="badge bg-light text-dark border">${evs.length}</span>` : ""}</div>
        ${evHtml}
      </div>`);
    }
    grid.innerHTML = hdrs.join("") + cells.join("");
    grid.querySelectorAll("[data-cal-date]").forEach((el) => {
      el.addEventListener("click", () => {
        state.calSelectedDate = el.getAttribute("data-cal-date");
        renderCalendar();
      });
    });

    renderCalendarDayPanel(evMap[state.calSelectedDate] || []);
  }

  function renderCalendarDayPanel(events) {
    setText("calSelectedDateLabel", state.calSelectedDate);
    const list = $("calDayEventsList");
    if (!list) return;
    if (!events.length) {
      list.innerHTML = `<div class="text-muted small p-3 text-center border rounded">На цю дату подій немає. Додайте нагадування вище.</div>`;
      return;
    }
    list.innerHTML = events.map((ev) => `
      <div class="p-2 rounded border d-flex justify-content-between align-items-start gap-2">
        <div>
          <span class="cal-ev cal-ev-${escapeHtml(ev.kind || "plan")} d-inline-block mb-1">${ev.system ? "Система" : "Планувальник"}</span>
          <div class="small fw-semibold">${escapeHtml(ev.title)}</div>
        </div>
        ${ev.system ? "" : `<div class="btn-group btn-group-sm">
          <button type="button" class="btn btn-outline-success cal-toggle-task" data-task-id="${escapeHtml(ev.id)}" title="Змінити статус">✓</button>
          <button type="button" class="btn btn-outline-danger cal-del-task" data-task-id="${escapeHtml(ev.id)}" title="Видалити">✕</button>
        </div>`}
      </div>`).join("");

    list.querySelectorAll(".cal-toggle-task").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-task-id");
        const tasks = loadPlannerTasks().map((t) => (t.id === id ? { ...t, kind: t.kind === "done" ? "plan" : "done" } : t));
        savePlannerTasks(tasks);
        renderCalendar();
      });
    });
    list.querySelectorAll(".cal-del-task").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-task-id");
        savePlannerTasks(loadPlannerTasks().filter((t) => t.id !== id));
        renderCalendar();
      });
    });
  }

  function renderDirectories() {
    renderCalendar();
    const q = ($("dirSearchInput")?.value || "").trim().toLowerCase();

    const notes = (state.data?.notes || []).filter((n) => !q || `${n.period} ${n.port_name} ${n.operator_name} ${n.reasons} ${n.actions}`.toLowerCase().includes(q));
    const nSlice = renderPagedList(notes, "notes", "notesPager", renderDirectories);
    const notesBody = $("notesTableBody");
    if (notesBody) {
      notesBody.innerHTML = nSlice.length
        ? nSlice.map((n) => `<tr><td>${escapeHtml(n.period)}</td><td>${escapeHtml(n.port_name)}</td><td class="fw-semibold">${escapeHtml(n.operator_name)}</td><td>${escapeHtml(n.reasons || "—")}</td><td>${escapeHtml(n.actions || "—")}</td></tr>`).join("")
        : `<tr><td colspan="5" class="empty-cell">Пояснення операторів відсутні</td></tr>`;
    }

    const ops = (state.data?.operators || []).filter((o) => !q || `${o.raw_name} ${o.canonical_name} ${o.port_name}`.toLowerCase().includes(q));
    const oSlice = renderPagedList(ops, "opsDict", "opsDictPager", renderDirectories);
    const opsBody = $("operatorsDictBody");
    if (opsBody) {
      opsBody.innerHTML = oSlice.length
        ? oSlice.map((o, i) => `<tr><td>${o.id ?? i + 1}</td><td>${escapeHtml(o.raw_name)}</td><td class="fw-semibold">${escapeHtml(o.canonical_name)}</td><td>${escapeHtml(o.port_name)}</td><td>${escapeHtml(o.ownership_type)}</td></tr>`).join("")
        : `<tr><td colspan="5" class="empty-cell">Довідник порожній</td></tr>`;
    }

    const periodsBody = $("periodsSummaryBody");
    if (periodsBody) {
      const byP = {};
      (state.data?.cargoView || []).forEach((r) => {
        const k = r.period || "—";
        if (!byP[k]) byP[k] = { period: k, count: 0, vol: 0, calls: 0, berths: 0 };
        byP[k].count += 1; byP[k].vol += Number(r.volume) || 0;
      });
      (state.data?.shipCalls || []).forEach((s) => {
        const k = s.period || "—";
        if (!byP[k]) byP[k] = { period: k, count: 0, vol: 0, calls: 0, berths: 0 };
        byP[k].calls += 1;
      });
      (state.data?.cargoByBerth || []).forEach((b) => {
        const k = b.period || "—";
        if (!byP[k]) byP[k] = { period: k, count: 0, vol: 0, calls: 0, berths: 0 };
        byP[k].berths += 1;
      });
      const list = Object.values(byP).sort((a, b) => String(b.period).localeCompare(String(a.period)));
      periodsBody.innerHTML = list.length
        ? list.map((p) => `<tr><td class="fw-semibold">${escapeHtml(p.period)}</td><td class="text-end tabular-nums">${p.count}</td><td class="text-end tabular-nums">${fmtNum(p.vol)}</td><td class="text-end tabular-nums">${p.calls}</td><td class="text-end tabular-nums">${p.berths}</td></tr>`).join("")
        : `<tr><td colspan="5" class="empty-cell">Періоди відсутні</td></tr>`;
    }
  }

  // ---------- 11. Навігація та Імпорт ----------
  function navigate(page) {
    state.currentPage = page || "dashboard";
    $$(".page").forEach((p) => {
      const on = p.id === `page-${state.currentPage}`;
      p.classList.toggle("active", on);
      p.style.display = on ? "" : "none";
    });
    $$(".nav-btn").forEach((btn) => btn.classList.toggle("active", btn.getAttribute("data-page") === state.currentPage));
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

  function wireImport() {
    const dropzone = $("importDropzone");
    const fileInput = $("xlsxFileInput");
    const log = $("importLog");
    const queueBody = $("importQueueBody");

    const setProgress = (pct, text) => {
      if ($("importProgressBar")) $("importProgressBar").style.width = `${pct}%`;
      setText("importProgressPct", `${pct}%`);
      if (text) setText("importProgressText", text);
    };

    const logMsg = (msg, kind) => {
      if (!log) return;
      const line = document.createElement("div");
      line.textContent = msg;
      if (kind === "err") line.style.color = "#fca5a5";
      else if (kind === "ok") line.style.color = "#86efac";
      else if (kind === "warn") line.style.color = "#fde68a";
      log.appendChild(line);
      log.scrollTop = log.scrollHeight;
    };

    const handleFiles = async (fileList, autoSave) => {
      const files = Array.from(fileList || []);
      if (!files.length) { log.textContent = "Оберіть файли .xlsx."; return; }
      if (typeof window.ExcelParserJS === "undefined" || typeof XLSX === "undefined") {
        log.textContent = "Парсер Excel не завантажений.";
        return;
      }

      log.innerHTML = "";
      queueBody.innerHTML = "";
      const includePrev = $("includePrevYearChk")?.checked !== false;
      const results = [];
      let ready = 0, skipped = 0, totalRows = 0;

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setProgress(Math.round(((i + 1) / files.length) * (autoSave ? 45 : 100)), `Розбір ${file.name}...`);
        try {
          const result = await window.ExcelParserJS.parseExcelFile(file, includePrev);
          const nRec = (result.records?.length || 0) + (result.form13Records?.length || 0) +
            (result.corridors?.cargo?.length || 0) + (result.corridors?.vessels?.length || 0) +
            (result.corridors?.attacks?.length || 0) + (result.vessels?.length || 0);

          if (result.skipped) {
            skipped += 1;
            results.push({ fileName: file.name, skipped: true, result });
            queueBody.innerHTML += `<tr><td class="small">${escapeHtml(file.name)}</td><td><span class="badge bg-secondary">${escapeHtml(result.fileType || "—")}</span></td><td class="text-end">0</td><td><span class="badge bg-warning text-dark">Пропущено</span></td></tr>`;
            (result.warnings || []).forEach((w) => logMsg(`↷ ${w}`, "warn"));
          } else {
            ready += 1;
            totalRows += nRec;
            results.push({ fileName: file.name, result });
            queueBody.innerHTML += `<tr><td class="small fw-semibold">${escapeHtml(file.name)}</td><td><span class="badge bg-primary">${escapeHtml(result.fileType || "?")}</span></td><td class="text-end tabular-nums">${nRec}</td><td><span class="badge bg-success">Готово</span></td></tr>`;
            logMsg(`✓ ${file.name} (${result.fileType}): ${nRec} записів`, "ok");
            (result.warnings || []).slice(0, 4).forEach((w) => logMsg(`  ! ${w}`, "warn"));
          }
        } catch (err) {
          queueBody.innerHTML += `<tr><td class="small">${escapeHtml(file.name)}</td><td>—</td><td class="text-end">0</td><td><span class="badge bg-danger">Помилка</span></td></tr>`;
          logMsg(`✗ ${file.name}: ${err?.message || err}`, "err");
        }
      }

      state.importParsed = results;
      setText("impStatTotal", String(files.length));
      setText("impStatReady", String(ready));
      setText("impStatSkip", String(skipped));
      setText("impStatRows", String(totalRows));

      if (!autoSave) {
        setProgress(100, "Перевірку завершено");
        return;
      }

      const sb = window.supabaseClient || window.sbClient;
      if (!sb?.hasValidCredentials?.()) { logMsg("Supabase не налаштовано.", "err"); return; }

      try {
        await sb.saveParsedBatch(results, (msg, kind, done, tot) => {
          logMsg(msg, kind);
          if (tot > 0) setProgress(45 + Math.round((done / tot) * 55), msg);
        });
        state.data = await window.DataPortDB.loadAllData();
        populateFilterControls();
        navigate(state.currentPage || "dashboard");
        setProgress(100, "Успішно збережено в Supabase");
      } catch (e) {
        logMsg(`Помилка запису: ${e?.message || e}`, "err");
        setProgress(100, "Помилка запису");
      }
    };

    dropzone?.addEventListener("dragover", (e) => { e.preventDefault(); dropzone.classList.add("is-dragover"); });
    dropzone?.addEventListener("dragleave", () => dropzone.classList.remove("is-dragover"));
    dropzone?.addEventListener("drop", (e) => {
      e.preventDefault();
      dropzone.classList.remove("is-dragover");
      if (e.dataTransfer?.files?.length && fileInput) {
        fileInput.files = e.dataTransfer.files;
        handleFiles(fileInput.files, false);
      }
    });
    fileInput?.addEventListener("change", () => handleFiles(fileInput.files, false));
    $("previewOnlyBtn")?.addEventListener("click", () => handleFiles(fileInput?.files, false));
    $("parseAndSaveBtn")?.addEventListener("click", () => handleFiles(fileInput?.files, true));
    $("reloadFromDbBtn")?.addEventListener("click", async () => {
      log.innerHTML = "";
      logMsg("Оновлення даних із Supabase...");
      try {
        state.data = await window.DataPortDB.loadAllData();
        populateFilterControls();
        navigate(state.currentPage || "dashboard");
        logMsg("Дані оновлено.", "ok");
      } catch (e) { logMsg("Помилка: " + (e?.message || e), "err"); }
    });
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
      `• Контейнери: ${fmtNum(ctx.kpi.teu, 0)} TEU`,
      `• Лідер серед операторів: ${ctx.operators[0]?.operator_name || "—"} (${fmtNum(ctx.operators[0]?.share, 1)}%)`,
      "Топ порти:",
      topPorts
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      showNotice("Коротке зведення для доповіді скопійовано в буфер обміну.");
      setTimeout(() => showNotice(""), 4000);
    } catch (_) { alert(text); }
  }

  async function bootApp() {
    showApp();
    showNotice("");
    try {
      state.data = await window.DataPortDB.loadAllData();
      if (state.data?.warnings?.length) console.warn("Data warnings:", state.data.warnings);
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
    // Відновлення збереженої теми (за замовчуванням Міністерська)
    const savedTheme = localStorage.getItem(THEME_KEY) || "theme-ministry";
    document.body.className = savedTheme;
    if ($("themeSelect")) $("themeSelect").value = savedTheme;

    $("skipSplashBtn")?.addEventListener("click", () => { if (window.DataPortDB.hasSession()) bootApp(); else showAuth(); });
    $("loginForm")?.addEventListener("submit", handleLogin);
    $("toggleLoginPwd")?.addEventListener("click", () => {
      const inp = $("accessPassword");
      if (inp) inp.type = inp.type === "password" ? "text" : "password";
    });
    $("logoutBtn")?.addEventListener("click", handleLogout);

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

    // Перемикачі типів для ВСІХ 5 діаграм
    $$("[data-chart-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [group, type] = (btn.getAttribute("data-chart-type") || "").split(":");
        if (!group || !type) return;
        state.chartTypes[group] = type;
        const wrap = btn.closest(".psm-chart-switcher");
        wrap?.querySelectorAll(".psm-chart-switcher__btn").forEach((b) => b.classList.toggle("is-active", b === btn));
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
      state.pages.dashOps.page = 1;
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
      $(id)?.addEventListener(id === "berthCargo" ? "input" : "change", () => {
        state.pages.berths.page = 1; state.pages.calls.page = 1; renderBerths();
      });
    });
    ["matPeriod", "matUnit", "matRowDim", "matColDim", "matHeatmapChk"].forEach((id) => {
      $(id)?.addEventListener("change", () => { state.pages.olap.page = 1; renderMatrix(); });
    });
    ["matVesselsPeriodFilter", "matVesselsPortFilter", "matVesselsSearch"].forEach((id) => {
      $(id)?.addEventListener(id === "matVesselsSearch" ? "input" : "change", () => {
        state.pages.matVessels.page = 1; renderMatrixVessels();
      });
    });

    ["corCluster", "corPort", "corMetric"].forEach((id) => $(id)?.addEventListener("change", () => { state.pages.attacks.page = 1; renderCorridors(); }));
    ["repPeriod", "repPort", "repType"].forEach((id) => $(id)?.addEventListener("change", () => { state.pages.report.page = 1; renderReports(); }));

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
    $("dirSearchInput")?.addEventListener("input", () => {
      state.pages.notes.page = 1; state.pages.opsDict.page = 1; renderDirectories();
    });

    // Календар
    $("calPrevBtn")?.addEventListener("click", () => {
      state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() - 1, 1);
      renderCalendar();
    });
    $("calNextBtn")?.addEventListener("click", () => {
      state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() + 1, 1);
      renderCalendar();
    });
    $("calTodayBtn")?.addEventListener("click", () => {
      const now = new Date();
      state.calMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      state.calSelectedDate = toIsoDate(now);
      renderCalendar();
    });
    $("calAddTaskForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = ($("calTaskTitle")?.value || "").trim();
      const kind = $("calTaskType")?.value || "plan";
      if (!title) return;
      const tasks = loadPlannerTasks();
      tasks.push({ id: String(Date.now()), date: state.calSelectedDate, title, kind, system: false });
      savePlannerTasks(tasks);
      if ($("calTaskTitle")) $("calTaskTitle").value = "";
      renderCalendar();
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

    $("themeSelect")?.addEventListener("change", (e) => {
      const th = e.target.value || "theme-ministry";
      document.body.className = th;
      try { localStorage.setItem(THEME_KEY, th); } catch (_) {}
      if (state.currentPage === "dashboard") renderCharts(applyFilters());
    });

    // Конструктор Word
    $$("[data-word-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = btn.getAttribute("data-word-preset");
        const presets = {
          brief: ["kpi", "ports", "directions", "charts"],
          full: ["kpi", "ports", "directions", "cargos", "operators", "vessels_summary", "berths", "vessels_list", "corridors", "notes", "charts"],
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

    $("exportBerthsXlsxBtn")?.addEventListener("click", () => {
      window.PortReportsJS?.exportRowsToXlsx(
        (state.data?.cargoByBerth || []).map((r) => ({
          Період: r.period, Порт: r.port_name, Причал: r.berth_name, Оператор: r.operator_name, Вантаж: r.cargo_name, "Обсяг, тис. т": r.volume
        })),
        "DataPort_Причали_Ф13.xlsx", "Причали Ф13", "ВАНТАЖООБІГ ЗА ПРИЧАЛАМИ (ФОРМА 13)"
      );
    });
    $("exportCallsXlsxBtn")?.addEventListener("click", () => {
      window.PortReportsJS?.exportRowsToXlsx(
        (state.data?.shipCalls || []).map((c) => ({
          Період: c.period, Порт: c.port_name, "ІМО": c.imo || "БН", Судно: c.ship_name, Прапор: c.flag, "Дедвейт, т": c.dwt, Вантаж: c.cargo_name, "Тис. т": c.tonnage
        })),
        "DataPort_Суднозаходи_Ф12.xlsx", "Суднозаходи Ф12", "РЕЄСТР СУДНОЗАХОДІВ (ФОРМА 12)"
      );
    });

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
