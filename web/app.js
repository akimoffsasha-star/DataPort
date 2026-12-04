/* DataPort BI — Complete Application Controller, Port Auth Scene & Workspace Bridge */
(function () {
  "use strict";

  const state = {
    authenticated: false,
    user: null,
    activePage: "dashboard",
    periodMode: "single",
    trendMode: "directions",
    sortField: "volume",
    sortDir: "desc",
    quickSearch: "",
    crossFilters: {
      port: "",
      cargo: "",
      ownership: "",
      operator: ""
    },
    filters: {
      period: "",
      cluster: "",
      port: "",
      direction: "",
      cargoGroup: ""
    },
    data: {
      cargo: [],
      shipCalls: [],
      berths: [],
      corridors: [],
      attacks: [],
      notes: [],
      operatorsDict: []
    },
    charts: {}
  };

  const els = {};

  function cacheElements() {
    const ids = [
      "splashScreen", "skipSplashBtn",
      "authGate", "appShell",
      "loginForm", "accessEmail", "accessPassword", "toggleLoginPwd", "authError", "openManualFromAuth",
      "backToAuthOrDashBtn",
      "portCrane", "portHudTitle", "portHudDesc",
      "themeSelect", "navMenu", "activePageTitle", "activeCrossFilters",
      "globalQuickSearch", "resetAllFiltersBtn", "globalNotice",
      "dbStatusBadge", "reloadDbBtn", "logoutBtn",
      "dashPeriod", "dashCluster", "dashPort", "dashDirection", "dashCargoGroup",
      "kpiPeriodBadge", "kpiVolume", "kpiYoyMom", "kpiVessels", "kpiVesselsSub",
      "kpiAvgBatch", "kpiExportShare", "kpiExportVol", "kpiTeu", "kpiTeuSub",
      "kpiActiveOps", "kpiTopOpShare",
      "dashOperatorsBody", "dashOperatorsFoot", "exportDashOpsXlsxBtn",
      "berthPeriod", "berthPort", "berthCargo",
      "berthKpiTonnage", "berthKpiCount", "berthKpiCalls", "berthKpiAvgPerBerth",
      "berthTableBody", "shipCallsTableBody",
      "matPeriod", "matUnit", "matRowDim", "matColDim", "matMetric", "matHeatmapChk",
      "exportMatrixXlsxBtn", "exportMatrixPdfBtn", "matrixThead", "matrixTbody", "matrixTfoot",
      "corCluster", "corPort", "corMetric",
      "corKpiTotal", "corKpiGrain", "corKpiGrainShare", "corKpiVessels", "corKpiAttacks", "corKpiCasualties",
      "attacksTableBody",
      "repPeriod", "repPort", "repType",
      "repOpsCount", "repCr3", "repCr5", "repHhi", "repHhiDesc",
      "downloadReportPdfBtn", "downloadReportXlsxBtn", "reportThead", "reportTbody", "reportTfoot",
      "includePrevYearChk", "xlsxFileInput", "parseAndSaveBtn", "previewOnlyBtn", "importLog",
      "notesTableBody", "saveOperatorsBtn", "operatorsDictBody",
      "periodsSummaryBody", "deletePeriodSelect", "deletePeriodBtn"
    ];
    ids.forEach((id) => {
      els[id] = document.getElementById(id);
    });
  }

  function showNotice(message, type = "info") {
    if (!els.globalNotice) return;
    if (!message) {
      els.globalNotice.style.display = "none";
      els.globalNotice.textContent = "";
      return;
    }
    els.globalNotice.className = "notice notice-" + type;
    els.globalNotice.textContent = message;
    els.globalNotice.style.display = "block";
  }

  function hideSplash() {
    if (!els.splashScreen) return;
    els.splashScreen.classList.add("hidden");
    els.splashScreen.style.display = "none";
    els.splashScreen.setAttribute("aria-hidden", "true");
  }

  function setAuthView(isAuthed) {
    state.authenticated = Boolean(isAuthed);
    if (els.authGate) {
      els.authGate.style.display = state.authenticated ? "none" : "flex";
    }
    if (els.appShell) {
      els.appShell.style.display = state.authenticated ? "flex" : "none";
    }
  }

  function switchPage(pageKey, options = {}) {
    if (!pageKey) return;
    state.activePage = pageKey;

    if (!state.authenticated && !options.allowUnauthenticatedPreview) {
      if (els.authGate) {
        els.authGate.style.display = "flex";
        els.authGate.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      if (els.accessEmail) {
        els.accessEmail.focus({ preventScroll: true });
      }
      return;
    }

    setAuthView(true);

    const pages = document.querySelectorAll(".page");
    pages.forEach((p) => p.classList.remove("active"));
    const targetPage = document.getElementById("page-" + pageKey);
    if (targetPage) targetPage.classList.add("active");

    const navBtns = document.querySelectorAll(".nav-btn");
    navBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.page === pageKey);
    });

    const titleMap = {
      dashboard: "Виконавчий дашборд вантажообігу",
      berths: "Причали та суднозаходи (Форми 12 та 13)",
      matrix: "OLAP-конструктор зведених матриць",
      corridors: "Український морський коридор та безпека",
      reports: "Аналітичні звіти та концентрація ринку (CR / HHI)",
      import: "ETL-завантаження та верифікація статистичних форм",
      directories: "Довідники NSI, пояснення операторів та періоди",
      manual: "Регламент роботи та архітектура DataPort BI"
    };
    if (els.activePageTitle && titleMap[pageKey]) {
      els.activePageTitle.textContent = titleMap[pageKey];
    }

    renderActivePage();
  }

  function initPortScene() {
    const defaultTitle = els.portHudTitle
      ? els.portHudTitle.textContent
      : "Оберіть контейнер на судні для перегляду аналітики";
    const defaultDesc = els.portHudDesc
      ? els.portHudDesc.textContent
      : "9 палубних контейнерів відповідають модулям аналітики, звітів та імпорту. Наведіть на кран для плавного підйому контейнера GRID-20DV.";

    const tiles = document.querySelectorAll(".port-c-tile");
    tiles.forEach((tile) => {
      const updateHud = () => {
        const title = tile.dataset.title || tile.textContent.trim();
        const desc = tile.dataset.desc || "";
        const code = tile.dataset.code || "";
        if (els.portHudTitle) {
          els.portHudTitle.textContent = code ? `${code} — ${title}` : title;
        }
        if (els.portHudDesc && desc) {
          els.portHudDesc.textContent = desc;
        }
      };

      const resetHud = () => {
        if (els.portHudTitle) els.portHudTitle.textContent = defaultTitle;
        if (els.portHudDesc) els.portHudDesc.textContent = defaultDesc;
      };

      tile.addEventListener("mouseenter", updateHud);
      tile.addEventListener("focus", updateHud);
      tile.addEventListener("mouseleave", resetHud);
      tile.addEventListener("blur", resetHud);

      tile.addEventListener("click", (e) => {
        e.preventDefault();
        const targetPage = tile.dataset.targetPage || "dashboard";
        if (state.authenticated) {
          switchPage(targetPage);
        } else {
          updateHud();
          if (els.accessEmail) {
            els.accessEmail.focus();
          }
          showNotice("Для відкриття модуля «" + (tile.dataset.title || targetPage) + "» виконайте вхід у систему.", "info");
        }
      });
    });

    if (els.portCrane) {
      const liftOn = () => {
        els.portCrane.classList.add("is-lifting");
        if (els.portHudTitle) {
          els.portHudTitle.textContent = "GRID-20DV — Підйом контейнера портовим краном";
        }
        if (els.portHudDesc) {
          els.portHudDesc.textContent = "Контейнер зведених матриць (OLAP) підіймається для аналітичної обробки.";
        }
      };
      const liftOff = () => {
        els.portCrane.classList.remove("is-lifting");
        if (els.portHudTitle) els.portHudTitle.textContent = defaultTitle;
        if (els.portHudDesc) els.portHudDesc.textContent = defaultDesc;
      };

      els.portCrane.addEventListener("mouseenter", liftOn);
      els.portCrane.addEventListener("mouseleave", liftOff);
      els.portCrane.addEventListener("click", () => {
        els.portCrane.classList.toggle("is-lifting");
      });
    }

    if (els.toggleLoginPwd && els.accessPassword) {
      els.toggleLoginPwd.addEventListener("click", () => {
        const isPwd = els.accessPassword.type === "password";
        els.accessPassword.type = isPwd ? "text" : "password";
      });
    }

    if (els.openManualFromAuth) {
      els.openManualFromAuth.addEventListener("click", () => {
        switchPage("manual", { allowUnauthenticatedPreview: true });
      });
    }

    if (els.backToAuthOrDashBtn) {
      els.backToAuthOrDashBtn.addEventListener("click", () => {
        if (state.authenticated) {
          switchPage("dashboard");
        } else {
          setAuthView(false);
        }
      });
    }
  }

  function normalizeDemoDataset() {
    const demo = window.DEMO_DATA || window.demoData || {};
    state.data.cargo = Array.isArray(demo.cargo) ? demo.cargo.slice() : [];
    state.data.shipCalls = Array.isArray(demo.shipCalls) ? demo.shipCalls.slice() : [];
    state.data.berths = Array.isArray(demo.berths) ? demo.berths.slice() : [];
    state.data.corridors = Array.isArray(demo.corridors) ? demo.corridors.slice() : [];
    state.data.attacks = Array.isArray(demo.attacks) ? demo.attacks.slice() : [];
    state.data.notes = Array.isArray(demo.notes) ? demo.notes.slice() : [];
    state.data.operatorsDict = Array.isArray(demo.operatorsDict) ? demo.operatorsDict.slice() : [];
  }

  async function loadData(forceRemote = false) {
    normalizeDemoDataset();
    if (els.dbStatusBadge) {
      els.dbStatusBadge.textContent = "Демо / Локальний режим";
    }

    const client = window.supabaseClient || window.sbClient || null;
    const cfg = window.APP_CONFIG || {};
    if (forceRemote && client && typeof client.fetchAllData === "function" && cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) {
      try {
        if (els.dbStatusBadge) els.dbStatusBadge.textContent = "Синхронізація...";
        const remote = await client.fetchAllData();
        if (remote && typeof remote === "object") {
          ["cargo", "shipCalls", "berths", "corridors", "attacks", "notes", "operatorsDict"].forEach((k) => {
            if (Array.isArray(remote[k]) && remote[k].length > 0) {
              state.data[k] = remote[k];
            }
          });
        }
        if (els.dbStatusBadge) els.dbStatusBadge.textContent = "Supabase підключено";
      } catch (err) {
        console.warn("Supabase fetch fallback:", err);
        if (els.dbStatusBadge) els.dbStatusBadge.textContent = "Локальні дані (fallback)";
      }
    }

    populateSelectors();
    renderActivePage();
  }

  function populateSelectors() {
    const periods = Array.from(
      new Set(state.data.cargo.map((r) => r.period).filter(Boolean))
    ).sort().reverse();

    const periodSelects = [els.dashPeriod, els.berthPeriod, els.matPeriod, els.repPeriod];
    periodSelects.forEach((sel, idx) => {
      if (!sel) return;
      const prev = sel.value;
      sel.innerHTML = "";
      if (idx === 1) {
        const allOpt = document.createElement("option");
        allOpt.value = "";
        allOpt.textContent = "Усі періоди";
        sel.appendChild(allOpt);
      }
      periods.forEach((p) => {
        const opt = document.createElement("option");
        opt.value = p;
        opt.textContent = p;
        sel.appendChild(opt);
      });
      if (prev && Array.from(sel.options).some((o) => o.value === prev)) {
        sel.value = prev;
      } else if (idx !== 1 && periods.length > 0) {
        sel.value = periods[0];
      }
    });

    if (!state.filters.period && periods.length > 0) {
      state.filters.period = periods[0];
    }

    const clusters = Array.from(new Set(state.data.cargo.map((r) => r.cluster).filter(Boolean))).sort();
    const ports = Array.from(new Set(state.data.cargo.map((r) => r.port_name).filter(Boolean))).sort();
    const directions = Array.from(new Set(state.data.cargo.map((r) => r.direction).filter(Boolean))).sort();
    const cargoGroups = Array.from(new Set(state.data.cargo.map((r) => r.group_level_1).filter(Boolean))).sort();

    fillSelect(els.dashCluster, clusters, "Усі кластери");
    fillSelect(els.dashPort, ports, "Усі порти");
    fillSelect(els.dashDirection, directions, "Усі напрямки");
    fillSelect(els.dashCargoGroup, cargoGroups, "Усі групи вантажів");
    fillSelect(els.berthPort, ports, "Усі порти");
    fillSelect(els.corCluster, clusters, "Усі кластери");
    fillSelect(els.corPort, ports, "Усі порти");
    fillSelect(els.repPort, ports, "Усі порти України");

    if (els.matUnit && els.matUnit.options.length === 0) {
      [
        { v: "kt", t: "тис. тонн" },
        { v: "t", t: "тонни" }
      ].forEach((u) => {
        const o = document.createElement("option");
        o.value = u.v;
        o.textContent = u.t;
        els.matUnit.appendChild(o);
      });
    }
  }

  function fillSelect(selectEl, items, defaultLabel) {
    if (!selectEl) return;
    const current = selectEl.value;
    selectEl.innerHTML = "";
    const def = document.createElement("option");
    def.value = "";
    def.textContent = defaultLabel;
    selectEl.appendChild(def);
    items.forEach((item) => {
      const opt = document.createElement("option");
      opt.value = item;
      opt.textContent = item;
      selectEl.appendChild(opt);
    });
    if (current && items.includes(current)) {
      selectEl.value = current;
    }
  }

  function renderCrossFilters() {
    if (!els.activeCrossFilters) return;
    els.activeCrossFilters.innerHTML = "";
    const entries = [
      ["port", "Порт"],
      ["cargo", "Вантаж"],
      ["ownership", "Власність"],
      ["operator", "Оператор"]
    ];
    entries.forEach(([key, label]) => {
      const val = state.crossFilters[key];
      if (!val) return;
      const chip = document.createElement("span");
      chip.className = "xf-chip";
      chip.innerHTML = `<span>${label}: <strong>${val}</strong></span><button type="button" aria-label="Прибрати фільтр">×</button>`;
      chip.querySelector("button").addEventListener("click", () => {
        state.crossFilters[key] = "";
        renderActivePage();
      });
      els.activeCrossFilters.appendChild(chip);
    });
  }

  function getFilteredCargo() {
    const selectedPeriod = (els.dashPeriod && els.dashPeriod.value) || state.filters.period || "";
    const cluster = (els.dashCluster && els.dashCluster.value) || "";
    const port = (els.dashPort && els.dashPort.value) || state.crossFilters.port || "";
    const direction = (els.dashDirection && els.dashDirection.value) || "";
    const cargoGroup = (els.dashCargoGroup && els.dashCargoGroup.value) || "";
    const q = (state.quickSearch || "").trim().toLowerCase();

    return state.data.cargo.filter((row) => {
      if (selectedPeriod && state.periodMode !== "all") {
        if (state.periodMode === "single" && row.period !== selectedPeriod) return false;
        if (state.periodMode === "ytd") {
          const year = selectedPeriod.slice(0, 4);
          if (!String(row.period || "").startsWith(year) || String(row.period) > String(selectedPeriod)) return false;
        }
      }
      if (cluster && row.cluster !== cluster) return false;
      if (port && row.port_name !== port) return false;
      if (direction && row.direction !== direction) return false;
      if (cargoGroup && row.group_level_1 !== cargoGroup) return false;
      if (state.crossFilters.cargo && row.cargo_name !== state.crossFilters.cargo) return false;
      if (state.crossFilters.ownership && row.ownership_type !== state.crossFilters.ownership) return false;
      if (state.crossFilters.operator && row.operator_name !== state.crossFilters.operator) return false;

      if (q) {
        const hay = [
          row.port_name,
          row.operator_name,
          row.cargo_name,
          row.group_level_1,
          row.ownership_type,
          row.direction
        ].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderDashboard() {
    renderCrossFilters();
    const rows = getFilteredCargo();

    const totalVol = rows.reduce((acc, r) => acc + (Number(r.volume) || 0), 0);
    const totalPrev = rows.reduce((acc, r) => acc + (Number(r.prev_year) || 0), 0);
    const exportVol = rows
      .filter((r) => String(r.direction || "").toLowerCase().includes("експорт"))
      .reduce((acc, r) => acc + (Number(r.volume) || 0), 0);
    const teuVol = rows.reduce((acc, r) => acc + (Number(r.teu) || 0), 0);
    const vesselsCount = rows.reduce((acc, r) => acc + (Number(r.vessels) || 0), 0);

    const uniqueOps = new Set(rows.map((r) => r.operator_name).filter(Boolean));
    const exportShare = totalVol > 0 ? (exportVol / totalVol) * 100 : 0;
    const avgBatch = vesselsCount > 0 ? totalVol / vesselsCount : 0;
    const yoyPct = totalPrev > 0 ? ((totalVol - totalPrev) / totalPrev) * 100 : null;

    if (els.kpiPeriodBadge) {
      els.kpiPeriodBadge.textContent =
        state.periodMode === "ytd" ? "YTD" : state.periodMode === "all" ? "Весь період" : "Місяць";
    }
    if (els.kpiVolume) els.kpiVolume.textContent = totalVol.toFixed(2);
    if (els.kpiYoyMom) {
      if (yoyPct === null) {
        els.kpiYoyMom.textContent = "YoY: —";
      } else {
        const sign = yoyPct >= 0 ? "+" : "";
        els.kpiYoyMom.textContent = `YoY: ${sign}${yoyPct.toFixed(1)}%`;
      }
    }
    if (els.kpiVessels) els.kpiVessels.textContent = String(Math.round(vesselsCount));
    if (els.kpiAvgBatch) els.kpiAvgBatch.textContent = avgBatch.toFixed(2) + " тис. т";
    if (els.kpiExportShare) els.kpiExportShare.textContent = exportShare.toFixed(1) + "%";
    if (els.kpiExportVol) els.kpiExportVol.textContent = exportVol.toFixed(2) + " тис. т";
    if (els.kpiTeu) els.kpiTeu.textContent = String(Math.round(teuVol));
    if (els.kpiActiveOps) els.kpiActiveOps.textContent = String(uniqueOps.size);

    const opMap = new Map();
    rows.forEach((r) => {
      const key = `${r.operator_name || "Не вказано"}||${r.port_name || ""}`;
      if (!opMap.has(key)) {
        opMap.set(key, {
          operator_name: r.operator_name || "Не вказано",
          port_name: r.port_name || "—",
          ownership_type: r.ownership_type || "—",
          volume: 0,
          prev_year: 0
        });
      }
      const item = opMap.get(key);
      item.volume += Number(r.volume) || 0;
      item.prev_year += Number(r.prev_year) || 0;
    });

    const opList = Array.from(opMap.values()).map((o) => ({
      ...o,
      yoy_pct: o.prev_year > 0 ? ((o.volume - o.prev_year) / o.prev_year) * 100 : null,
      share: totalVol > 0 ? (o.volume / totalVol) * 100 : 0
    }));

    opList.sort((a, b) => {
      const f = state.sortField;
      const av = a[f];
      const bv = b[f];
      if (typeof av === "string" || typeof bv === "string") {
        const cmp = String(av || "").localeCompare(String(bv || ""), "uk");
        return state.sortDir === "asc" ? cmp : -cmp;
      }
      const na = av === null || av === undefined ? -Infinity : Number(av);
      const nb = bv === null || bv === undefined ? -Infinity : Number(bv);
      return state.sortDir === "asc" ? na - nb : nb - na;
    });

    if (els.kpiTopOpShare) {
      const leader = opList.length > 0 ? opList[0] : null;
      els.kpiTopOpShare.textContent = leader
        ? `Лідер: ${leader.operator_name} (${leader.share.toFixed(1)}%)`
        : "Лідер: —";
    }

    if (els.dashOperatorsBody) {
      els.dashOperatorsBody.innerHTML = "";
      if (opList.length === 0) {
        els.dashOperatorsBody.innerHTML = '<tr><td colspan="7" class="empty-cell">Немає даних для відображення</td></tr>';
      } else {
        opList.slice(0, 50).forEach((op) => {
          const tr = document.createElement("tr");
          tr.className = "clickable-row" + (state.crossFilters.operator === op.operator_name ? " is-selected" : "");
          const yoyText = op.yoy_pct === null ? "—" : `${op.yoy_pct >= 0 ? "+" : ""}${op.yoy_pct.toFixed(1)}%`;
          const yoyClass = op.yoy_pct === null ? "delta-neutral" : op.yoy_pct >= 0 ? "delta-pos" : "delta-neg";
          tr.innerHTML = `
            <td>${op.operator_name}</td>
            <td>${op.port_name}</td>
            <td><span class="pill-tag">${op.ownership_type}</span></td>
            <td class="num">${op.volume.toFixed(2)}</td>
            <td class="num">${op.prev_year.toFixed(2)}</td>
            <td class="num ${yoyClass}">${yoyText}</td>
            <td class="num">
              <div class="bar-cell">
                <span>${op.share.toFixed(1)}%</span>
                <span class="mini-bar-track"><span class="mini-bar-fill" style="width:${Math.min(100, op.share)}%"></span></span>
              </div>
            </td>
          `;
          tr.addEventListener("click", () => {
            state.crossFilters.operator =
              state.crossFilters.operator === op.operator_name ? "" : op.operator_name;
            renderDashboard();
          });
          els.dashOperatorsBody.appendChild(tr);
        });
      }
    }

    if (els.dashOperatorsFoot) {
      els.dashOperatorsFoot.innerHTML = `
        <tr class="total-row">
          <td colspan="3">Разом за обраним зрізом</td>
          <td class="num">${totalVol.toFixed(2)}</td>
          <td class="num">${totalPrev.toFixed(2)}</td>
          <td class="num">${yoyPct === null ? "—" : `${yoyPct >= 0 ? "+" : ""}${yoyPct.toFixed(1)}%`}</td>
          <td class="num">100.0%</td>
        </tr>
      `;
    }

    renderDashboardCharts(rows);
  }

  function renderDashboardCharts(rows) {
    if (typeof Chart === "undefined") return;

    const portTotals = new Map();
    rows.forEach((r) => {
      const p = r.port_name || "Інше";
      portTotals.set(p, (portTotals.get(p) || 0) + (Number(r.volume) || 0));
    });
    const sortedPorts = Array.from(portTotals.entries()).sort((a, b) => b[1] - a[1]);

    upsertChart("portsBar", "chartPortsBar", {
      type: "bar",
      data: {
        labels: sortedPorts.map((x) => x[0]),
        datasets: [
          {
            label: "Вантажообіг, тис. т",
            data: sortedPorts.map((x) => Number(x[1].toFixed(2))),
            backgroundColor: "#0f4c81",
            borderRadius: 5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_evt, elements) => {
          if (elements && elements.length > 0) {
            const label = sortedPorts[elements[0].index]?.[0];
            if (label) {
              state.crossFilters.port = state.crossFilters.port === label ? "" : label;
              renderDashboard();
            }
          }
        }
      }
    });

    const cargoTotals = new Map();
    rows.forEach((r) => {
      const c = r.cargo_name || "Інші вантажі";
      cargoTotals.set(c, (cargoTotals.get(c) || 0) + (Number(r.volume) || 0));
    });
    const topCargo = Array.from(cargoTotals.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8);

    upsertChart("cargoMix", "chartCargoMix", {
      type: "bar",
      data: {
        labels: topCargo.map((x) => x[0]),
        datasets: [
          {
            label: "Обсяг, тис. т",
            data: topCargo.map((x) => Number(x[1].toFixed(2))),
            backgroundColor: "#0ea5e9",
            borderRadius: 5
          }
        ]
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_evt, elements) => {
          if (elements && elements.length > 0) {
            const label = topCargo[elements[0].index]?.[0];
            if (label) {
              state.crossFilters.cargo = state.crossFilters.cargo === label ? "" : label;
              renderDashboard();
            }
          }
        }
      }
    });

    const monthTotals = new Map();
    const monthPrevTotals = new Map();
    state.data.cargo.forEach((r) => {
      const per = r.period || "—";
      monthTotals.set(per, (monthTotals.get(per) || 0) + (Number(r.volume) || 0));
      monthPrevTotals.set(per, (monthPrevTotals.get(per) || 0) + (Number(r.prev_year) || 0));
    });
    const sortedMonths = Array.from(monthTotals.keys()).sort();

    const trendDatasets =
      state.trendMode === "total_yoy"
        ? [
            {
              label: "Поточний період, тис. т",
              data: sortedMonths.map((m) => Number((monthTotals.get(m) || 0).toFixed(2))),
              borderColor: "#0f4c81",
              backgroundColor: "rgba(15, 76, 129, 0.15)",
              fill: true,
              tension: 0.3
            },
            {
              label: "Попередній рік, тис. т",
              data: sortedMonths.map((m) => Number((monthPrevTotals.get(m) || 0).toFixed(2))),
              borderColor: "#94a3b8",
              borderDash: [5, 5],
              fill: false,
              tension: 0.3
            }
          ]
        : [
            {
              label: "Вантажообіг по періодах, тис. т",
              data: sortedMonths.map((m) => Number((monthTotals.get(m) || 0).toFixed(2))),
              borderColor: "#0284c7",
              backgroundColor: "rgba(2, 132, 199, 0.16)",
              fill: true,
              tension: 0.3
            }
          ];

    upsertChart("monthlyTrend", "chartMonthlyTrend", {
      type: "line",
      data: {
        labels: sortedMonths,
        datasets: trendDatasets
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_evt, elements) => {
          if (elements && elements.length > 0) {
            const clickedPeriod = sortedMonths[elements[0].index];
            if (clickedPeriod && els.dashPeriod) {
              els.dashPeriod.value = clickedPeriod;
              state.filters.period = clickedPeriod;
              renderDashboard();
            }
          }
        }
      }
    });

    const ownTotals = new Map();
    rows.forEach((r) => {
      const o = r.ownership_type || "Не вказано";
      ownTotals.set(o, (ownTotals.get(o) || 0) + (Number(r.volume) || 0));
    });
    const ownEntries = Array.from(ownTotals.entries());

    upsertChart("ownershipDoughnut", "chartOwnershipDoughnut", {
      type: "doughnut",
      data: {
        labels: ownEntries.map((x) => x[0]),
        datasets: [
          {
            data: ownEntries.map((x) => Number(x[1].toFixed(2))),
            backgroundColor: ["#0f4c81", "#0ea5e9", "#10b981", "#f59e0b", "#6366f1", "#64748b"]
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_evt, elements) => {
          if (elements && elements.length > 0) {
            const label = ownEntries[elements[0].index]?.[0];
            if (label) {
              state.crossFilters.ownership = state.crossFilters.ownership === label ? "" : label;
              renderDashboard();
            }
          }
        }
      }
    });
  }

  function upsertChart(key, canvasId, config) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    if (state.charts[key]) {
      state.charts[key].destroy();
    }
    state.charts[key] = new Chart(canvas.getContext("2d"), config);
  }

  function renderBerths() {
    const p = els.berthPeriod ? els.berthPeriod.value : "";
    const port = els.berthPort ? els.berthPort.value : "";
    const cargoFilter = (els.berthCargo ? els.berthCargo.value : "").trim().toLowerCase();

    const filteredBerths = state.data.berths.filter((b) => {
      if (p && b.period !== p) return false;
      if (port && b.port_name !== port) return false;
      if (cargoFilter && !String(b.cargo_name || "").toLowerCase().includes(cargoFilter)) return false;
      return true;
    });
    const filteredCalls = state.data.shipCalls.filter((c) => {
      if (p && c.period !== p) return false;
      if (port && c.port_name !== port) return false;
      if (cargoFilter && !String(c.cargo_name || "").toLowerCase().includes(cargoFilter)) return false;
      return true;
    });

    const ton = filteredBerths.reduce((s, r) => s + (Number(r.volume) || 0), 0);
    const berthNames = new Set(filteredBerths.map((r) => r.berth_name || r.berth_code).filter(Boolean));
    const callsCount = filteredCalls.length;
    const avgPerBerth = berthNames.size > 0 ? ton / berthNames.size : 0;

    if (els.berthKpiTonnage) els.berthKpiTonnage.textContent = ton.toFixed(2);
    if (els.berthKpiCount) els.berthKpiCount.textContent = String(berthNames.size);
    if (els.berthKpiCalls) els.berthKpiCalls.textContent = String(callsCount);
    if (els.berthKpiAvgPerBerth) els.berthKpiAvgPerBerth.textContent = avgPerBerth.toFixed(2) + " тис. т";

    if (els.berthTableBody) {
      els.berthTableBody.innerHTML = filteredBerths.length
        ? filteredBerths
            .slice(0, 100)
            .map(
              (b) => `<tr>
                <td>${b.port_name || "—"}</td>
                <td>${b.berth_name || b.berth_code || "—"}</td>
                <td>${b.operator_name || "—"}</td>
                <td>${b.cargo_name || "—"}</td>
                <td class="num">${(Number(b.volume) || 0).toFixed(2)}</td>
              </tr>`
            )
            .join("")
        : '<tr><td colspan="5" class="empty-cell">Немає даних по причалах</td></tr>';
    }

    if (els.shipCallsTableBody) {
      els.shipCallsTableBody.innerHTML = filteredCalls.length
        ? filteredCalls
            .slice(0, 100)
            .map(
              (c) => `<tr>
                <td>${c.period || c.call_date || "—"}</td>
                <td>${c.port_name || "—"}</td>
                <td>${c.vessel_name || c.flag || "—"}</td>
                <td>${c.cargo_name || "—"}</td>
                <td class="num">${(Number(c.tonnage) || 0).toFixed(0)}</td>
              </tr>`
            )
            .join("")
        : '<tr><td colspan="5" class="empty-cell">Немає даних по суднозаходах</td></tr>';
    }
  }

  function renderMatrix() {
    if (!els.matrixThead || !els.matrixTbody || !els.matrixTfoot) return;
    const per = els.matPeriod ? els.matPeriod.value : "";
    const rowDim = els.matRowDim ? els.matRowDim.value : "port_name";
    const colDim = els.matColDim ? els.matColDim.value : "direction";
    const unitMult = els.matUnit && els.matUnit.value === "t" ? 1000 : 1;
    const heatmap = Boolean(els.matHeatmapChk && els.matHeatmapChk.checked);

    const rows = state.data.cargo.filter((r) => (!per ? true : r.period === per));
    const rowKeys = Array.from(new Set(rows.map((r) => r[rowDim] || "—"))).sort();
    const colKeys =
      colDim === "none"
        ? ["Усього"]
        : Array.from(new Set(rows.map((r) => r[colDim] || "—"))).sort();

    const cellMap = new Map();
    let maxVal = 0;
    rows.forEach((r) => {
      const rk = r[rowDim] || "—";
      const ck = colDim === "none" ? "Усього" : r[colDim] || "—";
      const k = `${rk}||${ck}`;
      const nextVal = (cellMap.get(k) || 0) + (Number(r.volume) || 0) * unitMult;
      cellMap.set(k, nextVal);
      if (nextVal > maxVal) maxVal = nextVal;
    });

    els.matrixThead.innerHTML = `<tr><th>${rowDim}</th>${colKeys.map((c) => `<th class="num">${c}</th>`).join("")}<th class="num">Разом</th></tr>`;

    let grandTotal = 0;
    const colTotals = new Array(colKeys.length).fill(0);

    els.matrixTbody.innerHTML = rowKeys.length
      ? rowKeys
          .map((rk) => {
            let rowSum = 0;
            const cellsHtml = colKeys
              .map((ck, idx) => {
                const v = cellMap.get(`${rk}||${ck}`) || 0;
                rowSum += v;
                colTotals[idx] += v;
                const alpha = heatmap && maxVal > 0 ? Math.min(0.45, (v / maxVal) * 0.45) : 0;
                const styleAttr = alpha > 0 ? ` style="background:rgba(14,165,233,${alpha.toFixed(2)});"` : "";
                return `<td class="num"${styleAttr}>${v.toFixed(2)}</td>`;
              })
              .join("");
            grandTotal += rowSum;
            return `<tr><td>${rk}</td>${cellsHtml}<td class="num col-total">${rowSum.toFixed(2)}</td></tr>`;
          })
          .join("")
      : `<tr><td colspan="${colKeys.length + 2}" class="empty-cell">Немає даних для матриці</td></tr>`;

    els.matrixTfoot.innerHTML = `<tr class="total-row"><td>Разом</td>${colTotals
      .map((t) => `<td class="num">${t.toFixed(2)}</td>`)
      .join("")}<td class="num">${grandTotal.toFixed(2)}</td></tr>`;
  }

  function renderCorridors() {
    const cluster = els.corCluster ? els.corCluster.value : "";
    const port = els.corPort ? els.corPort.value : "";
    const filteredCor = state.data.corridors.filter((r) => {
      if (cluster && r.cluster && r.cluster !== cluster) return false;
      if (port && r.port_name && r.port_name !== port) return false;
      return true;
    });

    const totalVol = filteredCor.reduce((s, r) => s + (Number(r.total_volume || r.volume) || 0), 0);
    const grainVol = filteredCor.reduce((s, r) => s + (Number(r.grain_volume) || 0), 0);
    const vessels = filteredCor.reduce((s, r) => s + (Number(r.vessels) || 0), 0);
    const grainShare = totalVol > 0 ? (grainVol / totalVol) * 100 : 0;

    if (els.corKpiTotal) els.corKpiTotal.textContent = totalVol.toFixed(1);
    if (els.corKpiGrain) els.corKpiGrain.textContent = grainVol.toFixed(1);
    if (els.corKpiGrainShare) els.corKpiGrainShare.textContent = `Частка зерна: ${grainShare.toFixed(1)}%`;
    if (els.corKpiVessels) els.corKpiVessels.textContent = String(Math.round(vessels));

    const attacks = state.data.attacks || [];
    const lastAtk = attacks.length ? attacks[attacks.length - 1] : null;
    if (els.corKpiAttacks) {
      els.corKpiAttacks.textContent = lastAtk
        ? `${lastAtk.objects_total || 0} / ${lastAtk.vessels_total || 0}`
        : "0 / 0";
    }
    if (els.corKpiCasualties) {
      els.corKpiCasualties.textContent = `Постраждалих: ${lastAtk ? lastAtk.casualties_total || 0 : 0}`;
    }

    if (els.attacksTableBody) {
      els.attacksTableBody.innerHTML = attacks.length
        ? attacks
            .map(
              (a) => `<tr>
                <td>${a.event_date || a.date || "—"}</td>
                <td class="num">${a.objects_total || 0}</td>
                <td class="num">${a.objects_delta || 0}</td>
                <td class="num">${a.vessels_total || 0}</td>
                <td class="num">${a.vessels_delta || 0}</td>
                <td class="num">${a.casualties_total || 0}</td>
                <td class="num">${a.casualties_delta || 0}</td>
              </tr>`
            )
            .join("")
        : '<tr><td colspan="7" class="empty-cell">Немає зафіксованих подій</td></tr>';
    }
  }

  function renderReports() {
    if (!els.reportThead || !els.reportTbody || !els.reportTfoot) return;
    const per = els.repPeriod ? els.repPeriod.value : "";
    const port = els.repPort ? els.repPort.value : "";
    const rows = state.data.cargo.filter((r) => {
      if (per && r.period !== per) return false;
      if (port && r.port_name !== port) return false;
      return true;
    });

    const opMap = new Map();
    rows.forEach((r) => {
      const name = r.operator_name || "Не вказано";
      opMap.set(name, (opMap.get(name) || 0) + (Number(r.volume) || 0));
    });
    const total = Array.from(opMap.values()).reduce((a, b) => a + b, 0);
    const ranked = Array.from(opMap.entries())
      .map(([name, vol]) => ({ name, vol, share: total > 0 ? (vol / total) * 100 : 0 }))
      .sort((a, b) => b.vol - a.vol);

    const cr3 = ranked.slice(0, 3).reduce((s, x) => s + x.share, 0);
    const cr5 = ranked.slice(0, 5).reduce((s, x) => s + x.share, 0);
    const hhi = ranked.reduce((s, x) => s + x.share * x.share, 0);

    if (els.repOpsCount) els.repOpsCount.textContent = String(ranked.length);
    if (els.repCr3) els.repCr3.textContent = cr3.toFixed(1) + "%";
    if (els.repCr5) els.repCr5.textContent = cr5.toFixed(1) + "%";
    if (els.repHhi) els.repHhi.textContent = String(Math.round(hhi));
    if (els.repHhiDesc) {
      els.repHhiDesc.textContent = hhi < 1500 ? "Помірна концентрація" : hhi < 2500 ? "Середня концентрація" : "Висока концентрація";
    }

    els.reportThead.innerHTML = '<tr><th>#</th><th>Оператор</th><th class="num">Обсяг, тис. т</th><th class="num">Частка, %</th></tr>';
    els.reportTbody.innerHTML = ranked.length
      ? ranked
          .map(
            (item, idx) =>
              `<tr><td>${idx + 1}</td><td>${item.name}</td><td class="num">${item.vol.toFixed(2)}</td><td class="num">${item.share.toFixed(2)}%</td></tr>`
          )
          .join("")
      : '<tr><td colspan="4" class="empty-cell">Немає даних для звіту</td></tr>';
    els.reportTfoot.innerHTML = `<tr class="total-row"><td colspan="2">Разом</td><td class="num">${total.toFixed(2)}</td><td class="num">100.00%</td></tr>`;
  }

  function renderDirectories() {
    if (els.notesTableBody) {
      els.notesTableBody.innerHTML = state.data.notes.length
        ? state.data.notes
            .map(
              (n) => `<tr>
                <td>${n.period || "—"}</td>
                <td>${n.port_name || "—"}</td>
                <td>${n.operator_name || "—"}</td>
                <td>${n.reasons || n.reason || "—"}</td>
                <td>${n.actions || n.work_done || "—"}</td>
              </tr>`
            )
            .join("")
        : '<tr><td colspan="5" class="empty-cell">Немає приміток операторів</td></tr>';
    }

    if (els.operatorsDictBody) {
      els.operatorsDictBody.innerHTML = state.data.operatorsDict.length
        ? state.data.operatorsDict
            .map(
              (d, idx) => `<tr>
                <td>${d.id || idx + 1}</td>
                <td>${d.raw_name || d.name || "—"}</td>
                <td>${d.canonical_name || d.name || "—"}</td>
                <td>${d.port_name || "—"}</td>
                <td>${d.ownership_type || "—"}</td>
              </tr>`
            )
            .join("")
        : '<tr><td colspan="5" class="empty-cell">Довідник операторів порожній</td></tr>';
    }

    if (els.periodsSummaryBody) {
      const pMap = new Map();
      state.data.cargo.forEach((r) => {
        const p = r.period || "—";
        if (!pMap.has(p)) pMap.set(p, { count: 0, vol: 0 });
        const entry = pMap.get(p);
        entry.count += 1;
        entry.vol += Number(r.volume) || 0;
      });
      const pEntries = Array.from(pMap.entries()).sort((a, b) => String(b[0]).localeCompare(String(a[0])));
      els.periodsSummaryBody.innerHTML = pEntries.length
        ? pEntries
            .map(
              ([p, info]) =>
                `<tr><td>${p}</td><td class="num">${info.count}</td><td class="num">${info.vol.toFixed(2)}</td></tr>`
            )
            .join("")
        : '<tr><td colspan="3" class="empty-cell">Немає періодів</td></tr>';
    }
  }

  function renderActivePage() {
    switch (state.activePage) {
      case "dashboard":
        renderDashboard();
        break;
      case "berths":
        renderBerths();
        break;
      case "matrix":
        renderMatrix();
        break;
      case "corridors":
        renderCorridors();
        break;
      case "reports":
        renderReports();
        break;
      case "directories":
        renderDirectories();
        break;
      default:
        break;
    }
  }

  function exportCsvFromTable(tableEl, filename) {
    if (!tableEl) return;
    const rows = Array.from(tableEl.querySelectorAll("tr"));
    const csv = rows
      .map((tr) =>
        Array.from(tr.querySelectorAll("th,td"))
          .map((cell) => `"${String(cell.innerText || "").replace(/"/g, '""').trim()}"`)
          .join(";")
      )
      .join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function handleFileImport(commitToState) {
    const file = els.xlsxFileInput && els.xlsxFileInput.files && els.xlsxFileInput.files[0];
    if (!file) {
      if (els.importLog) els.importLog.textContent = "Оберіть файл для перевірки або завантаження.";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "");
      const ext = file.name.split(".").pop().toLowerCase();
      if (ext === "json") {
        try {
          const parsed = JSON.parse(text);
          const records = Array.isArray(parsed) ? parsed : Array.isArray(parsed.cargo) ? parsed.cargo : [];
          if (commitToState && records.length > 0) {
            state.data.cargo = state.data.cargo.concat(records);
            populateSelectors();
            renderActivePage();
          }
          if (els.importLog) {
            els.importLog.textContent = `Файл ${file.name}: знайдено ${records.length} записів. Статус: ${commitToState ? "додано до сесії" : "перевірено"}.`;
          }
        } catch (e) {
          if (els.importLog) els.importLog.textContent = "Помилка парсингу JSON: " + e.message;
        }
        return;
      }

      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (els.importLog) {
        els.importLog.textContent = `Файл ${file.name} (${(file.size / 1024).toFixed(1)} КБ): виявлено ${Math.max(0, lines.length - 1)} рядків даних. Статус: ${commitToState ? "підготовлено до роботи" : "перевірено"}.`;
      }
    };
    reader.readAsText(file);
  }

  function bindEvents() {
    if (els.skipSplashBtn) {
      els.skipSplashBtn.addEventListener("click", hideSplash);
    }

    if (els.loginForm) {
      els.loginForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (els.authError) {
          els.authError.style.display = "none";
          els.authError.textContent = "";
        }

        const email = ((els.accessEmail && els.accessEmail.value) || "").trim();
        const password = ((els.accessPassword && els.accessPassword.value) || "").trim();

        const client = window.supabaseClient || window.sbClient || null;
        const cfg = window.APP_CONFIG || {};

        if (client && typeof client.signIn === "function" && cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) {
          try {
            const res = await client.signIn(email, password);
            if (res && res.error) {
              if (els.authError) {
                els.authError.textContent = res.error.message || "Помилка автентифікації.";
                els.authError.style.display = "block";
              }
              return;
            }
            state.user = res?.user || { email };
          } catch (err) {
            if (els.authError) {
              els.authError.textContent = err?.message || "Не вдалося виконати вхід.";
              els.authError.style.display = "block";
            }
            return;
          }
        } else {
          state.user = { email: email || "analyst@miwt.gov.ua" };
        }

        switchPage("dashboard");
        await loadData(true);
      });
    }

    if (els.logoutBtn) {
      els.logoutBtn.addEventListener("click", async () => {
        const client = window.supabaseClient || window.sbClient || null;
        if (client && typeof client.signOut === "function") {
          try {
            await client.signOut();
          } catch (_) {}
        }
        state.user = null;
        setAuthView(false);
      });
    }

    if (els.reloadDbBtn) {
      els.reloadDbBtn.addEventListener("click", () => loadData(true));
    }

    if (els.themeSelect) {
      els.themeSelect.addEventListener("change", () => {
        document.body.className = els.themeSelect.value || "theme-light";
      });
    }

    if (els.navMenu) {
      els.navMenu.addEventListener("click", (e) => {
        const btn = e.target.closest(".nav-btn");
        if (btn && btn.dataset.page) {
          switchPage(btn.dataset.page);
        }
      });
    }

    if (els.globalQuickSearch) {
      els.globalQuickSearch.addEventListener("input", () => {
        state.quickSearch = els.globalQuickSearch.value || "";
        renderActivePage();
      });
    }

    if (els.resetAllFiltersBtn) {
      els.resetAllFiltersBtn.addEventListener("click", () => {
        state.crossFilters = { port: "", cargo: "", ownership: "", operator: "" };
        state.quickSearch = "";
        if (els.globalQuickSearch) els.globalQuickSearch.value = "";
        [els.dashCluster, els.dashPort, els.dashDirection, els.dashCargoGroup].forEach((s) => {
          if (s) s.value = "";
        });
        renderActivePage();
      });
    }

    document.querySelectorAll("[data-period-mode]").forEach((chip) => {
      chip.addEventListener("click", () => {
        state.periodMode = chip.dataset.periodMode || "single";
        document.querySelectorAll("[data-period-mode]").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        renderDashboard();
      });
    });

    document.querySelectorAll("[data-trend-mode]").forEach((tab) => {
      tab.addEventListener("click", () => {
        state.trendMode = tab.dataset.trendMode || "directions";
        document.querySelectorAll("[data-trend-mode]").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        renderDashboard();
      });
    });

    [els.dashPeriod, els.dashCluster, els.dashPort, els.dashDirection, els.dashCargoGroup].forEach((sel) => {
      if (sel) {
        sel.addEventListener("change", () => {
          if (sel === els.dashPeriod) state.filters.period = sel.value;
          renderDashboard();
        });
      }
    });

    document.querySelectorAll("#dashOperatorsTable th.sortable").forEach((th) => {
      th.addEventListener("click", () => {
        const field = th.dataset.sort;
        if (!field) return;
        if (state.sortField === field) {
          state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
        } else {
          state.sortField = field;
          state.sortDir = "desc";
        }
        renderDashboard();
      });
    });

    if (els.exportDashOpsXlsxBtn) {
      els.exportDashOpsXlsxBtn.addEventListener("click", () => {
        exportCsvFromTable(document.getElementById("dashOperatorsTable"), "dataport_operators.csv");
      });
    }

    if (els.exportMatrixXlsxBtn) {
      els.exportMatrixXlsxBtn.addEventListener("click", () => {
        exportCsvFromTable(document.getElementById("matrixTable"), "dataport_matrix.csv");
      });
    }

    if (els.exportMatrixPdfBtn || els.downloadReportPdfBtn) {
      const printHandler = () => window.print();
      if (els.exportMatrixPdfBtn) els.exportMatrixPdfBtn.addEventListener("click", printHandler);
      if (els.downloadReportPdfBtn) els.downloadReportPdfBtn.addEventListener("click", printHandler);
    }

    if (els.downloadReportXlsxBtn) {
      els.downloadReportXlsxBtn.addEventListener("click", () => {
        exportCsvFromTable(document.getElementById("reportTable"), "dataport_concentration_report.csv");
      });
    }

    if (els.previewOnlyBtn) {
      els.previewOnlyBtn.addEventListener("click", () => handleFileImport(false));
    }
    if (els.parseAndSaveBtn) {
      els.parseAndSaveBtn.addEventListener("click", () => handleFileImport(true));
    }

    [els.berthPeriod, els.berthPort].forEach((s) => s && s.addEventListener("change", renderBerths));
    if (els.berthCargo) els.berthCargo.addEventListener("input", renderBerths);

    [els.matPeriod, els.matUnit, els.matRowDim, els.matColDim, els.matMetric, els.matHeatmapChk].forEach(
      (s) => s && s.addEventListener("change", renderMatrix)
    );
    [els.corCluster, els.corPort, els.corMetric].forEach((s) => s && s.addEventListener("change", renderCorridors));
    [els.repPeriod, els.repPort, els.repType].forEach((s) => s && s.addEventListener("change", renderReports));

    document.querySelectorAll(".subtab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetId = btn.dataset.subtab;
        document.querySelectorAll(".subtab-btn").forEach((b) => b.classList.remove("active"));
        document.querySelectorAll(".subtab-panel").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        const panel = document.getElementById(targetId);
        if (panel) panel.classList.add("active");
      });
    });
  }

  document.addEventListener("DOMContentLoaded", async () => {
    cacheElements();
    setAuthView(false);
    initPortScene();
    bindEvents();

    setTimeout(hideSplash, 300);
    await loadData(false);
  });
})();
