/**
 * DataPort v3.0 — Main application controller
 */
(function () {
  "use strict";

  // ---------- DB bridge ----------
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

  const state = {
    data: null,
    filteredCargo: [],
    charts: {},
    currentPage: "dashboard",
    periodMode: "single", // single | ytd | all
    trendMode: "directions", // directions | total_yoy
    opSort: { key: "volume", dir: "desc" },
    quickSearch: "",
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

  function showNotice(msg) {
    const box = $("globalNotice");
    if (!box) return;
    if (!msg) {
      box.style.display = "none";
      box.textContent = "";
    } else {
      box.textContent = msg;
      box.style.display = "";
    }
  }

  function exportCsvFallback(rows, filename) {
    if (!rows || !rows.length) {
      alert("Немає даних для експорту.");
      return;
    }
    const headers = Object.keys(rows[0]);
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = "\uFEFF" + [
      headers.map(esc).join(";"),
      ...rows.map((r) => headers.map((h) => esc(r[h])).join(";"))
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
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

  function matchesPeriodMode(rowPeriod, selectedPeriod) {
    if (state.periodMode === "all" || !selectedPeriod) return true;
    if (state.periodMode === "ytd") {
      const yr = selectedPeriod.slice(0, 4);
      return rowPeriod && rowPeriod.startsWith(yr + "-") && rowPeriod <= selectedPeriod;
    }
    return rowPeriod === selectedPeriod;
  }

  function applyFilters() {
    if (!state.data) return [];
    let rows = state.data.cargoView || [];
    const f = state.filters;
    rows = rows.filter((r) => matchesPeriodMode(r.period, f.period));
    if (f.port) rows = rows.filter((r) => r.port_name === f.port);
    if (f.cluster) rows = rows.filter((r) => r.cluster === f.cluster);
    if (f.direction) rows = rows.filter((r) => r.direction === f.direction);
    if (f.cargoGroup) rows = rows.filter((r) => r.group_level_1 === f.cargoGroup);
    if (state.crossFilters.operator) rows = rows.filter((r) => r.operator_name === state.crossFilters.operator);
    if (state.crossFilters.cargo) rows = rows.filter((r) => r.cargo_name === state.crossFilters.cargo);
    if (state.quickSearch) {
      const q = state.quickSearch.toLowerCase();
      rows = rows.filter((r) =>
        `${r.port_name} ${r.operator_name} ${r.cargo_name} ${r.cluster}`.toLowerCase().includes(q)
      );
    }
    state.filteredCargo = rows;
    return rows;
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
        const key = btn.getAttribute("data-clear-xf");
        state.crossFilters[key] = "";
        refreshDashboard();
      });
    });
  }

  function fillSelect(id, values, selected, allLabel = "Усі") {
    const el = $(id);
    if (!el) return;
    const prev = selected !== undefined ? selected : el.value;
    el.innerHTML =
      `<option value="">${escapeHtml(allLabel)}</option>` +
      values.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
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

    // Сторінка Причали
    const berthPeriods = uniqueSorted([
      ...(state.data?.cargoByBerth || []).map((r) => r.period),
      ...(state.data?.shipCalls || []).map((r) => r.period)
    ]);
    const berthPorts = uniqueSorted([
      ...(state.data?.cargoByBerth || []).map((r) => r.port_name),
      ...(state.data?.shipCalls || []).map((r) => r.port_name)
    ]);
    fillSelect("berthPeriod", berthPeriods, undefined, "Усі періоди");
    fillSelect("berthPort", berthPorts, undefined, "Усі порти");

    // Сторінка Матриця
    fillSelect("matPeriod", periods, state.filters.period, "Усі періоди");
    fillSelect("matUnit", uniqueSorted(cargo.map((r) => r.unit)), "тис. тонн", "Усі одиниці");

    // Сторінка Коридори
    const cor = state.data?.corridorsCargo || [];
    fillSelect("corCluster", uniqueSorted(cor.map((r) => r.cluster)), undefined, "Усі кластери");
    fillSelect("corPort", uniqueSorted(cor.map((r) => r.port_name)), undefined, "Усі порти");

    // Сторінка Звіти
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
    Object.values(state.charts).forEach((c) => {
      try { c.destroy(); } catch (_) {}
    });
    state.charts = {};
  }

  function renderKPIs(rows) {
    const volume = rows.reduce((s, r) => s + (Number(r.volume) || 0), 0);
    const prev = rows.reduce((s, r) => s + (Number(r.prev_year) || 0), 0);
    const teu = rows.reduce((s, r) => s + (Number(r.teu) || 0), 0);

    // Суднозаходи беремо з fact_port_vessels (Форма 25-вод) за тими ж фільтрами періоду/порту/кластера
    const pvRows = (state.data?.portVessels || []).filter((v) => {
      if (!matchesPeriodMode(v.period, state.filters.period)) return false;
      if (state.filters.port && v.port_name !== state.filters.port) return false;
      if (state.filters.cluster && v.cluster !== state.filters.cluster) return false;
      return true;
    });
    const vessels = pvRows.length
      ? pvRows.reduce((s, v) => s + (Number(v.vessels_count) || 0), 0)
      : rows.reduce((s, r) => s + (Number(r.vessels) || 0), 0);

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

    const badgeText =
      state.periodMode === "all"
        ? "Усі періоди"
        : state.periodMode === "ytd" && state.filters.period
          ? `YTD до ${state.filters.period}`
          : state.filters.period || "Усі періоди";
    setText("kpiPeriodBadge", badgeText);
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
            sel.value = sel.value === label ? "" : label;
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
        datasets: [{ label: "тис. т", data: cargoLabels.map((k) => byCargo[k]), backgroundColor: "#0284c7" }]
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        onClick: (_e, els) => {
          if (!els.length) return;
          const label = cargoLabels[els[0].index];
          state.crossFilters.cargo = state.crossFilters.cargo === label ? "" : label;
          refreshDashboard();
        }
      }
    });

    // Динаміка по періодах (ігноруємо звуження до одного місяця, щоб тренд завжди показував динаміку)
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
    const datasets = [
      {
        label: "Поточний рік, тис. т",
        data: periods.map((k) => byPeriod[k]),
        borderColor: "#0f4c81",
        backgroundColor: "rgba(15,76,129,0.14)",
        fill: true,
        tension: 0.35
      }
    ];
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
  }

  function renderOperatorsTable(rows) {
    const tbody = $("dashOperatorsBody");
    const tfoot = $("dashOperatorsFoot");
    if (!tbody) return;

    const byOp = {};
    rows.forEach((r) => {
      const k = r.operator_name || "—";
      if (!byOp[k]) {
        byOp[k] = {
          operator_name: k,
          port_name: r.port_name || "—",
          ownership_type: r.ownership_type || "—",
          volume: 0,
          prev_year: 0
        };
      }
      byOp[k].volume += Number(r.volume) || 0;
      byOp[k].prev_year += Number(r.prev_year) || 0;
    });

    const totalVol = Object.values(byOp).reduce((s, r) => s + r.volume, 0);
    const totalPrev = Object.values(byOp).reduce((s, r) => s + r.prev_year, 0);

    const list = Object.values(byOp).map((r) => ({
      ...r,
      yoy_pct: r.prev_year > 0 ? ((r.volume - r.prev_year) / r.prev_year) * 100 : null,
      share: totalVol > 0 ? (r.volume / totalVol) * 100 : 0
    }));

    const { key, dir } = state.opSort;
    list.sort((a, b) => {
      const va = a[key];
      const vb = b[key];
      if (typeof va === "number" || typeof vb === "number") {
        const na = va == null ? -Infinity : va;
        const nb = vb == null ? -Infinity : vb;
        return dir === "asc" ? na - nb : nb - na;
      }
      const cmp = String(va || "").localeCompare(String(vb || ""), "uk");
      return dir === "asc" ? cmp : -cmp;
    });

    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">Немає даних за обраним фільтром</td></tr>`;
    } else {
      tbody.innerHTML = list.map((r) => {
        const selected = state.crossFilters.operator === r.operator_name ? " is-selected" : "";
        const yoyCls = r.yoy_pct == null ? "" : r.yoy_pct >= 0 ? "delta-pos" : "delta-neg";
        const yoyTxt = r.yoy_pct == null ? "—" : `${r.yoy_pct >= 0 ? "+" : ""}${fmtNum(r.yoy_pct, 1)}%`;
        return `<tr class="clickable-row${selected}" data-op-name="${escapeHtml(r.operator_name)}">
          <td>${escapeHtml(r.operator_name)}</td>
          <td>${escapeHtml(r.port_name)}</td>
          <td>${escapeHtml(r.ownership_type)}</td>
          <td class="num">${fmtNum(r.volume)}</td>
          <td class="num">${fmtNum(r.prev_year)}</td>
          <td class="num ${yoyCls}">${yoyTxt}</td>
          <td class="num">${fmtNum(r.share, 1)}%</td>
        </tr>`;
      }).join("");

      tbody.querySelectorAll("tr[data-op-name]").forEach((tr) => {
        tr.addEventListener("click", () => {
          const name = tr.getAttribute("data-op-name");
          state.crossFilters.operator = state.crossFilters.operator === name ? "" : name;
          refreshDashboard();
        });
      });
    }

    if (tfoot) {
      const totYoy = totalPrev > 0 ? ((totalVol - totalPrev) / totalPrev) * 100 : null;
      tfoot.innerHTML = `<tr class="total-row">
        <td colspan="3">Разом (${list.length})</td>
        <td class="num">${fmtNum(totalVol)}</td>
        <td class="num">${fmtNum(totalPrev)}</td>
        <td class="num">${totYoy == null ? "—" : `${totYoy >= 0 ? "+" : ""}${fmtNum(totYoy, 1)}%`}</td>
        <td class="num">100.0%</td>
      </tr>`;
    }
  }

  function refreshDashboard() {
    renderCrossFilters();
    const rows = applyFilters();
    renderKPIs(rows);
    renderCharts(rows);
    renderOperatorsTable(rows);
    updateStatusBadge();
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
      if (!berths.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="empty-cell">Немає даних Форми 13. Завантажте файл 01.2026.xlsx… у розділі «Імпорт даних».</td></tr>`;
      } else {
        tbody.innerHTML = berths.slice(0, 500).map((r) => `<tr>
          <td>${escapeHtml(r.port_name)}</td>
          <td>${escapeHtml(r.berth_name || "—")}</td>
          <td>${escapeHtml(r.operator_name || "—")}</td>
          <td>${escapeHtml(r.cargo_name || "—")}</td>
          <td class="num">${fmtNum(r.volume)}</td>
        </tr>`).join("");
      }
    }

    const callsBody = $("shipCallsTableBody");
    if (callsBody) {
      if (!calls.length) {
        callsBody.innerHTML = `<tr><td colspan="5" class="empty-cell">Немає даних Форми 12 за обраним фільтром.</td></tr>`;
      } else {
        callsBody.innerHTML = calls.slice(0, 500).map((c) => `<tr>
          <td>${escapeHtml(c.arrival_ts ? String(c.arrival_ts).slice(0, 10) : c.period)}</td>
          <td>${escapeHtml(c.port_name)}</td>
          <td>${escapeHtml(c.ship_name || c.vessel_name || "—")}</td>
          <td>${escapeHtml(c.cargo_name || "—")}</td>
          <td class="num">${fmtNum(c.tonnage, 0)}</td>
        </tr>`).join("");
      }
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

    const latestAttack = [...attacks].sort((a, b) => String(b.event_date).localeCompare(String(a.event_date)))[0];
    setText(
      "corKpiAttacks",
      latestAttack ? `${latestAttack.objects_total ?? 0} / ${latestAttack.vessels_total ?? 0}` : "0 / 0"
    );
    setText("corKpiCasualties", `Постраждалих: ${latestAttack?.casualties_total ?? 0}`);

    const tbody = $("attacksTableBody");
    if (tbody) {
      if (!attacks.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">Дані журналу інцидентів відсутні.</td></tr>`;
      } else {
        tbody.innerHTML = [...attacks]
          .sort((a, b) => String(b.event_date).localeCompare(String(a.event_date)))
          .map((a) => `<tr>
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
  }

  function renderReports() {
    const period = $("repPeriod")?.value || "";
    const port = $("repPort")?.value || "";

    const rows = (state.data?.cargoView || []).filter((r) => {
      if (period && r.period !== period) return false;
      if (port && r.port_name !== port) return false;
      return true;
    });

    const byOp = {};
    rows.forEach((r) => {
      const k = r.operator_name || "—";
      if (!byOp[k]) byOp[k] = { operator_name: k, port_name: r.port_name || "—", ownership: r.ownership_type || "—", volume: 0 };
      byOp[k].volume += Number(r.volume) || 0;
    });

    const sorted = Object.values(byOp).filter((x) => x.volume > 0).sort((a, b) => b.volume - a.volume);
    const total = sorted.reduce((s, v) => s + v.volume, 0) || 1;
    const cr3 = (sorted.slice(0, 3).reduce((s, v) => s + v.volume, 0) / total) * 100;
    const cr5 = (sorted.slice(0, 5).reduce((s, v) => s + v.volume, 0) / total) * 100;
    const hhi = sorted.reduce((s, v) => s + Math.pow((v.volume / total) * 100, 2), 0);

    setText("repCr3", `${fmtNum(cr3, 1)}%`);
    setText("repCr5", `${fmtNum(cr5, 1)}%`);
    setText("repHhi", fmtNum(hhi, 0));
    setText("repOpsCount", String(sorted.length));
    let desc = "Низька концентрація (висока конкуренція)";
    if (hhi >= 2500) desc = "Висока концентрація ринку";
    else if (hhi >= 1500) desc = "Помірна концентрація ринку";
    setText("repHhiDesc", desc);

    const thead = $("reportThead");
    const tbody = $("reportTbody");
    const tfoot = $("reportTfoot");
    if (thead && tbody) {
      thead.innerHTML = `<tr><th>#</th><th>Оператор</th><th>Порт</th><th>Власність</th><th class="num">Обсяг, тис. т</th><th class="num">Частка, %</th><th class="num">Накоп., %</th></tr>`;
      let cum = 0;
      tbody.innerHTML = sorted.length
        ? sorted.map((r, i) => {
            const share = (r.volume / total) * 100;
            cum += share;
            return `<tr>
              <td>${i + 1}</td>
              <td>${escapeHtml(r.operator_name)}</td>
              <td>${escapeHtml(r.port_name)}</td>
              <td>${escapeHtml(r.ownership)}</td>
              <td class="num">${fmtNum(r.volume)}</td>
              <td class="num">${fmtNum(share, 2)}%</td>
              <td class="num">${fmtNum(cum, 1)}%</td>
            </tr>`;
          }).join("")
        : `<tr><td colspan="7" class="empty-cell">Немає даних для звіту</td></tr>`;
      if (tfoot) {
        tfoot.innerHTML = `<tr class="total-row"><td colspan="4">Разом</td><td class="num">${fmtNum(sorted.reduce((s, v) => s + v.volume, 0))}</td><td class="num">100.00%</td><td class="num">—</td></tr>`;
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
        ? notes.map((n) => `<tr>
            <td>${escapeHtml(n.period)}</td>
            <td>${escapeHtml(n.port_name)}</td>
            <td>${escapeHtml(n.operator_name)}</td>
            <td>${escapeHtml(n.reasons || "—")}</td>
            <td>${escapeHtml(n.actions || "—")}</td>
          </tr>`).join("")
        : `<tr><td colspan="5" class="empty-cell">Пояснення операторів відсутні</td></tr>`;
    }

    const opsBody = $("operatorsDictBody");
    if (opsBody) {
      opsBody.innerHTML = ops.length
        ? ops.map((o, i) => `<tr>
            <td>${o.id ?? i + 1}</td>
            <td>${escapeHtml(o.raw_name)}</td>
            <td>${escapeHtml(o.canonical_name)}</td>
            <td>${escapeHtml(o.port_name)}</td>
            <td>${escapeHtml(o.ownership_type)}</td>
          </tr>`).join("")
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
        ? list.map((p) => `<tr>
            <td>${escapeHtml(p.period)}</td>
            <td class="num">${p.count}</td>
            <td class="num">${fmtNum(p.vol)}</td>
          </tr>`).join("")
        : `<tr><td colspan="3" class="empty-cell">Періоди відсутні</td></tr>`;
    }
  }

  function renderMatrix() {
    const period = $("matPeriod")?.value || "";
    const unit = $("matUnit")?.value || "";
    const rowDim = $("matRowDim")?.value || "port_name";
    const colDim = $("matColDim")?.value || "direction";
    const heatmap = Boolean($("matHeatmapChk")?.checked);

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

    thead.innerHTML = `<tr><th>Вимір</th>${colKeys.map((c) => `<th class="num">${escapeHtml(c)}</th>`).join("")}${colDim === "none" ? "" : '<th class="num">Разом</th>'}</tr>`;
    const colTotals = colKeys.map(() => 0);
    let grand = 0;

    tbody.innerHTML = rowKeys.length
      ? rowKeys.map((rk) => {
          let rowSum = 0;
          const cells = colKeys.map((ck, i) => {
            const v = map[`${rk}||${ck}`] || 0;
            rowSum += v;
            colTotals[i] += v;
            const bg = heatmap && maxCell > 0 && v > 0
              ? ` style="background:rgba(14,165,233,${(0.08 + 0.32 * (v / maxCell)).toFixed(2)})"`
              : "";
            return `<td class="num"${bg}>${fmtNum(v)}</td>`;
          });
          grand += rowSum;
          return `<tr><td>${escapeHtml(rk)}</td>${cells.join("")}${colDim === "none" ? "" : `<td class="num"><strong>${fmtNum(rowSum)}</strong></td>`}</tr>`;
        }).join("")
      : `<tr><td colspan="${colKeys.length + 2}" class="empty-cell">Немає даних для побудови матриці</td></tr>`;

    if (tfoot) {
      tfoot.innerHTML = `<tr class="total-row"><td>Разом</td>${colTotals.map((v) => `<td class="num">${fmtNum(v)}</td>`).join("")}${colDim === "none" ? "" : `<td class="num">${fmtNum(grand)}</td>`}</tr>`;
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
      dashboard: "Зведений дашборд вантажообігу",
      berths: "Причали та суднозаходи",
      matrix: "Зведена матриця",
      corridors: "Морський коридор і безпека",
      reports: "Звіти та концентрація",
      import: "Імпорт даних (XLSX)",
      directories: "Довідники та примітки",
      manual: "Інструкція"
    };
    setText("activePageTitle", titles[state.currentPage] || "DataPort");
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
    const src = state.data.source === "supabase" ? "Supabase (online)" : "Демо / локальний режим";
    badge.textContent = src;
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
          const nRec =
            (result.records?.length || 0) +
            (result.form13Records?.length || 0) +
            (result.corridors?.cargo?.length || 0) +
            (result.corridors?.vessels?.length || 0) +
            (result.corridors?.attacks?.length || 0) +
            (result.vessels?.length || 0);
          totalRecords += nRec;
          logMsg(
            `  тип: ${result.fileType || "?"} · записів: ${nRec}` +
              (result.warnings?.length ? ` · попереджень: ${result.warnings.length}` : ""),
            "ok"
          );
          (result.warnings || []).slice(0, 6).forEach((w) => logMsg(`  ! ${w}`, "warn"));
          results.push({ fileName: file.name, result });
        } catch (err) {
          console.error(err);
          logMsg(`  помилка: ${err?.message || err}`, "err");
        }
      }

      logMsg(`Підсумок перевірки: файлів=${files.length}, пропущено=${skipped}, записів≈${totalRecords}`);

      if (!save) {
        logMsg("Режим «лише перевірка» — у базу даних нічого не записано.");
        return;
      }

      const sb = window.supabaseClient || window.sbClient;
      if (!sb?.hasValidCredentials?.()) {
        logMsg("Supabase не налаштовано — запис у БД неможливий.", "err");
        return;
      }

      logMsg("Запис у Supabase (dim_* + fact_* + Форми 12/13)…");
      try {
        await sb.saveParsedBatch(results, (msg, kind) => logMsg(msg, kind));
        logMsg("Запис у Supabase завершено. Оновлення дашборду…", "ok");
        state.data = await window.DataPortDB.loadAllData();
        populateFilterControls();
        navigate(state.currentPage || "dashboard");
        logMsg("Готово! Усі дані оновлено з Supabase.", "ok");
      } catch (e) {
        logMsg(`Помилка запису в Supabase: ${e?.message || e}`, "err");
        logMsg("Перевірте: 1) dataport.sql виконано 2) користувач має роль admin/editor у app_metadata", "warn");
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
        logMsg("Дані з БД оновлено. Джерело: " + (state.data?.source || "?"), "ok");
      } catch (e) {
        logMsg("Помилка: " + (e?.message || e), "err");
      }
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
        source: "demo",
        cargoView: (window.DEMO_DATA || {}).cargo || [],
        portVessels: [], notes: [], operators: [],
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
      const matSel = $("matPeriod");
      if (matSel) matSel.value = state.filters.period;
      const repSel = $("repPeriod");
      if (repSel) repSel.value = state.filters.period;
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
      if (inp) inp.type = inp.type === "password" ? "text" : "password";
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

    $$(".preset-chip[data-period-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $$(".preset-chip[data-period-mode]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.periodMode = btn.getAttribute("data-period-mode") || "single";
        refreshDashboard();
      });
    });

    $$(".mini-tab[data-trend-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $$(".mini-tab[data-trend-mode]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.trendMode = btn.getAttribute("data-trend-mode") || "directions";
        renderCharts(applyFilters());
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

    ["matPeriod", "matUnit", "matRowDim", "matColDim", "matMetric", "matHeatmapChk"].forEach((id) => {
      $(id)?.addEventListener("change", renderMatrix);
    });

    ["corCluster", "corPort", "corMetric"].forEach((id) => {
      $(id)?.addEventListener("change", renderCorridors);
    });

    ["repPeriod", "repPort", "repType"].forEach((id) => {
      $(id)?.addEventListener("change", renderReports);
    });

    $$(".subtab-btn[data-subtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-subtab");
        $$(".subtab-btn").forEach((b) => b.classList.toggle("active", b === btn));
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

    $("themeSelect")?.addEventListener("change", (e) => {
      document.body.className = e.target.value || "theme-light";
    });

    $("exportDashOpsXlsxBtn")?.addEventListener("click", () => {
      const rows = applyFilters().map((r) => ({
        Період: r.period, Порт: r.port_name, Оператор: r.operator_name,
        Напрямок: r.direction, "Вантаж (група)": r.group_level_1,
        "Обсяг, тис. т": r.volume, TEU: r.teu
      }));
      exportCsvFallback(rows, "dataport_operators.csv");
    });

    $("exportMatrixXlsxBtn")?.addEventListener("click", () => {
      const tbl = $("matrixTable");
      if (!tbl) return;
      const rows = [];
      const headers = Array.from(tbl.querySelectorAll("thead th")).map((th) => th.textContent.trim());
      tbl.querySelectorAll("tbody tr").forEach((tr) => {
        const obj = {};
        Array.from(tr.querySelectorAll("td")).forEach((td, i) => {
          obj[headers[i] || `col_${i}`] = td.textContent.trim();
        });
        rows.push(obj);
      });
      exportCsvFallback(rows, "dataport_matrix.csv");
    });
    $("exportMatrixPdfBtn")?.addEventListener("click", () => window.print());

    $("downloadReportXlsxBtn")?.addEventListener("click", () => {
      const tbl = $("reportTable");
      if (!tbl) return;
      const rows = [];
      const headers = Array.from(tbl.querySelectorAll("thead th")).map((th) => th.textContent.trim());
      tbl.querySelectorAll("tbody tr").forEach((tr) => {
        const obj = {};
        Array.from(tr.querySelectorAll("td")).forEach((td, i) => {
          obj[headers[i] || `col_${i}`] = td.textContent.trim();
        });
        rows.push(obj);
      });
      exportCsvFallback(rows, "dataport_concentration_report.csv");
    });
    $("downloadReportPdfBtn")?.addEventListener("click", () => window.print());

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
    } else {
      showAuth();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();