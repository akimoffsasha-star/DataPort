/**
 * DataPort BI v3.0 — Main application controller
 * Restores splash → auth → dashboard flow and basic analytics UI.
 */
(function () {
  "use strict";

  // ---------- DB bridge (safe defaults when supabase_client is incomplete) ----------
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
          : { email: sessionStorage.getItem("dataport_user_email") || "analyst@miwt.gov.ua" };
    }
    if (typeof d.signIn !== "function") {
      d.signIn = async (email, password) => {
        if (typeof sb.signIn !== "function") {
          throw new Error("Клієнт Supabase не завантажений.");
        }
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
            vessels: live.shipCalls || [],
            notes: live.notes || [],
            operators: live.operatorsDict || [],
            corridorsCargo: live.corridors || [],
            corridorsVessels: live.corridorsVessels || [],
            corridorsAttacks: live.attacks || [],
            shipCalls: live.shipCalls || [],
            cargoByBerth: live.berths || []
          };
        }
        // Fallback to embedded demo only if Supabase is not configured
        const configured = typeof sb.hasValidCredentials === "function" && sb.hasValidCredentials();
        if (configured) {
          throw liveError || new Error("Не вдалося завантажити дані з Supabase. Перевірте схему БД і RLS.");
        }
        return {
          source: "demo",
          cargoView: demo.cargo || demo.cargoView || [],
          vessels: demo.shipCalls || demo.vessels || [],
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

  const state = {
    data: null,
    filteredCargo: [],
    charts: {},
    currentPage: "dashboard",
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

  function uniqueSorted(arr) {
    return [...new Set(arr.filter(Boolean))].sort((a, b) =>
      String(a).localeCompare(String(b), "uk")
    );
  }

  function show(el, on = true) {
    if (!el) return;
    el.style.display = on ? "" : "none";
  }

  function setText(id, text) {
    const el = $(id);
    if (el) el.textContent = text;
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
    if (gate) {
      gate.style.display = "";
      gate.classList.remove("hidden");
    }
  }

  function showApp() {
    hideSplash();
    const gate = $("authGate");
    if (gate) {
      gate.style.display = "none";
      gate.classList.add("hidden");
    }
    const shell = $("appShell");
    if (shell) {
      shell.style.display = "";
      shell.classList.remove("hidden");
    }
  }

  async function handleLogin(e) {
    e.preventDefault();
    const email = ($("accessEmail")?.value || "").trim();
    const password = ($("accessPassword")?.value || "").trim();
    const errBox = $("authError");
    if (errBox) {
      errBox.style.display = "none";
      errBox.textContent = "";
    }

    try {
      const configured = window.DataPortDB.isSupabaseConfigured();
      if (!email || !password) {
        throw new Error("Введіть електронну пошту та пароль доступу.");
      }
      if (!configured) {
        throw new Error(
          "Supabase не налаштовано (SUPABASE_URL / SUPABASE_ANON_KEY). Додайте ключі у GitHub Variables і передеплойте, або у web/config.js."
        );
      }
      const res = await window.DataPortDB.signIn(email, password);
      if (res && res.error) throw res.error;
      sessionStorage.setItem("dataport_session_active", "1");
      await bootApp();
    } catch (err) {
      console.error(err);
      if (errBox) {
        errBox.textContent = err?.message || String(err) || "Помилка входу.";
        errBox.style.display = "block";
      }
    }
  }

  async function handleLogout() {
    await window.DataPortDB.signOut();
    destroyCharts();
    state.data = null;
    showAuth();
  }

  function applyFilters() {
    if (!state.data) return [];
    let rows = state.data.cargoView || [];
    const f = state.filters;
    if (f.period) rows = rows.filter((r) => r.period === f.period);
    if (f.port) rows = rows.filter((r) => r.port_name === f.port);
    if (f.cluster) rows = rows.filter((r) => r.cluster === f.cluster);
    if (f.direction) rows = rows.filter((r) => r.direction === f.direction);
    if (f.cargoGroup) rows = rows.filter((r) => r.group_level_1 === f.cargoGroup);
    state.filteredCargo = rows;
    return rows;
  }

  function fillSelect(id, values, selected) {
    const el = $(id);
    if (!el) return;
    const prev = selected || el.value;
    el.innerHTML =
      '<option value="">Усі</option>' +
      values.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
    if (prev && values.includes(prev)) el.value = prev;
  }

  function populateFilterControls() {
    const cargo = state.data?.cargoView || [];
    fillSelect("dashPeriod", uniqueSorted(cargo.map((r) => r.period)), state.filters.period);
    fillSelect("dashPort", uniqueSorted(cargo.map((r) => r.port_name)), state.filters.port);
    fillSelect("dashCluster", uniqueSorted(cargo.map((r) => r.cluster)), state.filters.cluster);
    fillSelect("dashDirection", uniqueSorted(cargo.map((r) => r.direction)), state.filters.direction);
    fillSelect(
      "dashCargoGroup",
      uniqueSorted(cargo.map((r) => r.group_level_1)),
      state.filters.cargoGroup
    );
  }

  function readDashFilters() {
    state.filters.period = $("dashPeriod")?.value || "";
    state.filters.port = $("dashPort")?.value || "";
    state.filters.cluster = $("dashCluster")?.value || "";
    state.filters.direction = $("dashDirection")?.value || "";
    state.filters.cargoGroup = $("dashCargoGroup")?.value || "";
  }

  function destroyCharts() {
    Object.values(state.charts).forEach((c) => {
      try { c.destroy(); } catch (_) {}
    });
    state.charts = {};
  }

  function renderKPIs(rows) {
    const volume = rows.reduce((s, r) => s + (Number(r.volume) || 0), 0);
    const prev = rows.reduce((s, r) => s + (Number(r.prev_year) || 0), 0);
    const vessels = rows.reduce((s, r) => s + (Number(r.vessels) || 0), 0);
    const teu = rows.reduce((s, r) => s + (Number(r.teu) || 0), 0);
    const exportVol = rows
      .filter((r) => /експорт/i.test(String(r.direction || "")))
      .reduce((s, r) => s + (Number(r.volume) || 0), 0);
    const ops = uniqueSorted(rows.map((r) => r.operator_name));
    const byOp = {};
    rows.forEach((r) => {
      const k = r.operator_name || "—";
      byOp[k] = (byOp[k] || 0) + (Number(r.volume) || 0);
    });
    const topOp = Object.entries(byOp).sort((a, b) => b[1] - a[1])[0];
    const topShare = topOp && volume > 0 ? (topOp[1] / volume) * 100 : 0;
    const yoy = prev > 0 ? ((volume - prev) / prev) * 100 : null;

    setText("kpiVolume", fmtNum(volume));
    setText("kpiYoyMom", yoy == null ? "YoY: —" : `YoY: ${yoy >= 0 ? "+" : ""}${fmtNum(yoy, 1)}%`);
    setText("kpiVessels", fmtNum(vessels, 0));
    setText("kpiAvgBatch", vessels > 0 ? `${fmtNum(volume / vessels)} тис. т` : "—");
    setText("kpiExportShare", volume > 0 ? `${fmtNum((exportVol / volume) * 100, 1)}%` : "0.0%");
    setText("kpiExportVol", `${fmtNum(exportVol)} тис. т`);
    setText("kpiTeu", fmtNum(teu, 0));
    setText("kpiActiveOps", String(ops.length));
    setText("kpiTopOpShare", topOp ? `Лідер: ${topOp[0]} (${fmtNum(topShare, 1)}%)` : "Лідер: —");
    setText("kpiPeriodBadge", state.filters.period || "Усі періоди");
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

  function renderCharts(rows) {
    const byPort = {};
    rows.forEach((r) => {
      const k = r.port_name || "—";
      byPort[k] = (byPort[k] || 0) + (Number(r.volume) || 0);
    });
    const portLabels = Object.keys(byPort).sort((a, b) => byPort[b] - byPort[a]);
    makeChart("chartPortsBar", {
      type: "bar",
      data: {
        labels: portLabels,
        datasets: [{ label: "тис. т", data: portLabels.map((k) => byPort[k]), backgroundColor: "#0f4c81" }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        onClick: (_e, els) => {
          if (!els.length) return;
          const label = portLabels[els[0].index];
          const sel = $("dashPort");
          if (sel) {
            sel.value = label;
            readDashFilters();
            refreshDashboard();
          }
        }
      }
    });

    const byOwn = {};
    rows.forEach((r) => {
      const k = r.ownership_type || "Інша";
      byOwn[k] = (byOwn[k] || 0) + (Number(r.volume) || 0);
    });
    const ownLabels = Object.keys(byOwn);
    makeChart("chartOwnershipDoughnut", {
      type: "doughnut",
      data: {
        labels: ownLabels,
        datasets: [{ data: ownLabels.map((k) => byOwn[k]), backgroundColor: ["#0f4c81", "#0284c7", "#64748b", "#94a3b8"] }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } }
    });

    const byGroup = {};
    rows.forEach((r) => {
      const k = r.group_level_1 || "Інше";
      byGroup[k] = (byGroup[k] || 0) + (Number(r.volume) || 0);
    });
    const groupLabels = Object.keys(byGroup).sort((a, b) => byGroup[b] - byGroup[a]);
    makeChart("chartCargoMix", {
      type: "bar",
      data: {
        labels: groupLabels,
        datasets: [{ label: "тис. т", data: groupLabels.map((k) => byGroup[k]), backgroundColor: "#0284c7" }]
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } }
      }
    });

    const byPeriod = {};
    rows.forEach((r) => {
      const k = r.period || "—";
      byPeriod[k] = (byPeriod[k] || 0) + (Number(r.volume) || 0);
    });
    const periods = Object.keys(byPeriod).sort();
    makeChart("chartMonthlyTrend", {
      type: "line",
      data: {
        labels: periods,
        datasets: [{
          label: "Вантажообіг, тис. т",
          data: periods.map((k) => byPeriod[k]),
          borderColor: "#0f4c81",
          backgroundColor: "rgba(15,76,129,0.12)",
          fill: true,
          tension: 0.25
        }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
    });
  }

  function renderOperatorsTable(rows) {
    const tbody = $("dashOperatorsBody");
    const tfoot = $("dashOperatorsFoot");
    if (!tbody) return;
    const byOp = {};
    rows.forEach((r) => {
      const k = r.operator_name || "—";
      if (!byOp[k]) {
        byOp[k] = { name: k, port: r.port_name || "—", ownership: r.ownership_type || "—", volume: 0, vessels: 0, teu: 0 };
      }
      byOp[k].volume += Number(r.volume) || 0;
      byOp[k].vessels += Number(r.vessels) || 0;
      byOp[k].teu += Number(r.teu) || 0;
    });
    const list = Object.values(byOp).sort((a, b) => b.volume - a.volume);
    const totalVol = list.reduce((s, r) => s + r.volume, 0);
    tbody.innerHTML = list.map((r, i) => `<tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(r.name)}</td>
        <td>${escapeHtml(r.port)}</td>
        <td>${escapeHtml(r.ownership)}</td>
        <td class="num">${fmtNum(r.volume)}</td>
        <td class="num">${fmtNum(totalVol > 0 ? (r.volume / totalVol) * 100 : 0, 1)}%</td>
        <td class="num">${fmtNum(r.vessels, 0)}</td>
        <td class="num">${fmtNum(r.teu, 0)}</td>
      </tr>`).join("");
    if (tfoot) {
      tfoot.innerHTML = `<tr>
        <td colspan="4"><strong>Разом</strong></td>
        <td class="num"><strong>${fmtNum(totalVol)}</strong></td>
        <td class="num"><strong>100%</strong></td>
        <td class="num"><strong>${fmtNum(list.reduce((s, r) => s + r.vessels, 0), 0)}</strong></td>
        <td class="num"><strong>${fmtNum(list.reduce((s, r) => s + r.teu, 0), 0)}</strong></td>
      </tr>`;
    }
  }

  function refreshDashboard() {
    const rows = applyFilters();
    renderKPIs(rows);
    renderCharts(rows);
    renderOperatorsTable(rows);
    updateStatusBadge();
  }

  function renderBerths() {
    const rows = state.data?.cargoByBerth || [];
    const tbody = $("berthTableBody");
    if (!tbody) return;
    const vol = rows.reduce((s, r) => s + (Number(r.volume) || 0), 0);
    setText("berthKpiCount", String(rows.length));
    setText("berthKpiTonnage", fmtNum(vol));
    setText("berthKpiCalls", fmtNum((state.data?.shipCalls || []).length, 0));
    setText("berthKpiAvgPerBerth", rows.length ? fmtNum(vol / rows.length) : "—");
    tbody.innerHTML = rows.map((r, i) => `<tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(r.port_name)}</td>
        <td>${escapeHtml(r.berth_name)}</td>
        <td>${escapeHtml(r.operator_name)}</td>
        <td>${escapeHtml(r.cargo_name)}</td>
        <td class="num">${fmtNum(r.volume)}</td>
      </tr>`).join("");
  }

  function renderCorridors() {
    const cargo = state.data?.corridorsCargo || [];
    const attacks = state.data?.corridorsAttacks || [];
    const total = cargo.reduce((s, r) => s + (Number(r.total_volume) || 0), 0);
    const grain = cargo.reduce((s, r) => s + (Number(r.grain_volume) || 0), 0);
    const vessels = cargo.reduce((s, r) => s + (Number(r.vessels) || 0), 0);
    setText("corKpiTotal", fmtNum(total));
    setText("corKpiGrain", fmtNum(grain));
    setText("corKpiGrainShare", total > 0 ? `${fmtNum((grain / total) * 100, 1)}%` : "—");
    setText("corKpiVessels", fmtNum(vessels, 0));
    setText("corKpiAttacks", String(attacks.length));
    const cas = attacks.reduce((s, a) => s + (Number(a.casualties_total) || 0), 0);
    setText("corKpiCasualties", String(cas));
    const tbody = $("attacksTableBody");
    if (tbody) {
      tbody.innerHTML = attacks.map((a) => `<tr>
          <td>${escapeHtml(a.event_date)}</td>
          <td class="num">${a.objects_total ?? "—"}</td>
          <td class="num">${a.objects_delta ?? "—"}</td>
          <td class="num">${a.vessels_total ?? "—"}</td>
          <td class="num">${a.vessels_delta ?? "—"}</td>
          <td class="num">${a.casualties_total ?? "—"}</td>
          <td class="num">${a.casualties_delta ?? "—"}</td>
        </tr>`).join("");
    }
  }

  function renderReports() {
    const rows = applyFilters();
    const byOp = {};
    rows.forEach((r) => {
      const k = r.operator_name || "—";
      byOp[k] = (byOp[k] || 0) + (Number(r.volume) || 0);
    });
    const sorted = Object.values(byOp).sort((a, b) => b - a);
    const total = sorted.reduce((s, v) => s + v, 0) || 1;
    const cr3 = (sorted.slice(0, 3).reduce((s, v) => s + v, 0) / total) * 100;
    const cr5 = (sorted.slice(0, 5).reduce((s, v) => s + v, 0) / total) * 100;
    const hhi = sorted.reduce((s, v) => s + Math.pow((v / total) * 100, 2), 0);
    setText("repCr3", `${fmtNum(cr3, 1)}%`);
    setText("repCr5", `${fmtNum(cr5, 1)}%`);
    setText("repHhi", fmtNum(hhi, 0));
    setText("repOpsCount", String(sorted.length));
    let desc = "Висока конкуренція";
    if (hhi >= 2500) desc = "Висока концентрація";
    else if (hhi >= 1500) desc = "Помірна концентрація";
    setText("repHhiDesc", desc);
  }

  function renderDirectories() {
    const notes = state.data?.notes || [];
    const ops = state.data?.operators || [];
    const cargo = state.data?.cargoView || [];
    const notesBody = $("notesTableBody");
    if (notesBody) {
      notesBody.innerHTML = notes.map((n, i) => `<tr>
          <td>${i + 1}</td>
          <td>${escapeHtml(n.period)}</td>
          <td>${escapeHtml(n.port_name)}</td>
          <td>${escapeHtml(n.operator_name)}</td>
          <td>${escapeHtml(n.reasons)}</td>
          <td>${escapeHtml(n.actions)}</td>
        </tr>`).join("");
    }
    const opsBody = $("operatorsDictBody");
    if (opsBody) {
      opsBody.innerHTML = ops.map((o, i) => `<tr>
          <td>${o.id ?? i + 1}</td>
          <td>${escapeHtml(o.raw_name)}</td>
          <td>${escapeHtml(o.canonical_name)}</td>
          <td>${escapeHtml(o.port_name)}</td>
          <td>${escapeHtml(o.ownership_type)}</td>
        </tr>`).join("");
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
      periodsBody.innerHTML = Object.values(byP)
        .sort((a, b) => String(a.period).localeCompare(String(b.period)))
        .map((p) => `<tr>
          <td>${escapeHtml(p.period)}</td>
          <td class="num">${p.count}</td>
          <td class="num">${fmtNum(p.vol)}</td>
        </tr>`).join("");
    }
  }

  function renderMatrix() {
    const rows = applyFilters();
    const ports = uniqueSorted(rows.map((r) => r.port_name));
    const dirs = uniqueSorted(rows.map((r) => r.direction));
    const map = {};
    rows.forEach((r) => {
      const key = `${r.port_name}||${r.direction}`;
      map[key] = (map[key] || 0) + (Number(r.volume) || 0);
    });
    const thead = $("matrixThead");
    const tbody = $("matrixTbody");
    const tfoot = $("matrixTfoot");
    if (!thead || !tbody) return;
    thead.innerHTML = `<tr><th>Порт \\ Напрямок</th>${dirs.map((d) => `<th class="num">${escapeHtml(d)}</th>`).join("")}<th class="num">Разом</th></tr>`;
    const colTotals = dirs.map(() => 0);
    let grand = 0;
    tbody.innerHTML = ports.map((p) => {
      let rowSum = 0;
      const cells = dirs.map((d, i) => {
        const v = map[`${p}||${d}`] || 0;
        rowSum += v;
        colTotals[i] += v;
        return `<td class="num">${fmtNum(v)}</td>`;
      });
      grand += rowSum;
      return `<tr><td>${escapeHtml(p)}</td>${cells.join("")}<td class="num"><strong>${fmtNum(rowSum)}</strong></td></tr>`;
    }).join("");
    if (tfoot) {
      tfoot.innerHTML = `<tr><td><strong>Разом</strong></td>${colTotals.map((v) => `<td class="num"><strong>${fmtNum(v)}</strong></td>`).join("")}<td class="num"><strong>${fmtNum(grand)}</strong></td></tr>`;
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
    const titles = {
      dashboard: "Виконавчий дашборд",
      berths: "Причали та суднозаходи",
      matrix: "Зведена матриця (OLAP)",
      corridors: "Морський коридор і безпека",
      reports: "Звіти та концентрація",
      import: "Імпорт даних (XLSX)",
      directories: "Довідники та примітки",
      manual: "Інструкція"
    };
    setText("activePageTitle", titles[state.currentPage] || "DataPort BI");
    if (state.currentPage === "dashboard") refreshDashboard();
    else if (state.currentPage === "berths") renderBerths();
    else if (state.currentPage === "corridors") renderCorridors();
    else if (state.currentPage === "reports") renderReports();
    else if (state.currentPage === "directories") renderDirectories();
    else if (state.currentPage === "matrix") renderMatrix();
  }

  function updateStatusBadge() {
    const badge = $("dbStatusBadge");
    if (!badge || !state.data) return;
    const src = state.data.source === "supabase" ? "Supabase (live)" : "Демо / локальний режим";
    badge.textContent = src;
  }

  function periodFromDate(d) {
    if (!d) return "";
    const s = String(d);
    if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 7);
    return s;
  }

  function mapParsedToCargoView(result, fileName) {
    const rows = [];
    const records = result.records || [];
    for (const r of records) {
      // skip non-tonnage units for volume KPI (teu/шт remain available via teu field)
      const unit = String(r.unit || "тис. тонн");
      const vol = Number(r.volume ?? r.volume_current ?? r.value ?? 0) || 0;
      const isTeu = /teu/i.test(unit);
      const isPcs = /шт/i.test(unit);
      rows.push({
        period: periodFromDate(r.period || r.report_date || r.period_str || ""),
        cluster: r.cluster || "",
        port_name: r.port_name || r.port || "",
        direction: r.direction || "",
        group_level_1: r.group_level_1 || r.cargo_group || "",
        cargo_name: r.cargo_name || r.indicator || "",
        operator_name: r.operator_name || r.operator || "",
        ownership_type: r.ownership_type || "",
        volume: isTeu || isPcs ? 0 : vol,
        prev_year: Number(r.prev_year ?? r.volume_prev ?? 0) || 0,
        teu: isTeu ? vol : Number(r.teu || 0) || 0,
        vessels: Number(r.vessels || r.ship_calls || 0) || 0,
        source_file: fileName
      });
    }
    return rows;
  }

  function mergeSessionData(parsedResults) {
    if (!state.data) {
      state.data = {
        source: "session",
        cargoView: [],
        vessels: [],
        notes: [],
        operators: [],
        corridorsCargo: [],
        corridorsVessels: [],
        corridorsAttacks: [],
        shipCalls: [],
        cargoByBerth: []
      };
    }
    let cargoAdded = 0;
    let corridorAdded = 0;
    let attacksAdded = 0;
    let shipsAdded = 0;
    let berthAdded = 0;

    for (const item of parsedResults) {
      if (!item || item.skipped) continue;
      const res = item.result || item;
      const fileName = item.fileName || "";

      // 23-m / 25-vod records only (not form-12 ship registry)
      const cargoRows = (/23-м|25-вод/.test(String(res.fileType || "")))
        ? mapParsedToCargoView(res, fileName)
        : [];
      if (cargoRows.length) {
        // replace same period+port+operator+cargo+direction to avoid dups
        const keys = new Set(cargoRows.map((r) =>
          [r.period, r.port_name, r.operator_name, r.cargo_name, r.direction].join("|")
        ));
        state.data.cargoView = (state.data.cargoView || []).filter((r) =>
          !keys.has([r.period, r.port_name, r.operator_name, r.cargo_name, r.direction].join("|"))
        );
        state.data.cargoView.push(...cargoRows);
        cargoAdded += cargoRows.length;
      }

      // corridors (parser returns { cargo, vessels, attacks } or nested under corridors)
      const corrCargo = Array.isArray(res.cargo) ? res.cargo
        : (Array.isArray(res.corridors?.cargo) ? res.corridors.cargo : null);
      const corrVessels = Array.isArray(res.vessels) ? res.vessels
        : (Array.isArray(res.corridors?.vessels) ? res.corridors.vessels : null);
      const corrAttacks = Array.isArray(res.attacks) ? res.attacks
        : (Array.isArray(res.corridors?.attacks) ? res.corridors.attacks : null);

      if (corrCargo && corrCargo.length) {
        // Aggregate metric_type rows into total/grain per period+port for UI
        const agg = {};
        for (const r of corrCargo) {
          const period = periodFromDate(r.period_str || r.report_date || r.period || "");
          const port = r.port_name || r.port_short || "";
          const key = period + "||" + port;
          if (!agg[key]) {
            agg[key] = {
              period,
              cluster: r.cluster || "",
              port_name: port,
              total_volume: 0,
              grain_volume: 0,
              vessels: 0
            };
          }
          const mt = String(r.metric_type || "").toLowerCase();
          const vol = Number(r.volume) || 0;
          if (mt.includes("всього") || mt === "total") agg[key].total_volume = vol;
          else if (mt.includes("зерн")) agg[key].grain_volume = vol;
          if (r.total_volume != null) agg[key].total_volume = Number(r.total_volume) || 0;
          if (r.grain_volume != null) agg[key].grain_volume = Number(r.grain_volume) || 0;
        }
        // attach vessel counts
        if (corrVessels) {
          for (const v of corrVessels) {
            const period = periodFromDate(v.period_str || v.report_date || "");
            const port = v.port_name || v.port_short || "";
            const key = period + "||" + port;
            if (agg[key]) agg[key].vessels = Number(v.vessels_count || v.vessels || 0) || 0;
          }
        }
        state.data.corridorsCargo = Object.values(agg);
        corridorAdded = state.data.corridorsCargo.length;
      }
      if (corrVessels && corrVessels.length) {
        state.data.corridorsVessels = corrVessels;
      }
      if (corrAttacks && corrAttacks.length) {
        // normalize attack fields for UI
        state.data.corridorsAttacks = corrAttacks.map((a) => ({
          event_date: a.event_date || a.report_date || a.date || "",
          objects_total: a.objects_total ?? a.objects ?? null,
          objects_delta: a.objects_delta ?? a.objects_d ?? null,
          vessels_total: a.vessels_total ?? a.vessels ?? null,
          vessels_delta: a.vessels_delta ?? a.vessels_d ?? null,
          casualties_total: a.casualties_total ?? a.casualties ?? a.persons ?? null,
          casualties_delta: a.casualties_delta ?? a.casualties_d ?? null
        }));
        attacksAdded = state.data.corridorsAttacks.length;
      }
      // form12 ship calls
      if (Array.isArray(res.records) && res.fileType && /форма-12|форми-12/.test(res.fileType)) {
        const ships = res.records.map((r) => ({
          period: periodFromDate(r.report_month || r.period || r.arrival_ts || ""),
          port_name: r.port_name || r.port || "",
          vessel_name: r.vessel_name || r.ship_name || "",
          cargo_name: r.cargo_name || "",
          tonnage: Number(r.cargo_qty || r.tonnage || r.volume || 0) || 0
        }));
        state.data.shipCalls = [...(state.data.shipCalls || []), ...ships];
        shipsAdded += ships.length;
      }
      // form13 berths
      if (Array.isArray(res.form13Records) && res.form13Records.length) {
        const berths = res.form13Records.map((r) => ({
          period: r.period || "",
          port_name: r.port_name || "",
          berth_name: r.berth_name || r.terminal || "",
          operator_name: r.operator_name || "",
          cargo_name: r.cargo_name || "",
          volume: Number(r.volume || 0) || 0
        }));
        state.data.cargoByBerth = [...(state.data.cargoByBerth || []), ...berths];
        berthAdded += berths.length;
      }
    }

    state.data.source = state.data.source === "supabase" ? "supabase+session" : "session";
    return { cargoAdded, corridorAdded, attacksAdded, shipsAdded, berthAdded };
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

    function clearLog() {
      if (log) log.innerHTML = "";
    }

    fileInput?.addEventListener("change", () => {
      const files = Array.from(fileInput.files || []);
      if (filesList) {
        filesList.textContent = files.length
          ? `Обрано файлів: ${files.length} — ${files.map((f) => f.name).join(", ")}`
          : "";
      }
    });

    async function runParse(save) {
      const files = Array.from(fileInput?.files || []);
      if (!files.length) {
        clearLog();
        logMsg("Оберіть один або кілька файлів Excel (.xlsx).", "err");
        return;
      }
      if (typeof window.ExcelParserJS === "undefined" || typeof XLSX === "undefined") {
        clearLog();
        logMsg("Парсер Excel не завантажений (etl_parser.js / SheetJS).", "err");
        return;
      }

      clearLog();
      const includePrev = $("includePrevYearChk")?.checked !== false;
      logMsg(save ? `Обробка ${files.length} файл(ів) з записом у сесію…` : `Перевірка ${files.length} файл(ів)…`);

      const results = [];
      let totalRecords = 0;
      let skipped = 0;

      for (const file of files) {
        try {
          logMsg(`→ ${file.name} (${Math.round(file.size / 1024)} КБ)…`);
          const result = await window.ExcelParserJS.parseExcelFile(file, includePrev);
          if (result.skipped) {
            skipped += 1;
            (result.warnings || []).forEach((w) => logMsg(w, "warn"));
            results.push({ fileName: file.name, skipped: true, result });
            continue;
          }
          const nRec =
            (result.records?.length || 0) +
            (result.form13Records?.length || 0) +
            (result.corridors?.length || 0) +
            (result.cargo?.length || 0) +
            (result.attacks?.length || 0) +
            (result.vessels?.length || 0);
          totalRecords += nRec;
          logMsg(
            `  тип: ${result.fileType || "?"} · записів: ${nRec}` +
              (result.warnings?.length ? ` · попереджень: ${result.warnings.length}` : ""),
            "ok"
          );
          (result.warnings || []).slice(0, 8).forEach((w) => logMsg(`  ! ${w}`, "warn"));
          if ((result.warnings || []).length > 8) {
            logMsg(`  … ще ${result.warnings.length - 8} попереджень`, "warn");
          }
          results.push({ fileName: file.name, result });
        } catch (err) {
          console.error(err);
          logMsg(`  помилка: ${err?.message || err}`, "err");
        }
      }

      logMsg(`Підсумок перевірки: файлів=${files.length}, пропущено=${skipped}, записів≈${totalRecords}`);

      if (!save) {
        logMsg("Режим «лише перевірка» — дані на дашборд не записані.");
        return;
      }

      const sb = window.supabaseClient || window.sbClient;
      const configured = sb && typeof sb.hasValidCredentials === "function" && sb.hasValidCredentials();
      if (!configured) {
        logMsg("Supabase не налаштовано — запис у БД неможливий. Додайте SUPABASE_URL / SUPABASE_ANON_KEY.", "err");
        return;
      }
      if (typeof sb.saveParsedBatch !== "function") {
        logMsg("Метод saveParsedBatch відсутній у клієнті.", "err");
        return;
      }

      logMsg("Запис у Supabase (dim_* + fact_*)…");
      try {
        const summary = await sb.saveParsedBatch(results);
        (summary || []).forEach((s) => {
          if (s.error) logMsg(`  ${s.file}: ПОМИЛКА ${s.error}`, "err");
          else if (s.skipped) logMsg(`  ${s.file}: пропущено (${s.reason || s.type})`, "warn");
          else logMsg(`  ${s.file}: OK ${JSON.stringify(s)}`, "ok");
        });
        logMsg("Запис у Supabase завершено. Перезавантаження даних…", "ok");
        state.data = await window.DataPortDB.loadAllData();
        populateFilterControls();
        navigate(state.currentPage || "dashboard");
        logMsg("Дашборд оновлено з даних Supabase.", "ok");
      } catch (e) {
        logMsg(`Помилка запису в Supabase: ${e?.message || e}`, "err");
        logMsg("Перевірте: 1) schema.sql виконано 2) роль admin/editor 3) RLS write_editors", "warn");
        // still merge into session so user can inspect
        const merged = mergeSessionData(results);
        logMsg(
          `Тимчасово в сесії: вантажі=${merged.cargoAdded}, коридори=${merged.corridorAdded}, атаки=${merged.attacksAdded}`,
          "warn"
        );
        populateFilterControls();
        navigate(state.currentPage || "dashboard");
      }
    }

    previewBtn?.addEventListener("click", () => runParse(false));
    saveBtn?.addEventListener("click", () => runParse(true));
    $("reloadFromDbBtn")?.addEventListener("click", async () => {
      clearLog();
      logMsg("Завантаження з Supabase…");
      try {
        state.data = await window.DataPortDB.loadAllData();
        populateFilterControls();
        navigate(state.currentPage || "dashboard");
        logMsg("Дані з БД оновлено. source=" + (state.data?.source || "?"), "ok");
      } catch (e) {
        logMsg("Помилка: " + (e?.message || e), "err");
      }
    });
  }


  async function bootApp() {
    showApp();
    try {
      state.data = await window.DataPortDB.loadAllData();
    } catch (e) {
      console.error(e);
      state.data = {
        source: "demo",
        cargoView: (window.DEMO_DATA || {}).cargo || [],
        vessels: [], notes: [], operators: [],
        corridorsCargo: [], corridorsVessels: [], corridorsAttacks: [],
        shipCalls: [], cargoByBerth: []
      };
    }
    populateFilterControls();
    const periods = uniqueSorted((state.data.cargoView || []).map((r) => r.period));
    if (periods.length && !state.filters.period) {
      state.filters.period = periods[periods.length - 1];
      const sel = $("dashPeriod");
      if (sel) sel.value = state.filters.period;
    }
    navigate("dashboard");
  }

  function wireEvents() {
    $("skipSplashBtn")?.addEventListener("click", () => {
      if (window.DataPortDB.hasSession()) bootApp();
      else showAuth();
    });
    $("loginForm")?.addEventListener("submit", handleLogin);
    $("toggleLoginPwd")?.addEventListener("click", () => {
      const inp = $("accessPassword");
      if (!inp) return;
      inp.type = inp.type === "password" ? "text" : "password";
    });
    $("logoutBtn")?.addEventListener("click", handleLogout);
    $("openManualFromAuth")?.addEventListener("click", () => {
      showApp();
      navigate("manual");
    });
    $("backToAuthOrDashBtn")?.addEventListener("click", () => {
      if (window.DataPortDB.hasSession()) navigate("dashboard");
      else showAuth();
    });
    $$(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => navigate(btn.getAttribute("data-page")));
    });
    ["dashPeriod", "dashPort", "dashCluster", "dashDirection", "dashCargoGroup"].forEach((id) => {
      $(id)?.addEventListener("change", () => {
        readDashFilters();
        refreshDashboard();
      });
    });
    $("resetAllFiltersBtn")?.addEventListener("click", () => {
      state.filters = { period: "", port: "", cluster: "", direction: "", cargoGroup: "" };
      populateFilterControls();
      refreshDashboard();
    });
    $("reloadDbBtn")?.addEventListener("click", async () => {
      state.data = await window.DataPortDB.loadAllData();
      populateFilterControls();
      navigate(state.currentPage);
    });
    $("themeSelect")?.addEventListener("change", (e) => {
      document.body.className = e.target.value || "theme-light";
    });
    $$(".port-c-tile").forEach((tile) => {
      tile.addEventListener("click", () => {
        const map = {
          "CARGO-40HC": "dashboard", "SIM-23M": "import", "GRID-20DV": "matrix",
          "BERTH-40RF": "berths", "LANE-40GP": "corridors", "BULK-40HC": "dashboard",
          "INFO-GUARD": "corridors", "LOG-20OT": "reports", "CALL-20V": "berths"
        };
        const code = tile.querySelector(".c-code")?.textContent?.trim();
        const page = map[code] || "dashboard";
        if (window.DataPortDB.hasSession()) {
          bootApp().then(() => navigate(page));
        } else {
          alert("Спочатку увійдіть у систему (Supabase Auth).");
        }
      });
    });
    $("exportDashOpsXlsxBtn")?.addEventListener("click", () => {
      const rows = applyFilters().map((r) => ({
        Період: r.period, Порт: r.port_name, Оператор: r.operator_name,
        Напрямок: r.direction, "Вантаж (група)": r.group_level_1,
        "Обсяг, тис. т": r.volume, TEU: r.teu, Суднозаходи: r.vessels
      }));
      if (window.PortReportsJS?.exportRowsToXlsx) {
        window.PortReportsJS.exportRowsToXlsx(rows, "dataport_operators.xlsx", "Оператори");
      } else {
        alert("Модуль експорту не завантажений.");
      }
    });
    wireImport();
  }

  function init() {
    $$(".page").forEach((p) => {
      if (!p.classList.contains("active")) p.style.display = "none";
    });
    wireEvents();
    if (window.DataPortDB.hasSession()) {
      hideSplash();
      bootApp();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
