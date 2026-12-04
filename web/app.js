
(function earlySplashGuard() {
  function dismissNow() {
    var el = document.getElementById("splashScreen");
    if (el) {
      el.classList.add("hidden");
      el.style.display = "none";
      el.setAttribute("aria-hidden", "true");
    }
  }
  document.addEventListener("click", function (ev) {
    if (ev.target && ev.target.closest && ev.target.closest("#skipSplashBtn")) {
      dismissNow();
    }
  });
  setTimeout(dismissNow, 600);
})();

// DataPort BI — Аналітичний рушій, крос-фільтрація, візуалізація та ETL
(function () {
  const DB = window.DataPortDB || {};

  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, ch => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]
    ));
  }

  const PAGE_TITLES = {
    dashboard: "Виконавчий дашборд вантажообігу",
    berths: "Аналітика причалів та суднозаходів (Форми 12 та 13)",
    matrix: "OLAP-конструктор зведених матриць",
    corridors: "Морські коридори та безпека судноплавства",
    reports: "Аудит ринку, концентрація CR3 / CR5 / HHI",
    import: "ETL-завантаження та верифікація Excel",
    directories: "Довідники NSI та керування періодами",
    manual: "Регламент роботи та архітектура системи"
  };

  const state = {
    source: "none",
    cargoView: [],
    vessels: [],
    notes: [],
    operators: [],
    corridorsCargo: [],
    corridorsVessels: [],
    corridorsAttacks: [],
    shipCalls: [],
    cargoByBerth: [],
    pendingPage: null,
    bi: {
      periodMode: "single",
      trendMode: "directions",
      quickSearch: "",
      cross: {
        port_name: "",
        cargo_name: "",
        ownership_type: "",
        operator_name: ""
      },
      opSort: { field: "volume", dir: "desc" }
    },
    lastDashOps: [],
    lastMatrixRows: [],
    lastMatrixHeaders: [],
    lastReportRows: [],
    lastReportHeaders: []
  };

  const charts = {};

  function setText(id, txt) {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  }

  function fmt2(n) {
    const x = Number(n || 0);
    return x.toLocaleString("uk-UA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtInt(n) {
    return Math.round(Number(n || 0)).toLocaleString("uk-UA");
  }

  function normalizeBerthRows(rows) {
    return (rows || []).map(r => {
      const yr = r.report_year ?? "";
      const mo = r.report_month ? String(r.report_month).padStart(2, "0") : "";
      const periodStr = r.period_str || (yr && mo ? `${yr}-${mo}` : String(r.report_date || ""));
      return {
        ...r,
        period_str: periodStr,
        port_name: r.port_name || r.port || "—",
        berth_name: r.berth_name || r.berth || "—",
        operator_name: r.operator_name || r.operator || "—",
        cargo_name: r.cargo_name || r.cargo_type || r.cargo || "—",
        volume: Number(r.volume ?? r.tonnage ?? 0) || 0,
        unit: r.unit || "тис. тонн"
      };
    });
  }

  function normalizeShipCallRows(rows) {
    return (rows || []).map(r => {
      const rawDate = r.arrival_ts || r.report_month || r.call_date || r.report_date || "";
      const dateShort = String(rawDate).slice(0, 10) || "—";
      const shipLabel = [r.ship_name, r.flag ? `(${r.flag})` : ""].filter(Boolean).join(" ") || r.vessel_name || r.flag || "—";
      const cargoLabel = r.cargo_name || r.cargo_type || r.cargo || r.purpose || "—";
      const tonsVal = Number(r.cargo_qty ?? r.cargo_tons ?? r.cargo_volume ?? r.tonnage ?? r.volume ?? 0) || 0;
      return {
        ...r,
        period_str: r.period_str || dateShort,
        call_date: dateShort,
        port_name: r.port_name || r.port || "—",
        vessel_name: shipLabel,
        cargo_name: cargoLabel,
        tonnage: tonsVal
      };
    });
  }

  function fmtDelta(cur, prev) {
    if (!prev || prev <= 0) return { text: "—", cls: "delta-neutral" };
    const pct = ((cur / prev) - 1) * 100;
    const sign = pct >= 0 ? "+" : "";
    const cls = pct > 0.05 ? "delta-pos" : (pct < -0.05 ? "delta-neg" : "delta-neutral");
    return { text: `${sign}${pct.toFixed(1)}%`, cls };
  }

  // Показуємо екран входу зі сценою, поки користувач явно не увійде в поточній сесії
  function isAuthed() {
    if (sessionStorage.getItem("dataport_session_active") === "1") {
      return typeof DB.isSupabaseConfigured === "function"
        ? (!DB.isSupabaseConfigured() || (typeof DB.hasSession === "function" && DB.hasSession()))
        : true;
    }
    return false;
  }

  function hideSplash() {
    const sp = document.getElementById("splashScreen");
    if (sp) sp.classList.add("is-hidden");
  }

  function navigateToPage(targetPage) {
    if (!targetPage) return;
    const navBtn = document.querySelector(`.nav-btn[data-page="${targetPage}"]`);
    if (navBtn) {
      navBtn.click();
      return;
    }
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
    const pageEl = document.getElementById(`page-${targetPage}`);
    if (pageEl) {
      pageEl.classList.add("active");
      setText("activePageTitle", PAGE_TITLES[targetPage] || "DataPort BI");
    }
  }

  function showAuth(errText = "") {
    sessionStorage.removeItem("dataport_session_active");
    const shell = document.getElementById("appShell");
    const gate = document.getElementById("authGate");
    if (shell) shell.classList.remove("visible");
    if (gate) gate.style.display = "flex";

    const errEl = document.getElementById("authError");
    if (errEl) {
      if (errText) {
        errEl.textContent = errText;
        errEl.style.display = "block";
      } else {
        errEl.textContent = "";
        errEl.style.display = "none";
      }
    }
  }

  async function showApp() {
    sessionStorage.setItem("dataport_session_active", "1");
    const gate = document.getElementById("authGate");
    const shell = document.getElementById("appShell");
    if (gate) gate.style.display = "none";
    if (shell) shell.classList.add("visible");

    await refreshAllData();
    if (state.pendingPage) {
      const target = state.pendingPage;
      state.pendingPage = null;
      navigateToPage(target);
    }
  }

  function showNotice(msg) {
    const el = document.getElementById("globalNotice");
    if (!el) return;
    el.textContent = msg;
    el.style.display = msg ? "block" : "none";
  }

  function toggleCrossFilter(key, value) {
    if (!value) return;
    state.bi.cross[key] = state.bi.cross[key] === value ? "" : value;
    renderCrossFilterChips();
    renderDashboard();
  }

  function renderCrossFilterChips() {
    const container = document.getElementById("activeCrossFilters");
    if (!container) return;
    const labels = {
      port_name: "Порт",
      cargo_name: "Вантаж",
      ownership_type: "Власність",
      operator_name: "Оператор"
    };
    const chips = [];
    for (const [k, val] of Object.entries(state.bi.cross)) {
      if (val) {
        chips.push(`
          <span class="xf-chip" data-xf-key="${esc(k)}">
            <b>${esc(labels[k] || k)}:</b> ${esc(val)}
            <button type="button" aria-label="Зняти фільтр">×</button>
          </span>
        `);
      }
    }
    if (state.bi.quickSearch) {
      chips.push(`
        <span class="xf-chip" data-xf-key="__search">
          <b>Пошук:</b> "${esc(state.bi.quickSearch)}"
          <button type="button" aria-label="Очистити пошук">×</button>
        </span>
      `);
    }
    container.innerHTML = chips.join("");
    container.querySelectorAll(".xf-chip").forEach(chip => {
      chip.addEventListener("click", () => {
        const k = chip.dataset.xfKey;
        if (k === "__search") {
          state.bi.quickSearch = "";
          const inp = document.getElementById("globalQuickSearch");
          if (inp) inp.value = "";
        } else {
          state.bi.cross[k] = "";
        }
        renderCrossFilterChips();
        renderDashboard();
      });
    });
  }

  function resetAllFilters() {
    state.bi.cross = { port_name: "", cargo_name: "", ownership_type: "", operator_name: "" };
    state.bi.quickSearch = "";
    state.bi.periodMode = "single";
    const inp = document.getElementById("globalQuickSearch");
    if (inp) inp.value = "";
    ["dashCluster", "dashPort", "dashDirection", "dashCargoGroup"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    document.querySelectorAll(".preset-chip").forEach(b => {
      b.classList.toggle("active", b.dataset.periodMode === "single");
    });
    renderCrossFilterChips();
    renderDashboard();
  }

  async function refreshAllData() {
    try {
      const data = typeof DB.loadAllData === "function" ? await DB.loadAllData() : { source: "none" };
      state.source = data.source || "none";
      state.cargoView = data.cargoView || [];
      state.vessels = data.vessels || [];
      state.notes = data.notes || [];
      state.operators = data.operators || [];
      state.corridorsCargo = data.corridorsCargo || [];
      state.corridorsVessels = data.corridorsVessels || [];
      state.corridorsAttacks = data.corridorsAttacks || [];
      state.shipCalls = normalizeShipCallRows(data.shipCalls || []);
      state.cargoByBerth = normalizeBerthRows(data.cargoByBerth || []);

      const badge = document.getElementById("dbStatusBadge");
      if (badge) {
        if (data.source === "supabase") {
          const u = typeof DB.getUser === "function" ? DB.getUser() : null;
          badge.textContent = `🟢 Live Supabase · ${u ? u.email : "Аналітик"}`;
          showNotice("");
        } else {
          badge.textContent = "🟡 Демо-модель (налаштуйте config.js)";
          showNotice("Активний демонстраційний набір даних. Для роботи з реальною базою вкажіть ключі у config.js.");
        }
      }

      populateDashboardFilters();
      renderCrossFilterChips();
      renderDashboard();
      populateBerthsFilters();
      renderBerthsAndCalls();
      populateMatrixFilters();
      renderMatrix();
      populateCorridorsFilters();
      renderCorridors();
      populateReportsFilters();
      renderReport();
      renderDirectories();
    } catch (err) {
      if (/Сесія завершена/.test(err.message)) {
        showAuth(err.message);
        return;
      }
      showNotice(`Помилка синхронізації даних: ${err.message}`);
    }
  }

  function renderChart(key, canvasId, config) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === "undefined") return;
    if (charts[key]) charts[key].destroy();
    charts[key] = new Chart(canvas.getContext("2d"), config);
  }

  function matchesPeriodMode(rowPeriod, selectedPeriod) {
    if (state.bi.periodMode === "all" || !selectedPeriod) return true;
    if (state.bi.periodMode === "single") return rowPeriod === selectedPeriod;
    const selYear = String(selectedPeriod).slice(0, 4);
    return String(rowPeriod).startsWith(selYear) && String(rowPeriod) <= String(selectedPeriod);
  }

  function populateDashboardFilters() {
    const periods = [...new Set(state.cargoView.map(r => r.period_str).filter(Boolean))].sort().reverse();
    const clusters = [...new Set(state.cargoView.map(r => r.cluster).filter(Boolean))].sort();
    const ports = [...new Set(state.cargoView.map(r => r.port_name).filter(Boolean))].sort();
    const dirs = [...new Set(state.cargoView.map(r => r.direction).filter(Boolean))].sort();
    const groups = [...new Set(state.cargoView.map(r => r.group_level_1).filter(Boolean))].sort();

    const pSel = document.getElementById("dashPeriod");
    if (pSel) {
      const prevP = pSel.value;
      pSel.innerHTML = periods.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
      if (periods.includes(prevP)) pSel.value = prevP;
    }

    const fillSel = (id, defLabel, items) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = `<option value="">${esc(defLabel)}</option>` + items.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join("");
    };
    fillSel("dashCluster", "Усі кластери", clusters);
    fillSel("dashPort", "Усі порти", ports);
    fillSel("dashDirection", "Усі напрямки", dirs);
    fillSel("dashCargoGroup", "Усі групи вантажів", groups);
  }

  function renderDashboard() {
    const period = document.getElementById("dashPeriod")?.value || "";
    const cluster = document.getElementById("dashCluster")?.value || "";
    const port = document.getElementById("dashPort")?.value || "";
    const dir = document.getElementById("dashDirection")?.value || "";
    const cargoGroup = document.getElementById("dashCargoGroup")?.value || "";
    const q = state.bi.quickSearch.trim().toLowerCase();
    const xf = state.bi.cross;

    const modeNames = { single: "Обраний місяць", ytd: "YTD (накопичувально)", all: "Весь період" };
    setText("kpiPeriodBadge", modeNames[state.bi.periodMode] || "Місяць");

    const matchDimensions = (r, skipKey = "") => {
      if (cluster && r.cluster !== cluster) return false;
      if (port && r.port_name !== port) return false;
      if (dir && r.direction !== dir) return false;
      if (cargoGroup && r.group_level_1 !== cargoGroup) return false;
      if (skipKey !== "port_name" && xf.port_name && r.port_name !== xf.port_name) return false;
      if (skipKey !== "cargo_name" && xf.cargo_name && r.cargo_name !== xf.cargo_name) return false;
      if (skipKey !== "ownership_type" && xf.ownership_type && (r.ownership_type || "Не визначено") !== xf.ownership_type) return false;
      if (skipKey !== "operator_name" && xf.operator_name && r.operator_name !== xf.operator_name) return false;
      if (q) {
        const hay = `${r.port_name || ""} ${r.operator_name || ""} ${r.cargo_name || ""} ${r.cluster || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    };

    const tonsRows = state.cargoView.filter(r =>
      r.unit === "тис. тонн" &&
      matchesPeriodMode(r.period_str, period) &&
      matchDimensions(r)
    );

    const teuRows = state.cargoView.filter(r =>
      r.unit === "TEU" &&
      matchesPeriodMode(r.period_str, period) &&
      matchDimensions(r)
    );

    const vRows = state.vessels.filter(v =>
      matchesPeriodMode(v.period_str, period) &&
      (!cluster || v.cluster === cluster) &&
      (!port || v.port_name === port) &&
      (!xf.port_name || v.port_name === xf.port_name)
    );

    const totVol = tonsRows.reduce((s, r) => s + Number(r.volume || 0), 0);
    const prevY = tonsRows.reduce((s, r) => s + Number(r.volume_prev_year || 0), 0);
    const prevM = tonsRows.reduce((s, r) => s + Number(r.volume_prev_month || 0), 0);
    const totVessels = vRows.reduce((s, v) => s + Number(v.vessels_count || 0), 0);
    const avgBatch = totVessels > 0 ? totVol / totVessels : 0;
    const expVol = tonsRows.filter(r => r.direction === "Експорт").reduce((s, r) => s + Number(r.volume || 0), 0);
    const expShare = totVol > 0 ? (expVol / totVol) * 100 : 0;
    const totTeu = teuRows.reduce((s, r) => s + Number(r.volume || 0), 0);

    setText("kpiVolume", fmt2(totVol));
    const deltaParts = [];
    if (prevY > 0) deltaParts.push(`${(((totVol / prevY) - 1) * 100) >= 0 ? "▲ +" : "▼ "}${(((totVol / prevY) - 1) * 100).toFixed(1)}% YoY`);
    if (prevM > 0 && state.bi.periodMode === "single") deltaParts.push(`${(((totVol / prevM) - 1) * 100) >= 0 ? "▲ +" : "▼ "}${(((totVol / prevM) - 1) * 100).toFixed(1)}% MoM`);
    setText("kpiYoyMom", deltaParts.length ? deltaParts.join(" · ") : "Базис порівняння відсутній");

    setText("kpiVessels", fmtInt(totVessels));
    setText("kpiAvgBatch", `${fmt2(avgBatch)} тис. т`);
    setText("kpiExportShare", `${expShare.toFixed(1)}%`);
    setText("kpiExportVol", `${fmt2(expVol)} тис. т`);
    setText("kpiTeu", fmtInt(totTeu));

    const opMap = new Map();
    for (const r of tonsRows) {
      const key = `${r.operator_name}||${r.port_name}`;
      if (!opMap.has(key)) {
        opMap.set(key, {
          operator_name: r.operator_name || "Не визначено",
          port_name: r.port_name || "—",
          ownership_type: r.ownership_type || "Не визначено",
          volume: 0,
          prev_year: 0
        });
      }
      const item = opMap.get(key);
      item.volume += Number(r.volume || 0);
      item.prev_year += Number(r.volume_prev_year || 0);
    }
    const opList = [...opMap.values()].map(o => ({
      ...o,
      yoy_pct: o.prev_year > 0 ? ((o.volume / o.prev_year) - 1) * 100 : null,
      share: totVol > 0 ? (o.volume / totVol) * 100 : 0
    }));

    const activeOpsCount = new Set(opList.filter(o => o.volume > 0).map(o => o.operator_name)).size;
    const leader = [...opList].sort((a, b) => b.volume - a.volume)[0];
    setText("kpiActiveOps", fmtInt(activeOpsCount));
    setText("kpiTopOpShare", leader ? `Лідер: ${leader.operator_name} (${leader.share.toFixed(1)}%)` : "Лідер: —");

    const portsBaseRows = state.cargoView.filter(r =>
      r.unit === "тис. тонн" &&
      matchesPeriodMode(r.period_str, period) &&
      matchDimensions(r, "port_name")
    );
    const ports = [...new Set(portsBaseRows.map(r => r.port_name))].sort((a, b) => {
      const sumA = portsBaseRows.filter(r => r.port_name === a).reduce((s, r) => s + Number(r.volume || 0), 0);
      const sumB = portsBaseRows.filter(r => r.port_name === b).reduce((s, r) => s + Number(r.volume || 0), 0);
      return sumB - sumA;
    });
    const dirs = ["Експорт", "Імпорт", "Транзит", "Внутрішнє сполучення"];
    const dirPalette = {
      "Експорт": "#0f4c81",
      "Імпорт": "#0ea5e9",
      "Транзит": "#f59e0b",
      "Внутрішнє сполучення": "#64748b"
    };

    renderChart("portsBar", "chartPortsBar", {
      type: "bar",
      data: {
        labels: ports,
        datasets: dirs.map(d => ({
          label: d,
          data: ports.map(p => portsBaseRows.filter(r => r.port_name === p && r.direction === d).reduce((s, r) => s + Number(r.volume || 0), 0)),
          backgroundColor: ports.map(p => (!xf.port_name || xf.port_name === p) ? dirPalette[d] : `${dirPalette[d]}40`),
          borderRadius: 4
        }))
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_, elements) => {
          if (elements && elements.length) {
            toggleCrossFilter("port_name", ports[elements[0].index]);
          }
        },
        plugins: { tooltip: { mode: "index", intersect: false } },
        scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } }
      }
    });

    const cargoBaseRows = state.cargoView.filter(r =>
      r.unit === "тис. тонн" &&
      matchesPeriodMode(r.period_str, period) &&
      matchDimensions(r, "cargo_name")
    );
    const cargoMap = new Map();
    for (const r of cargoBaseRows) {
      const cname = r.cargo_name || "Інші вантажі";
      cargoMap.set(cname, (cargoMap.get(cname) || 0) + Number(r.volume || 0));
    }
    const topCargos = [...cargoMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
    renderChart("cargoMix", "chartCargoMix", {
      type: "bar",
      data: {
        labels: topCargos.map(c => c[0]),
        datasets: [{
          label: "Обсяг, тис. т",
          data: topCargos.map(c => c[1]),
          backgroundColor: topCargos.map(c => (!xf.cargo_name || xf.cargo_name === c[0]) ? "#0284c7" : "#0284c740"),
          borderRadius: 4
        }]
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_, elements) => {
          if (elements && elements.length) {
            toggleCrossFilter("cargo_name", topCargos[elements[0].index][0]);
          }
        },
        plugins: { legend: { display: false } },
        scales: { x: { beginAtZero: true } }
      }
    });

    const trendRows = state.cargoView.filter(r => r.unit === "тис. тонн" && matchDimensions(r));
    const trendPeriods = [...new Set(trendRows.map(r => r.period_str))].sort();
    const trendDatasets = state.bi.trendMode === "total_yoy"
      ? [
          {
            label: "Фактичний обсяг, тис. т",
            data: trendPeriods.map(p => trendRows.filter(r => r.period_str === p).reduce((s, r) => s + Number(r.volume || 0), 0)),
            borderColor: "#0f4c81",
            backgroundColor: "rgba(15, 76, 129, 0.14)",
            fill: true,
            tension: 0.28
          },
          {
            label: "Аналогічний період мин. року",
            data: trendPeriods.map(p => trendRows.filter(r => r.period_str === p).reduce((s, r) => s + Number(r.volume_prev_year || 0), 0)),
            borderColor: "#94a3b8",
            borderDash: [5, 5],
            fill: false,
            tension: 0.28
          }
        ]
      : dirs.map(d => ({
          label: d,
          data: trendPeriods.map(p => trendRows.filter(r => r.period_str === p && r.direction === d).reduce((s, r) => s + Number(r.volume || 0), 0)),
          borderColor: dirPalette[d],
          backgroundColor: dirPalette[d],
          tension: 0.25
        }));

    renderChart("monthlyTrend", "chartMonthlyTrend", {
      type: "line",
      data: { labels: trendPeriods, datasets: trendDatasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_, elements) => {
          if (elements && elements.length) {
            const clickedPeriod = trendPeriods[elements[0].index];
            const pSel = document.getElementById("dashPeriod");
            if (clickedPeriod && pSel) {
              pSel.value = clickedPeriod;
              state.bi.periodMode = "single";
              document.querySelectorAll(".preset-chip").forEach(b => b.classList.toggle("active", b.dataset.periodMode === "single"));
              renderDashboard();
            }
          }
        }
      }
    });

    const ownBaseRows = state.cargoView.filter(r =>
      r.unit === "тис. тонн" &&
      matchesPeriodMode(r.period_str, period) &&
      matchDimensions(r, "ownership_type")
    );
    const ownTypes = [...new Set(ownBaseRows.map(r => r.ownership_type || "Не визначено"))];
    const ownColors = ["#0f4c81", "#0ea5e9", "#10b981", "#94a3b8", "#f59e0b"];
    renderChart("ownership", "chartOwnershipDoughnut", {
      type: "doughnut",
      data: {
        labels: ownTypes,
        datasets: [{
          data: ownTypes.map(ot => ownBaseRows.filter(r => (r.ownership_type || "Не визначено") === ot).reduce((s, r) => s + Number(r.volume || 0), 0)),
          backgroundColor: ownTypes.map((ot, i) => (!xf.ownership_type || xf.ownership_type === ot) ? ownColors[i % ownColors.length] : `${ownColors[i % ownColors.length]}40`)
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "62%",
        onClick: (_, elements) => {
          if (elements && elements.length) {
            toggleCrossFilter("ownership_type", ownTypes[elements[0].index]);
          }
        }
      }
    });

    const { field, dir: sortDir } = state.bi.opSort;
    const mult = sortDir === "asc" ? 1 : -1;
    opList.sort((a, b) => {
      const av = a[field] ?? -Infinity;
      const bv = b[field] ?? -Infinity;
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * mult;
      return String(av).localeCompare(String(bv), "uk") * mult;
    });

    state.lastDashOps = opList;
    const maxShare = opList.length ? Math.max(...opList.map(o => o.share)) : 100;

    const opsBody = document.getElementById("dashOperatorsBody");
    if (opsBody) {
      opsBody.innerHTML = opList.map(o => {
        const d = fmtDelta(o.volume, o.prev_year);
        const isSelected = xf.operator_name === o.operator_name;
        const barW = maxShare > 0 ? Math.min(100, (o.share / maxShare) * 100) : 0;
        return `
          <tr class="clickable-row ${isSelected ? "is-selected" : ""}" data-op-name="${esc(o.operator_name)}">
            <td><strong>${esc(o.operator_name)}</strong></td>
            <td>${esc(o.port_name)}</td>
            <td><span class="pill-tag">${esc(o.ownership_type)}</span></td>
            <td class="num tabular-nums">${fmt2(o.volume)}</td>
            <td class="num tabular-nums">${fmt2(o.prev_year)}</td>
            <td class="num tabular-nums"><span class="${d.cls}">${d.text}</span></td>
            <td class="num tabular-nums">
              <div class="bar-cell">
                <span>${o.share.toFixed(1)}%</span>
                <div class="mini-bar-track"><div class="mini-bar-fill" style="width:${barW.toFixed(1)}%"></div></div>
              </div>
            </td>
          </tr>
        `;
      }).join("");

      opsBody.querySelectorAll("tr").forEach(tr => {
        tr.addEventListener("click", () => toggleCrossFilter("operator_name", tr.dataset.opName));
      });
    }

    const totDelta = fmtDelta(totVol, prevY);
    const opsFoot = document.getElementById("dashOperatorsFoot");
    if (opsFoot) {
      opsFoot.innerHTML = `
        <tr class="total-row">
          <td colspan="3">Разом по зрізу (${opList.length} позицій)</td>
          <td class="num tabular-nums">${fmt2(totVol)}</td>
          <td class="num tabular-nums">${fmt2(prevY)}</td>
          <td class="num tabular-nums"><span class="${totDelta.cls}">${totDelta.text}</span></td>
          <td class="num tabular-nums">100.0%</td>
        </tr>
      `;
    }
  }

  function populateBerthsFilters() {
    const allPeriods = [...new Set([
      ...state.cargoByBerth.map(r => r.period_str || r.report_date),
      ...state.shipCalls.map(r => r.period_str || r.call_date || r.report_date)
    ].filter(Boolean))].sort().reverse();

    const allPorts = [...new Set([
      ...state.cargoByBerth.map(r => r.port_name),
      ...state.shipCalls.map(r => r.port_name)
    ].filter(Boolean))].sort();

    const allCargos = [...new Set([
      ...state.cargoByBerth.map(r => r.cargo_name),
      ...state.shipCalls.map(r => r.cargo_name)
    ].filter(Boolean))].sort();

    const fill = (id, defLabel, arr) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = `<option value="">${esc(defLabel)}</option>` + arr.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join("");
    };
    fill("berthPeriod", "Усі періоди", allPeriods);
    fill("berthPort", "Усі порти", allPorts);
    fill("berthCargo", "Усі вантажі", allCargos);
  }

  function renderBerthsAndCalls() {
    const period = document.getElementById("berthPeriod")?.value || "";
    const port = document.getElementById("berthPort")?.value || "";
    const cargo = document.getElementById("berthCargo")?.value || "";

    const bRows = state.cargoByBerth.filter(r =>
      (!period || (r.period_str || r.report_date) === period) &&
      (!port || r.port_name === port) &&
      (!cargo || r.cargo_name === cargo)
    );

    const sRows = state.shipCalls.filter(r =>
      (!period || (r.period_str || r.call_date || r.report_date) === period) &&
      (!port || r.port_name === port) &&
      (!cargo || r.cargo_name === cargo)
    );

    const totBerthTons = bRows.reduce((s, r) => s + Number(r.volume || r.tonnage || 0), 0);
    const uniqueBerths = new Set(bRows.map(r => `${r.port_name}::${r.berth_name || r.berth || "—"}`)).size;
    const totalCalls = sRows.reduce((s, r) => s + Number(r.calls_count || r.vessels_count || 1), 0);
    const avgPerBerth = uniqueBerths > 0 ? totBerthTons / uniqueBerths : 0;

    setText("berthKpiTonnage", fmt2(totBerthTons));
    setText("berthKpiCount", fmtInt(uniqueBerths));
    setText("berthKpiCalls", fmtInt(totalCalls));
    setText("berthKpiAvgPerBerth", `${fmt2(avgPerBerth)} тис. т`);

    const bAgg = new Map();
    for (const r of bRows) {
      const label = `${r.port_name || "Порт"} · Причал ${r.berth_name || r.berth || "—"}`;
      bAgg.set(label, (bAgg.get(label) || 0) + Number(r.volume || r.tonnage || 0));
    }
    const topBerths = [...bAgg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);
    renderChart("berthsBar", "chartBerthsBar", {
      type: "bar",
      data: {
        labels: topBerths.map(b => b[0]),
        datasets: [{ label: "Обсяг, тис. т", data: topBerths.map(b => b[1]), backgroundColor: "#0f4c81", borderRadius: 4 }]
      },
      options: { indexAxis: "y", responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
    });

    const sAgg = new Map();
    for (const r of sRows) {
      const key = r.direction || r.vessel_type || r.port_name || "Суднозаходи";
      sAgg.set(key, (sAgg.get(key) || 0) + Number(r.calls_count || r.vessels_count || 1));
    }
    const sEntries = [...sAgg.entries()].sort((a, b) => b[1] - a[1]);
    renderChart("shipCallsPie", "chartShipCallsPie", {
      type: "doughnut",
      data: {
        labels: sEntries.map(e => e[0]),
        datasets: [{ data: sEntries.map(e => e[1]), backgroundColor: ["#0f4c81", "#0ea5e9", "#10b981", "#f59e0b", "#6366f1", "#64748b"] }]
      },
      options: { responsive: true, maintainAspectRatio: false, cutout: "58%" }
    });

    const btBody = document.getElementById("berthTableBody");
    if (btBody) {
      btBody.innerHTML = bRows.length
        ? bRows.slice(0, 200).map(r => `
            <tr>
              <td>${esc(r.port_name || "—")}</td>
              <td><strong>${esc(r.berth_name || r.berth || "—")}</strong></td>
              <td>${esc(r.operator_name || "—")}</td>
              <td>${esc(r.cargo_name || "—")}</td>
              <td class="num tabular-nums">${fmt2(r.volume || r.tonnage || 0)}</td>
            </tr>
          `).join("")
        : `<tr><td colspan="5" class="empty-cell">Дані Форми 13 ще не завантажені або відсутні за обраним фільтром.</td></tr>`;
    }

    const scBody = document.getElementById("shipCallsTableBody");
    if (scBody) {
      scBody.innerHTML = sRows.length
        ? sRows.slice(0, 200).map(r => `
            <tr>
              <td class="tabular-nums">${esc(r.call_date || r.period_str || r.report_date || "—")}</td>
              <td>${esc(r.port_name || "—")}</td>
              <td>${esc(r.vessel_name || r.flag || "—")}</td>
              <td>${esc(r.cargo_name || "—")}</td>
              <td class="num tabular-nums">${fmt2(r.tonnage || r.cargo_tons || 0)}</td>
            </tr>
          `).join("")
        : `<tr><td colspan="5" class="empty-cell">Дані Форми 12 ще не завантажені або відсутні за обраним фільтром.</td></tr>`;
    }
  }

  function populateMatrixFilters() {
    const periods = [...new Set(state.cargoView.map(r => r.period_str).filter(Boolean))].sort().reverse();
    const units = [...new Set(state.cargoView.map(r => r.unit).filter(Boolean))];
    const pSel = document.getElementById("matPeriod");
    const uSel = document.getElementById("matUnit");
    if (pSel) {
      const curP = pSel.value;
      pSel.innerHTML = `<option value="">Усі періоди (сумарно)</option>` + periods.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
      if (periods.includes(curP)) pSel.value = curP;
      else if (periods.length) pSel.value = periods[0];
    }
    if (uSel) {
      uSel.innerHTML = units.map(u => `<option value="${esc(u)}">${esc(u)}</option>`).join("");
      if (units.includes("тис. тонн")) uSel.value = "тис. тонн";
    }
  }

  function renderMatrix() {
    const period = document.getElementById("matPeriod")?.value || "";
    const unit = document.getElementById("matUnit")?.value || "";
    const rowDim = document.getElementById("matRowDim")?.value || "port_name";
    const colDim = document.getElementById("matColDim")?.value || "direction";
    const metric = document.getElementById("matMetric")?.value || "volume";
    const useHeatmap = Boolean(document.getElementById("matHeatmapChk")?.checked);

    const filtered = state.cargoView.filter(r => (!period || r.period_str === period) && (!unit || r.unit === unit));
    const totalAll = filtered.reduce((s, r) => s + Number(r.volume || 0), 0);

    const rowKeys = [...new Set(filtered.map(r => r[rowDim] || "Без деталізації"))];
    const colKeys = colDim === "none" ? ["Показник"] : [...new Set(filtered.map(r => r[colDim] || "Без деталізації"))];

    const dimLabels = {
      port_name: "Морський порт",
      operator_name: "Портовий оператор",
      cluster: "Кластер",
      ownership_type: "Форма власності",
      direction: "Напрямок",
      group_level_1: "Група вантажів",
      cargo_name: "Номенклатура вантажу"
    };

    const headers = [dimLabels[rowDim] || rowDim, ...colKeys, "Разом"];
    const numericGrid = [];
    const bodyRows = [];

    for (const rk of rowKeys) {
      const rowSubset = filtered.filter(r => (r[rowDim] || "Без деталізації") === rk);
      let rowVol = 0;
      let rowPrev = 0;
      const rawNums = [];
      const cells = [rk];

      for (const ck of colKeys) {
        const cellRows = colDim === "none"
          ? rowSubset
          : rowSubset.filter(r => (r[colDim] || "Без деталізації") === ck);

        const v = cellRows.reduce((s, r) => s + Number(r.volume || 0), 0);
        const pv = cellRows.reduce((s, r) => s + Number(r.volume_prev_year || 0), 0);
        rowVol += v;
        rowPrev += pv;

        let numVal = v;
        let formatted = fmt2(v);
        if (metric === "yoy_diff") {
          numVal = v - pv;
          formatted = `${numVal >= 0 ? "+" : ""}${fmt2(numVal)}`;
        } else if (metric === "yoy_pct") {
          numVal = pv > 0 ? ((v / pv) - 1) * 100 : 0;
          formatted = pv > 0 ? `${numVal >= 0 ? "+" : ""}${numVal.toFixed(1)}%` : "—";
        } else if (metric === "share") {
          numVal = totalAll > 0 ? (v / totalAll) * 100 : 0;
          formatted = `${numVal.toFixed(1)}%`;
        }
        rawNums.push(numVal);
        cells.push(formatted);
      }

      if (metric === "yoy_diff") {
        const diff = rowVol - rowPrev;
        cells.push(`${diff >= 0 ? "+" : ""}${fmt2(diff)}`);
      } else if (metric === "yoy_pct") {
        const pct = rowPrev > 0 ? ((rowVol / rowPrev) - 1) * 100 : 0;
        cells.push(rowPrev > 0 ? `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%` : "—");
      } else if (metric === "share") {
        const sh = totalAll > 0 ? (rowVol / totalAll) * 100 : 0;
        cells.push(`${sh.toFixed(1)}%`);
      } else {
        cells.push(fmt2(rowVol));
      }

      numericGrid.push(rawNums);
      bodyRows.push(cells);
    }

    const colTotals = ["ПІДСУМОК"];
    let grandVol = 0;
    let grandPrev = 0;
    for (const ck of colKeys) {
      const colRows = colDim === "none"
        ? filtered
        : filtered.filter(r => (r[colDim] || "Без деталізації") === ck);
      const cv = colRows.reduce((s, r) => s + Number(r.volume || 0), 0);
      const cpv = colRows.reduce((s, r) => s + Number(r.volume_prev_year || 0), 0);
      grandVol += cv;
      grandPrev += cpv;

      if (metric === "yoy_diff") colTotals.push(`${(cv - cpv) >= 0 ? "+" : ""}${fmt2(cv - cpv)}`);
      else if (metric === "yoy_pct") colTotals.push(cpv > 0 ? `${(((cv / cpv) - 1) * 100).toFixed(1)}%` : "—");
      else if (metric === "share") colTotals.push(totalAll > 0 ? `${((cv / totalAll) * 100).toFixed(1)}%` : "0.0%");
      else colTotals.push(fmt2(cv));
    }

    if (metric === "yoy_diff") colTotals.push(`${(grandVol - grandPrev) >= 0 ? "+" : ""}${fmt2(grandVol - grandPrev)}`);
    else if (metric === "yoy_pct") colTotals.push(grandPrev > 0 ? `${(((grandVol / grandPrev) - 1) * 100).toFixed(1)}%` : "—");
    else if (metric === "share") colTotals.push("100.0%");
    else colTotals.push(fmt2(grandVol));

    state.lastMatrixHeaders = headers;
    state.lastMatrixRows = [...bodyRows, colTotals];

    const flatMax = Math.max(1, ...numericGrid.flat().map(n => Math.abs(n)));

    const thead = document.getElementById("matrixThead");
    const tbody = document.getElementById("matrixTbody");
    const tfoot = document.getElementById("matrixTfoot");
    if (thead) thead.innerHTML = `<tr>${headers.map((h, i) => `<th class="${i > 0 ? "num" : ""}">${esc(h)}</th>`).join("")}</tr>`;
    if (tbody) {
      tbody.innerHTML = bodyRows.map((r, rIdx) =>
        `<tr>${r.map((c, cIdx) => {
          if (cIdx === 0) return `<td><strong>${esc(c)}</strong></td>`;
          const isTotalCol = cIdx === r.length - 1;
          let bgStyle = "";
          if (useHeatmap && !isTotalCol) {
            const val = numericGrid[rIdx][cIdx - 1] || 0;
            const alpha = Math.min(0.28, (Math.abs(val) / flatMax) * 0.28);
            bgStyle = val < 0
              ? `style="background: rgba(220, 38, 38, ${alpha.toFixed(3)})"`
              : `style="background: rgba(14, 165, 233, ${alpha.toFixed(3)})"`;
          }
          return `<td class="num tabular-nums ${isTotalCol ? "col-total" : ""}" ${bgStyle}>${esc(c)}</td>`;
        }).join("")}</tr>`
      ).join("");
    }
    if (tfoot) {
      tfoot.innerHTML = `
        <tr class="total-row">${colTotals.map((c, i) => `<td class="${i > 0 ? "num tabular-nums" : ""}">${esc(c)}</td>`).join("")}</tr>
      `;
    }
  }

  function populateCorridorsFilters() {
    const clusters = [...new Set(state.corridorsCargo.map(r => r.cluster).filter(Boolean))].sort();
    const ports = [...new Set(state.corridorsCargo.map(r => r.port_name).filter(Boolean))].sort();
    const cSel = document.getElementById("corCluster");
    const pSel = document.getElementById("corPort");
    if (cSel) cSel.innerHTML = `<option value="">Усі кластери</option>` + clusters.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    if (pSel) pSel.innerHTML = `<option value="">Усі порти</option>` + ports.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
  }

  function renderCorridors() {
    const cluster = document.getElementById("corCluster")?.value || "";
    const port = document.getElementById("corPort")?.value || "";
    const mType = document.getElementById("corMetric")?.value || "";

    const cc = state.corridorsCargo.filter(r =>
      (!cluster || r.cluster === cluster) &&
      (!port || r.port_name === port) &&
      (!mType || r.metric_type === mType)
    );
    const cv = state.corridorsVessels.filter(r =>
      (!cluster || r.cluster === cluster) &&
      (!port || r.port_name === port)
    );
    const ca = state.corridorsAttacks;

    const totAll = cc.filter(r => r.metric_type === "Всього").reduce((s, r) => s + Number(r.volume || 0), 0);
    const totGrain = cc.filter(r => r.metric_type === "Зерно").reduce((s, r) => s + Number(r.volume || 0), 0);
    const grainShare = totAll > 0 ? (totGrain / totAll) * 100 : 0;
    const totVess = cv.reduce((s, r) => s + Number(r.vessels_count || 0), 0);
    const lastAtk = ca.length ? ca[ca.length - 1] : { objects_damaged: 0, vessels_damaged: 0, casualties: 0 };

    setText("corKpiTotal", fmt2(totAll));
    setText("corKpiGrain", fmt2(totGrain));
    setText("corKpiGrainShare", `Частка зернових: ${grainShare.toFixed(1)}%`);
    setText("corKpiVessels", fmtInt(totVess));
    setText("corKpiAttacks", `${lastAtk.objects_damaged || 0} / ${lastAtk.vessels_damaged || 0}`);
    setText("corKpiCasualties", `Постраждалих осіб: ${lastAtk.casualties || 0}`);

    const periods = [...new Set(cc.map(r => r.period_str).filter(Boolean))].sort();
    renderChart("corCargo", "chartCorridorsCargo", {
      type: "bar",
      data: {
        labels: periods,
        datasets: [
          {
            label: "Зерно",
            data: periods.map(p => cc.filter(r => r.period_str === p && r.metric_type === "Зерно").reduce((s, r) => s + Number(r.volume || 0), 0)),
            backgroundColor: "#f59e0b",
            borderRadius: 4
          },
          {
            label: "Інші вантажі (незернові)",
            data: periods.map(p => cc.filter(r => r.period_str === p && r.metric_type === "Інші вантажі (незернові)").reduce((s, r) => s + Number(r.volume || 0), 0)),
            backgroundColor: "#0f4c81",
            borderRadius: 4
          }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true } } }
    });

    renderChart("corAttacks", "chartCorridorsAttacks", {
      type: "line",
      data: {
        labels: ca.map(a => a.attack_date),
        datasets: [
          { label: "Пошкоджені об'єкти", data: ca.map(a => a.objects_damaged), borderColor: "#dc2626", tension: 0.2 },
          { label: "Пошкоджені судна", data: ca.map(a => a.vessels_damaged), borderColor: "#0f4c81", tension: 0.2 },
          { label: "Постраждалі", data: ca.map(a => a.casualties), borderColor: "#f59e0b", tension: 0.2 }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });

    const atkBody = document.getElementById("attacksTableBody");
    if (atkBody) {
      atkBody.innerHTML = ca.map(a => `
        <tr>
          <td class="tabular-nums">${esc(a.attack_date)}</td>
          <td class="num tabular-nums">${esc(a.objects_damaged)}</td>
          <td class="num tabular-nums">${esc(a.delta_objects >= 0 ? "+" : "")}${esc(a.delta_objects)}</td>
          <td class="num tabular-nums">${esc(a.vessels_damaged)}</td>
          <td class="num tabular-nums">${esc(a.delta_vessels >= 0 ? "+" : "")}${esc(a.delta_vessels)}</td>
          <td class="num tabular-nums">${esc(a.casualties)}</td>
          <td class="num tabular-nums">${esc(a.delta_casualties >= 0 ? "+" : "")}${esc(a.delta_casualties)}</td>
        </tr>
      `).join("");
    }
  }

  function populateReportsFilters() {
    const periods = [...new Set(state.cargoView.map(r => r.period_str).filter(Boolean))].sort().reverse();
    const ports = [...new Set(state.cargoView.map(r => r.port_name).filter(Boolean))].sort();
    const sel = document.getElementById("repPeriod");
    if (sel) {
      const cur = sel.value;
      sel.innerHTML = periods.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
      if (periods.includes(cur)) sel.value = cur;
    }
    const pSel = document.getElementById("repPort");
    if (pSel) {
      pSel.innerHTML = `<option value="">Усі порти України</option>` + ports.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
    }
  }

  function renderReport() {
    const period = document.getElementById("repPeriod")?.value || "";
    const port = document.getElementById("repPort")?.value || "";
    const repType = document.getElementById("repType")?.value || "operators";

    const tons = state.cargoView.filter(r =>
      r.unit === "тис. тонн" &&
      (!period || r.period_str === period) &&
      (!port || r.port_name === port)
    );
    const totVol = tons.reduce((s, r) => s + Number(r.volume || 0), 0);

    const opMap = new Map();
    for (const r of tons) {
      opMap.set(r.operator_name, (opMap.get(r.operator_name) || 0) + Number(r.volume || 0));
    }
    const opList = [...opMap.entries()].map(([name, vol]) => ({ name, vol })).sort((a, b) => b.vol - a.vol);
    const shares = opList.map(o => (totVol > 0 ? (o.vol / totVol) * 100 : 0));
    const cr3 = shares.slice(0, 3).reduce((a, b) => a + b, 0);
    const cr5 = shares.slice(0, 5).reduce((a, b) => a + b, 0);
    const hhi = Math.round(shares.reduce((a, s) => a + s * s, 0));

    setText("repOpsCount", String(opList.length));
    setText("repCr3", `${cr3.toFixed(1)}%`);
    setText("repCr5", `${cr5.toFixed(1)}%`);
    setText("repHhi", fmtInt(hhi));
    setText("repHhiDesc", hhi > 2500 ? "Висока концентрація ринку" : (hhi >= 1500 ? "Помірна концентрація" : "Конкурентне середовище"));

    if (repType === "cargo") {
      const cMap = new Map();
      for (const r of tons) {
        cMap.set(r.cargo_name, (cMap.get(r.cargo_name) || 0) + Number(r.volume || 0));
      }
      state.lastReportHeaders = ["Номенклатура вантажу", "Обсяг, тис. т", "Частка, %"];
      state.lastReportRows = [...cMap.entries()].sort((a, b) => b[1] - a[1]).map(([name, vol]) => [
        name,
        fmt2(vol),
        totVol > 0 ? `${((vol / totVol) * 100).toFixed(1)}%` : "0.0%"
      ]);
    } else if (repType === "ports") {
      const pMap = new Map();
      for (const r of tons) {
        pMap.set(r.port_name, (pMap.get(r.port_name) || 0) + Number(r.volume || 0));
      }
      state.lastReportHeaders = ["Морський порт", "Обсяг, тис. т", "Частка, %"];
      state.lastReportRows = [...pMap.entries()].sort((a, b) => b[1] - a[1]).map(([name, vol]) => [
        name,
        fmt2(vol),
        totVol > 0 ? `${((vol / totVol) * 100).toFixed(1)}%` : "0.0%"
      ]);
    } else {
      state.lastReportHeaders = ["Портовий оператор", "Обсяг, тис. т", "Частка, %"];
      state.lastReportRows = opList.map(o => [
        o.name,
        fmt2(o.vol),
        totVol > 0 ? `${((o.vol / totVol) * 100).toFixed(1)}%` : "0.0%"
      ]);
    }

    const thead = document.getElementById("reportThead");
    const tbody = document.getElementById("reportTbody");
    const tfoot = document.getElementById("reportTfoot");
    if (thead) thead.innerHTML = `<tr>${state.lastReportHeaders.map((h, i) => `<th class="${i > 0 ? "num" : ""}">${esc(h)}</th>`).join("")}</tr>`;
    if (tbody) {
      tbody.innerHTML = state.lastReportRows.map(r =>
        `<tr>${r.map((c, i) => `<td class="${i > 0 ? "num tabular-nums" : ""}">${esc(c)}</td>`).join("")}</tr>`
      ).join("");
    }
    if (tfoot) {
      tfoot.innerHTML = `
        <tr class="total-row">
          <td>РАЗОМ</td>
          <td class="num tabular-nums">${fmt2(totVol)}</td>
          <td class="num tabular-nums">100.0%</td>
        </tr>
      `;
    }
  }

  function renderDirectories() {
    const notesBody = document.getElementById("notesTableBody");
    if (notesBody) {
      notesBody.innerHTML = (state.notes || []).map(n => `
        <tr>
          <td class="tabular-nums">${esc(n.report_date || "—")}</td>
          <td>${esc(n.port_name || "—")}</td>
          <td>${esc(n.operator_name || "—")}</td>
          <td>${esc(n.decline_reason || "—")}</td>
          <td>${esc(n.work_done || "—")}</td>
        </tr>
      `).join("");
    }

    const ownOpts = ["Державний", "Приватний на причалах АМПУ", "Приватний на власних причалах", "Не визначено"];
    const opsDictBody = document.getElementById("operatorsDictBody");
    if (opsDictBody) {
      opsDictBody.innerHTML = (state.operators || []).map((o, idx) => `
        <tr data-op-idx="${idx}">
          <td class="tabular-nums">${esc(o.operator_id ?? idx + 1)}</td>
          <td>${esc(o.raw_name || "")}</td>
          <td><input type="text" class="op-canon-input" value="${esc(o.canonical_name)}" /></td>
          <td>${esc(o.port_name || "—")}</td>
          <td>
            <select class="op-own-select">
              ${ownOpts.map(opt => `<option value="${esc(opt)}" ${o.ownership_type === opt ? "selected" : ""}>${esc(opt)}</option>`).join("")}
            </select>
          </td>
        </tr>
      `).join("");
    }

    const periodMap = new Map();
    for (const r of state.cargoView) {
      if (!periodMap.has(r.report_date)) {
        periodMap.set(r.report_date, {
          report_date: r.report_date,
          period_str: r.period_str,
          cargo_rows: 0,
          total_tons: 0,
          vessel_rows: 0,
          note_rows: 0
        });
      }
      const item = periodMap.get(r.report_date);
      item.cargo_rows += 1;
      if (r.unit === "тис. тонн") item.total_tons += Number(r.volume || 0);
    }
    for (const v of state.vessels) {
      if (periodMap.has(v.report_date)) periodMap.get(v.report_date).vessel_rows += 1;
    }
    for (const n of state.notes) {
      if (periodMap.has(n.report_date)) periodMap.get(n.report_date).note_rows += 1;
    }

    const pSummary = [...periodMap.values()].sort((a, b) => String(b.report_date).localeCompare(String(a.report_date)));
    const pBody = document.getElementById("periodsSummaryBody");
    if (pBody) {
      pBody.innerHTML = pSummary.map(p => `
        <tr>
          <td class="tabular-nums">${esc(p.report_date)}</td>
          <td class="tabular-nums">${esc(p.period_str)}</td>
          <td class="num tabular-nums">${esc(p.cargo_rows)}</td>
          <td class="num tabular-nums">${fmt2(p.total_tons)}</td>
          <td class="num tabular-nums">${esc(p.vessel_rows)}</td>
          <td class="num tabular-nums">${esc(p.note_rows)}</td>
        </tr>
      `).join("");
    }

    const delSel = document.getElementById("deletePeriodSelect");
    if (delSel) {
      delSel.innerHTML = pSummary
        .map(p => `<option value="${esc(p.report_date)}">${esc(p.period_str)} (${esc(p.report_date)})</option>`)
        .join("");
    }
  }

  // --- PORT SCENE INTERACTIVITY ---
  const craneEl = document.getElementById("portCrane");
  const hudTitleEl = document.getElementById("portHudTitle");
  const hudDescEl = document.getElementById("portHudDesc");
  const togglePwdBtn = document.getElementById("toggleLoginPwd");
  const manualFromAuthBtn = document.getElementById("openManualFromAuth");

  if (togglePwdBtn) {
    togglePwdBtn.addEventListener("click", () => {
      const pwdInp = document.getElementById("accessPassword");
      if (!pwdInp) return;
      pwdInp.type = pwdInp.type === "password" ? "text" : "password";
    });
  }

  if (craneEl) {
    craneEl.addEventListener("mouseenter", () => {
      craneEl.classList.add("is-lifting");
      if (hudTitleEl) hudTitleEl.textContent = "GRID-20DV · Підйом контейнера портовим краном";
      if (hudDescEl) hudDescEl.textContent = "Плавний підйом контейнера GRID-20DV активовано. Відведіть курсор для повернення у вихідне положення.";
    });
    craneEl.addEventListener("mouseleave", () => {
      craneEl.classList.remove("is-lifting");
      if (hudTitleEl) hudTitleEl.textContent = "Оберіть контейнер на судні для перегляду аналітики";
      if (hudDescEl) hudDescEl.textContent = "9 палубних контейнерів відповідають модулям аналітики, звітів та імпорту. Наведіть на кран для плавного підйому контейнера GRID-20DV.";
    });
  }

  document.querySelectorAll(".port-c-tile").forEach(tile => {
    const targetPage = tile.dataset.targetPage;
    const code = tile.dataset.code || "";
    const title = tile.dataset.title || "";
    const desc = tile.dataset.desc || "";

    tile.addEventListener("mouseenter", () => {
      if (hudTitleEl) hudTitleEl.textContent = `${code} · ${title}`;
      if (hudDescEl) hudDescEl.textContent = desc;
    });

    tile.addEventListener("click", async () => {
      state.pendingPage = targetPage;
      const appShell = document.getElementById("appShell");
      if (appShell && appShell.classList.contains("visible")) {
        navigateToPage(targetPage);
        state.pendingPage = null;
      } else if (typeof DB.isSupabaseConfigured === "function" && !DB.isSupabaseConfigured()) {
        // У демо-режимі без налаштованого Supabase клік по контейнеру одразу відкриває обраний розділ
        await showApp();
      } else if (hudDescEl) {
        hudDescEl.textContent = `Обрано модуль «${title}». Введіть облікові дані ліворуч — розділ відкриється автоматично після входу.`;
      }
    });
  });

  if (manualFromAuthBtn) {
    manualFromAuthBtn.addEventListener("click", async () => {
      state.pendingPage = "manual";
      const appShell = document.getElementById("appShell");
      if (appShell && appShell.classList.contains("visible")) {
        navigateToPage("manual");
        state.pendingPage = null;
      } else if (typeof DB.isSupabaseConfigured === "function" && !DB.isSupabaseConfigured()) {
        await showApp();
      } else {
        if (hudTitleEl) hudTitleEl.textContent = "LOG-20OT · Регламент та інструкція";
        if (hudDescEl) hudDescEl.textContent = "Після входу відкриється розділ «Регламент та інструкція». Введіть email та пароль ліворуч.";
        const emailInp = document.getElementById("accessEmail");
        if (emailInp && !emailInp.value) emailInp.focus();
      }
    });
  }

  // --- EVENTS ---
  document.getElementById("skipSplashBtn")?.addEventListener("click", hideSplash);
  setTimeout(hideSplash, 700);

  document.getElementById("loginForm")?.addEventListener("submit", async e => {
    e.preventDefault();
    const btn = e.target.querySelector("button[type=submit]");
    if (btn) btn.disabled = true;
    try {
      const email = document.getElementById("accessEmail")?.value.trim() || "";
      const pwd = document.getElementById("accessPassword")?.value || "";
      if (typeof DB.signIn === "function") {
        await DB.signIn(email, pwd);
      }
      const pwdEl = document.getElementById("accessPassword");
      if (pwdEl) pwdEl.value = "";
      await showApp();
    } catch (err) {
      showAuth(/invalid|credentials/i.test(err.message) ? "Невірний email або пароль." : `Помилка входу: ${err.message}`);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.getElementById("logoutBtn")?.addEventListener("click", async () => {
    if (typeof DB.signOut === "function") {
      await DB.signOut();
    }
    showAuth();
  });

  document.getElementById("themeSelect")?.addEventListener("change", e => {
    document.body.className = e.target.value;
  });

  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      const target = btn.dataset.page;
      document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
      document.getElementById(`page-${target}`)?.classList.add("active");
      setText("activePageTitle", PAGE_TITLES[target] || "DataPort BI");
    });
  });

  document.querySelectorAll(".subtab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".subtab-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      document.querySelectorAll(".subtab-panel").forEach(p => p.classList.remove("active"));
      document.getElementById(btn.dataset.subtab)?.classList.add("active");
    });
  });

  document.querySelectorAll(".preset-chip").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".preset-chip").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.bi.periodMode = btn.dataset.periodMode;
      renderDashboard();
    });
  });

  document.querySelectorAll("[data-trend-mode]").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-trend-mode]").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.bi.trendMode = btn.dataset.trendMode;
      renderDashboard();
    });
  });

  document.getElementById("globalQuickSearch")?.addEventListener("input", e => {
    state.bi.quickSearch = e.target.value;
    renderCrossFilterChips();
    renderDashboard();
  });

  document.getElementById("resetAllFiltersBtn")?.addEventListener("click", resetAllFilters);

  document.querySelectorAll("#dashOperatorsTable th.sortable").forEach(th => {
    th.addEventListener("click", () => {
      const field = th.dataset.sort;
      if (state.bi.opSort.field === field) {
        state.bi.opSort.dir = state.bi.opSort.dir === "asc" ? "desc" : "asc";
      } else {
        state.bi.opSort = { field, dir: field === "operator_name" || field === "port_name" ? "asc" : "desc" };
      }
      renderDashboard();
    });
  });

  document.querySelectorAll("[data-export-chart]").forEach(btn => {
    btn.addEventListener("click", () => {
      const ch = charts[btn.dataset.exportChart];
      if (!ch) return;
      const a = document.createElement("a");
      a.href = ch.toBase64Image();
      a.download = `dataport_${btn.dataset.exportChart}.png`;
      a.click();
    });
  });

  ["dashPeriod", "dashCluster", "dashPort", "dashDirection", "dashCargoGroup"].forEach(id => {
    document.getElementById(id)?.addEventListener("change", renderDashboard);
  });
  ["berthPeriod", "berthPort", "berthCargo"].forEach(id => {
    document.getElementById(id)?.addEventListener("change", renderBerthsAndCalls);
  });
  ["matPeriod", "matUnit", "matRowDim", "matColDim", "matMetric", "matHeatmapChk"].forEach(id => {
    document.getElementById(id)?.addEventListener("change", renderMatrix);
  });
  ["corCluster", "corPort", "corMetric"].forEach(id => {
    document.getElementById(id)?.addEventListener("change", renderCorridors);
  });
  ["repPeriod", "repPort", "repType"].forEach(id => {
    document.getElementById(id)?.addEventListener("change", renderReport);
  });

  document.getElementById("reloadDbBtn")?.addEventListener("click", refreshAllData);

  document.getElementById("exportDashOpsXlsxBtn")?.addEventListener("click", () => {
    const rows = state.lastDashOps.map(o => ({
      "Портовий оператор": o.operator_name,
      "Порт": o.port_name,
      "Форма власності": o.ownership_type,
      "Обсяг, тис. т": Number(o.volume.toFixed(2)),
      "Минулий рік, тис. т": Number(o.prev_year.toFixed(2)),
      "Частка, %": Number(o.share.toFixed(1))
    }));
    window.PortReportsJS?.exportRowsToXlsx(rows, "dataport_operators_ranking.xlsx", "Оператори");
  });

  document.getElementById("exportMatrixXlsxBtn")?.addEventListener("click", () => {
    const objs = state.lastMatrixRows.map(r => {
      const obj = {};
      state.lastMatrixHeaders.forEach((h, i) => { obj[h] = r[i]; });
      return obj;
    });
    window.PortReportsJS?.exportRowsToXlsx(objs, "port_matrix.xlsx", "Матриця");
  });

  document.getElementById("exportMatrixPdfBtn")?.addEventListener("click", () => {
    window.PortReportsJS?.exportTableToPdf(
      "Зведена OLAP-матриця вантажообігу",
      `Період: ${document.getElementById("matPeriod")?.value || "усі періоди"}`,
      state.lastMatrixHeaders,
      state.lastMatrixRows,
      "port_matrix.pdf",
      true
    );
  });

  document.getElementById("downloadReportXlsxBtn")?.addEventListener("click", () => {
    const objs = state.lastReportRows.map(r => {
      const obj = {};
      state.lastReportHeaders.forEach((h, i) => { obj[h] = r[i]; });
      return obj;
    });
    window.PortReportsJS?.exportRowsToXlsx(objs, "port_audit_report.xlsx", "Звіт");
  });

  document.getElementById("downloadReportPdfBtn")?.addEventListener("click", () => {
    window.PortReportsJS?.exportTableToPdf(
      "Аналітичний звіт по морських портах України",
      `Період: ${document.getElementById("repPeriod")?.value || "усі"} · Порт: ${document.getElementById("repPort")?.value || "Усі порти"}`,
      state.lastReportHeaders,
      state.lastReportRows,
      "port_audit_report.pdf",
      false
    );
  });

  async function handleFilesProcess(saveToDb) {
    const input = document.getElementById("xlsxFileInput");
    const logEl = document.getElementById("importLog");
    const incPrev = Boolean(document.getElementById("includePrevYearChk")?.checked);
    if (!input || !input.files || !input.files.length) {
      if (logEl) logEl.innerHTML = "<div style='color:#dc2626;'>Оберіть хоча б один .xlsx файл.</div>";
      return;
    }

    if (logEl) logEl.innerHTML = "<div>Виконується ETL-обробка файлів...</div>";
    const lines = [];
    for (const file of input.files) {
      try {
        const res = await window.ExcelParserJS.parseExcelFile(file, incPrev);
        if (res.skipped) {
          lines.push(`<div><strong>${esc(file.name)}</strong> — пропущено</div>`);
          for (const w of (res.warnings || [])) lines.push(`<div style="color:#d97706;">⚠️ ${esc(w)}</div>`);
        } else if (res.fileType === "форми-12-13") {
          const f12List = res.records || [];
          const f13List = res.form13Records || [];
          lines.push(`<div><strong>${esc(file.name)}</strong> (Форми 12 та 13): суднозаходів = <b>${f12List.length}</b>, рядків по причалах = <b>${f13List.length}</b></div>`);
          if (saveToDb) {
            if (f12List.length) {
              const cnt12 = await DB.saveShipCallsToSupabase(f12List);
              lines.push(`<div style="color:#16a34a;">✅ Записано у fact_ship_calls: ${cnt12} рядків</div>`);
            }
            if (f13List.length) {
              const cnt13 = await DB.saveCargoByBerthToSupabase(f13List);
              lines.push(`<div style="color:#16a34a;">✅ Записано у fact_cargo_by_berth: ${cnt13} рядків</div>`);
            }
          }
        } else if (res.fileType === "форма-12") {
          lines.push(`<div><strong>${esc(file.name)}</strong> (Форма 12): суднозаходів = <b>${(res.records || []).length}</b></div>`);
          if (saveToDb && res.records?.length) {
            const cnt = await DB.saveShipCallsToSupabase(res.records);
            lines.push(`<div style="color:#16a34a;">✅ Записано у fact_ship_calls: ${cnt} рядків</div>`);
          }
        } else if (res.fileType === "форма-13") {
          const f13List = res.form13Records || res.records || [];
          lines.push(`<div><strong>${esc(file.name)}</strong> (Форма 13): рядків по причалах = <b>${f13List.length}</b></div>`);
          if (saveToDb && f13List.length) {
            const cnt = await DB.saveCargoByBerthToSupabase(f13List);
            lines.push(`<div style="color:#16a34a;">✅ Записано у fact_cargo_by_berth: ${cnt} рядків</div>`);
          }
        } else if (res.fileType === "23-м") {
          lines.push(`<div><strong>${esc(file.name)}</strong> (23-м): розпізнано рядків = <b>${res.records.length}</b></div>`);
          if (saveToDb) {
            const ins = await DB.syncAndSaveCargo(res.records);
            lines.push(`<div style="color:#16a34a;">✅ Записано у fact_cargo_turnover: ${ins} рядків</div>`);
          }
        } else if (res.fileType === "25-вод") {
          lines.push(`<div><strong>${esc(file.name)}</strong> (25-вод): суднозаходів = <b>${res.vessels.length}</b>, приміток = <b>${res.notes.length}</b></div>`);
          if (saveToDb) {
            const s25 = await DB.save25VodToSupabase(res.vessels, res.notes);
            lines.push(`<div style="color:#16a34a;">✅ Збережено у Supabase: суднозаходів ${s25.vCount}, приміток ${s25.nCount}</div>`);
          }
        } else {
          const cLen = (res.corridors?.cargo || []).length;
          const vLen = (res.corridors?.vessels || []).length;
          const aLen = (res.corridors?.attacks || []).length;
          lines.push(`<div><strong>${esc(file.name)}</strong> (Коридори): вантажів=${cLen}, суден=${vLen}, атак=${aLen}</div>`);
          if (saveToDb) {
            await DB.saveCorridorsToSupabase(res.corridors);
            lines.push(`<div style="color:#16a34a;">✅ Дані коридорів записано у Supabase</div>`);
          }
        }
        for (const w of (res.warnings || [])) lines.push(`<div style="color:#d97706;">⚠️ ${esc(w)}</div>`);
      } catch (err) {
        lines.push(`<div style="color:#dc2626;">❌ Помилка у файлі ${esc(file.name)}: ${esc(err.message)}</div>`);
      }
    }
    if (logEl) logEl.innerHTML = lines.join("");
    if (saveToDb) await refreshAllData();
  }

  document.getElementById("parseAndSaveBtn")?.addEventListener("click", () => handleFilesProcess(true));
  document.getElementById("previewOnlyBtn")?.addEventListener("click", () => handleFilesProcess(false));

  document.getElementById("saveOperatorsBtn")?.addEventListener("click", async () => {
    try {
      const rows = [...document.querySelectorAll("#operatorsDictBody tr")].map(tr => {
        const idx = Number(tr.dataset.opIdx);
        const orig = state.operators[idx] || {};
        return {
          operator_id: orig.operator_id,
          canonical_name: tr.querySelector(".op-canon-input").value.trim(),
          ownership_type: tr.querySelector(".op-own-select").value
        };
      });
      await DB.updateOperatorsInSupabase(rows);
      showNotice("✅ Довідник операторів оновлено у Supabase.");
      await refreshAllData();
    } catch (err) {
      showNotice(`❌ Помилка збереження довідника: ${err.message}`);
    }
  });

  document.getElementById("deletePeriodBtn")?.addEventListener("click", async () => {
    const dt = document.getElementById("deletePeriodSelect")?.value;
    if (!dt) return;
    try {
      await DB.deletePeriodFromSupabase(dt);
      showNotice(`✅ Період ${dt} видалено з Supabase.`);
      await refreshAllData();
    } catch (err) {
      showNotice(`❌ Помилка видалення періоду: ${err.message}`);
    }
  });

  if (isAuthed()) showApp();
  else showAuth();
})();