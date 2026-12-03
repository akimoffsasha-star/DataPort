// Основна логіка інтерфейсу DataPort (JS + HTML + Supabase)
(function () {
  const cfg = window.APP_CONFIG || {};
  const DB = window.DataPortDB;

  // Екранування всього, що потрапляє у innerHTML (дані з БД і Excel — недовірені)
  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, ch => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]
    ));
  }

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

  // Без налаштованого Supabase працює демо-режим (без входу та без реальних даних)
  function isAuthed() {
    return !DB.isSupabaseConfigured() || DB.hasSession();
  }

  function hideSplash() {
    const sp = document.getElementById("splashScreen");
    if (sp) sp.classList.add("is-hidden");
  }

  function showAuth(errText = "") {
    document.getElementById("appShell").classList.remove("visible");
    document.getElementById("authGate").style.display = "flex";
    const errEl = document.getElementById("authError");
    if (errText) {
      errEl.textContent = errText;
      errEl.style.display = "block";
    } else {
      errEl.style.display = "none";
    }
  }

  async function showApp() {
    document.getElementById("authGate").style.display = "none";
    document.getElementById("appShell").classList.add("visible");
    await refreshAllData();
  }

  function showNotice(msg) {
    const el = document.getElementById("globalNotice");
    if (!el) return;
    el.textContent = msg;
    el.style.display = msg ? "block" : "none";
  }

  async function refreshAllData() {
    try {
      const data = await DB.loadAllData();
      state.source = data.source;
      state.cargoView = data.cargoView;
      state.vessels = data.vessels;
      state.notes = data.notes;
      state.operators = data.operators;
      state.corridorsCargo = data.corridorsCargo;
      state.corridorsVessels = data.corridorsVessels;
      state.corridorsAttacks = data.corridorsAttacks;
      state.shipCalls = data.shipCalls || [];
      state.cargoByBerth = data.cargoByBerth || [];

      const badge = document.getElementById("dbStatusBadge");
      if (data.source === "supabase") {
        const u = DB.getUser();
        badge.textContent = `🟢 Supabase · ${u ? u.email : ""} (${u ? u.role : ""})`;
        showNotice("");
      } else {
        badge.textContent = "🟡 Локальні демо-дані (налаштуйте config.js)";
        showNotice("Увага: у config.js ще не вказано ключі Supabase — відображаються локальні демо-дані.");
      }

      populateDashboardFilters();
      renderDashboard();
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
      showNotice(`Помилка завантаження даних: ${err.message}`);
    }
  }

  function renderChart(key, canvasId, config) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === "undefined") return;
    if (charts[key]) charts[key].destroy();
    charts[key] = new Chart(canvas.getContext("2d"), config);
  }

  // --- 1. DASHBOARD ---
  function populateDashboardFilters() {
    const periods = [...new Set(state.cargoView.map(r => r.period_str).filter(Boolean))].sort().reverse();
    const clusters = [...new Set(state.cargoView.map(r => r.cluster).filter(Boolean))].sort();
    const ports = [...new Set(state.cargoView.map(r => r.port_name).filter(Boolean))].sort();
    const dirs = [...new Set(state.cargoView.map(r => r.direction).filter(Boolean))].sort();

    const pSel = document.getElementById("dashPeriod");
    const prevP = pSel.value;
    pSel.innerHTML = periods.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
    if (periods.includes(prevP)) pSel.value = prevP;

    const cSel = document.getElementById("dashCluster");
    cSel.innerHTML = `<option value="">Усі кластери</option>` + clusters.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");

    const portSel = document.getElementById("dashPort");
    portSel.innerHTML = `<option value="">Усі порти</option>` + ports.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join("");

    const dSel = document.getElementById("dashDirection");
    dSel.innerHTML = `<option value="">Усі напрямки</option>` + dirs.map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join("");
  }

  function renderDashboard() {
    const period = document.getElementById("dashPeriod").value;
    const cluster = document.getElementById("dashCluster").value;
    const port = document.getElementById("dashPort").value;
    const dir = document.getElementById("dashDirection").value;

    const matchBase = r =>
      (!cluster || r.cluster === cluster) &&
      (!port || r.port_name === port) &&
      (!dir || r.direction === dir);

    const tonsRows = state.cargoView.filter(r => r.unit === "тис. тонн" && (!period || r.period_str === period) && matchBase(r));
    const teuRows = state.cargoView.filter(r => r.unit === "TEU" && (!period || r.period_str === period) && matchBase(r));
    const vRows = state.vessels.filter(v => (!period || v.period_str === period) && (!cluster || v.cluster === cluster) && (!port || v.port_name === port));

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
    if (prevY > 0) deltaParts.push(`${(((totVol / prevY) - 1) * 100) >= 0 ? "+" : ""}${(((totVol / prevY) - 1) * 100).toFixed(1)}% YoY`);
    if (prevM > 0) deltaParts.push(`${(((totVol / prevM) - 1) * 100) >= 0 ? "+" : ""}${(((totVol / prevM) - 1) * 100).toFixed(1)}% MoM`);
    setText("kpiYoyMom", deltaParts.length ? deltaParts.join(" · ") : "Немає бази порівняння");

    setText("kpiVessels", fmtInt(totVessels));
    setText("kpiAvgBatch", `${fmt2(avgBatch)} тис. т`);
    setText("kpiExportShare", `${expShare.toFixed(1)}%`);
    setText("kpiExportVol", `${fmt2(expVol)} тис. т`);
    setText("kpiTeu", fmtInt(totTeu));

    // Chart 1: Ports stacked by direction
    const ports = [...new Set(tonsRows.map(r => r.port_name))];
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
          data: ports.map(p => tonsRows.filter(r => r.port_name === p && r.direction === d).reduce((s, r) => s + Number(r.volume || 0), 0)),
          backgroundColor: dirPalette[d]
        }))
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { x: { stacked: true }, y: { stacked: true } }
      }
    });

    // Chart 2: Ownership doughnut
    const ownTypes = [...new Set(tonsRows.map(r => r.ownership_type || "Не визначено"))];
    renderChart("ownership", "chartOwnershipDoughnut", {
      type: "doughnut",
      data: {
        labels: ownTypes,
        datasets: [{
          data: ownTypes.map(ot => tonsRows.filter(r => (r.ownership_type || "Не визначено") === ot).reduce((s, r) => s + Number(r.volume || 0), 0)),
          backgroundColor: ["#0f4c81", "#0ea5e9", "#10b981", "#94a3b8"]
        }]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });

    // Chart 3: Monthly trend
    const trendRows = state.cargoView.filter(r => r.unit === "тис. тонн" && matchBase(r));
    const trendPeriods = [...new Set(trendRows.map(r => r.period_str))].sort();
    renderChart("monthlyTrend", "chartMonthlyTrend", {
      type: "line",
      data: {
        labels: trendPeriods,
        datasets: dirs.map(d => ({
          label: d,
          data: trendPeriods.map(p => trendRows.filter(r => r.period_str === p && r.direction === d).reduce((s, r) => s + Number(r.volume || 0), 0)),
          borderColor: dirPalette[d],
          backgroundColor: dirPalette[d],
          tension: 0.25
        }))
      },
      options: { responsive: true, maintainAspectRatio: false }
    });

    // Operators table
    const opMap = new Map();
    for (const r of tonsRows) {
      const key = `${r.operator_name}||${r.port_name}`;
      if (!opMap.has(key)) {
        opMap.set(key, {
          operator_name: r.operator_name,
          port_name: r.port_name,
          ownership_type: r.ownership_type || "Не визначено",
          volume: 0
        });
      }
      opMap.get(key).volume += Number(r.volume || 0);
    }
    const opSorted = [...opMap.values()].sort((a, b) => b.volume - a.volume);
    document.getElementById("dashOperatorsBody").innerHTML = opSorted.map(o => `
      <tr>
        <td>${esc(o.operator_name)}</td>
        <td>${esc(o.port_name)}</td>
        <td>${esc(o.ownership_type)}</td>
        <td class="num tabular-nums">${fmt2(o.volume)}</td>
        <td class="num tabular-nums">${totVol > 0 ? ((o.volume / totVol) * 100).toFixed(1) + "%" : "0.0%"}</td>
      </tr>
    `).join("");
  }

  // --- 2. MATRIX BUILDER ---
  function populateMatrixFilters() {
    const periods = [...new Set(state.cargoView.map(r => r.period_str).filter(Boolean))].sort().reverse();
    const units = [...new Set(state.cargoView.map(r => r.unit).filter(Boolean))];
    const pSel = document.getElementById("matPeriod");
    const uSel = document.getElementById("matUnit");
    const curP = pSel.value;
    pSel.innerHTML = periods.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
    if (periods.includes(curP)) pSel.value = curP;

    uSel.innerHTML = units.map(u => `<option value="${esc(u)}">${esc(u)}</option>`).join("");
    if (units.includes("тис. тонн")) uSel.value = "тис. тонн";
  }

  function renderMatrix() {
    const period = document.getElementById("matPeriod").value;
    const unit = document.getElementById("matUnit").value;
    const rowDim = document.getElementById("matRowDim").value;
    const colDim = document.getElementById("matColDim").value;
    const metric = document.getElementById("matMetric").value;

    const filtered = state.cargoView.filter(r => (!period || r.period_str === period) && (!unit || r.unit === unit));
    const totalAll = filtered.reduce((s, r) => s + Number(r.volume || 0), 0);

    const calcVal = r => {
      const v = Number(r.volume || 0);
      if (metric === "yoy_diff") return v - Number(r.volume_prev_year || 0);
      if (metric === "share") return totalAll > 0 ? (v / totalAll) * 100 : 0;
      return v;
    };

    const rowKeys = [...new Set(filtered.map(r => r[rowDim] || "Без деталізації"))];
    const colKeys = colDim === "none" ? ["Показник"] : [...new Set(filtered.map(r => r[colDim] || "Без деталізації"))];

    const headers = [rowDim, ...colKeys, "Всього"];
    const bodyRows = [];

    for (const rk of rowKeys) {
      let rowSum = 0;
      const cells = [rk];
      for (const ck of colKeys) {
        const val = filtered
          .filter(r => (r[rowDim] || "Без деталізації") === rk && (colDim === "none" || (r[colDim] || "Без деталізації") === ck))
          .reduce((s, r) => s + calcVal(r), 0);
        rowSum += val;
        cells.push(metric === "share" ? `${val.toFixed(1)}%` : fmt2(val));
      }
      cells.push(metric === "share" ? `${rowSum.toFixed(1)}%` : fmt2(rowSum));
      bodyRows.push(cells);
    }

    state.lastMatrixHeaders = headers;
    state.lastMatrixRows = bodyRows;

    document.getElementById("matrixThead").innerHTML = `<tr>${headers.map((h, i) => `<th class="${i > 0 ? "num" : ""}">${esc(h)}</th>`).join("")}</tr>`;
    document.getElementById("matrixTbody").innerHTML = bodyRows.map(r =>
      `<tr>${r.map((c, i) => `<td class="${esc(i > 0 ? "num tabular-nums" : "")}">${esc(c)}</td>`).join("")}</tr>`
    ).join("");
  }

  // --- 3. CORRIDORS ---
  function populateCorridorsFilters() {
    const clusters = [...new Set(state.corridorsCargo.map(r => r.cluster).filter(Boolean))].sort();
    const ports = [...new Set(state.corridorsCargo.map(r => r.port_name).filter(Boolean))].sort();
    document.getElementById("corCluster").innerHTML = `<option value="">Усі кластери</option>` + clusters.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    document.getElementById("corPort").innerHTML = `<option value="">Усі порти</option>` + ports.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
  }

  function renderCorridors() {
    const cluster = document.getElementById("corCluster").value;
    const port = document.getElementById("corPort").value;
    const mType = document.getElementById("corMetric").value;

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
    const totVess = cv.reduce((s, r) => s + Number(r.vessels_count || 0), 0);
    const lastAtk = ca.length ? ca[ca.length - 1] : { objects_damaged: 0, vessels_damaged: 0, casualties: 0 };

    setText("corKpiTotal", fmt2(totAll));
    setText("corKpiGrain", fmt2(totGrain));
    setText("corKpiVessels", fmtInt(totVess));
    setText("corKpiAttacks", `${lastAtk.objects_damaged || 0} / ${lastAtk.vessels_damaged || 0}`);
    setText("corKpiCasualties", `Постраждалих: ${lastAtk.casualties || 0}`);

    const periods = [...new Set(cc.map(r => r.period_str).filter(Boolean))].sort();
    renderChart("corCargo", "chartCorridorsCargo", {
      type: "bar",
      data: {
        labels: periods,
        datasets: [
          {
            label: "Зерно",
            data: periods.map(p => cc.filter(r => r.period_str === p && r.metric_type === "Зерно").reduce((s, r) => s + Number(r.volume || 0), 0)),
            backgroundColor: "#f59e0b"
          },
          {
            label: "Інші вантажі (незернові)",
            data: periods.map(p => cc.filter(r => r.period_str === p && r.metric_type === "Інші вантажі (незернові)").reduce((s, r) => s + Number(r.volume || 0), 0)),
            backgroundColor: "#0f4c81"
          }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });

    renderChart("corAttacks", "chartCorridorsAttacks", {
      type: "line",
      data: {
        labels: ca.map(a => a.attack_date),
        datasets: [
          { label: "Пошкоджені об'єкти", data: ca.map(a => a.objects_damaged), borderColor: "#dc2626" },
          { label: "Пошкоджені судна", data: ca.map(a => a.vessels_damaged), borderColor: "#0f4c81" },
          { label: "Постраждалі", data: ca.map(a => a.casualties), borderColor: "#f59e0b" }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });

    document.getElementById("attacksTableBody").innerHTML = ca.map(a => `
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

  // --- 4. REPORTS & AUDIT ---
  function populateReportsFilters() {
    const periods = [...new Set(state.cargoView.map(r => r.period_str).filter(Boolean))].sort().reverse();
    const sel = document.getElementById("repPeriod");
    const cur = sel.value;
    sel.innerHTML = periods.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
    if (periods.includes(cur)) sel.value = cur;
  }

  function renderReport() {
    const period = document.getElementById("repPeriod").value;
    const repType = document.getElementById("repType").value;
    const tons = state.cargoView.filter(r => r.unit === "тис. тонн" && (!period || r.period_str === period));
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
    setText("repHhiDesc", hhi > 2500 ? "висока концентрація" : (hhi >= 1500 ? "помірна концентрація" : "конкурентний ринок"));

    if (repType === "cargo") {
      const cMap = new Map();
      for (const r of tons) {
        cMap.set(r.cargo_name, (cMap.get(r.cargo_name) || 0) + Number(r.volume || 0));
      }
      const cRows = [...cMap.entries()].sort((a, b) => b[1] - a[1]).map(([name, vol]) => [
        name,
        fmt2(vol),
        totVol > 0 ? `${((vol / totVol) * 100).toFixed(1)}%` : "0.0%"
      ]);
      state.lastReportHeaders = ["Номенклатура вантажу", "Обсяг, тис. т", "Частка, %"];
      state.lastReportRows = cRows;
    } else {
      state.lastReportHeaders = ["Портовий оператор", "Обсяг, тис. т", "Частка, %"];
      state.lastReportRows = opList.map(o => [
        o.name,
        fmt2(o.vol),
        totVol > 0 ? `${((o.vol / totVol) * 100).toFixed(1)}%` : "0.0%"
      ]);
    }

    document.getElementById("reportThead").innerHTML = `<tr>${state.lastReportHeaders.map((h, i) => `<th class="${i > 0 ? "num" : ""}">${esc(h)}</th>`).join("")}</tr>`;
    document.getElementById("reportTbody").innerHTML = state.lastReportRows.map(r =>
      `<tr>${r.map((c, i) => `<td class="${esc(i > 0 ? "num tabular-nums" : "")}">${esc(c)}</td>`).join("")}</tr>`
    ).join("");
  }

  // --- 5. DIRECTORIES ---
  function renderDirectories() {
    document.getElementById("notesTableBody").innerHTML = (state.notes || []).map(n => `
      <tr>
        <td class="tabular-nums">${esc(n.report_date || "—")}</td>
        <td>${esc(n.port_name || "—")}</td>
        <td>${esc(n.operator_name || "—")}</td>
        <td>${esc(n.decline_reason || "—")}</td>
        <td>${esc(n.work_done || "—")}</td>
      </tr>
    `).join("");

    const ownOpts = ["Державний", "Приватний на причалах АМПУ", "Приватний на власних причалах", "Не визначено"];
    document.getElementById("operatorsDictBody").innerHTML = (state.operators || []).map((o, idx) => `
      <tr data-op-idx="${idx}">
        <td class="tabular-nums">${esc(o.operator_id ?? idx + 1)}</td>
        <td>${esc(o.raw_name || "")}</td>
        <td><input type="text" class="op-canon-input" value="${esc(o.canonical_name)}" /></td>
        <td>${esc(o.port_name || "—")}</td>
        <td>
          <select class="op-own-select">
            ${ownOpts.map(opt => `<option value="${esc(opt)}" ${esc(o.ownership_type === opt ? "selected" : "")}>${esc(opt)}</option>`).join("")}
          </select>
        </td>
      </tr>
    `).join("");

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
    const pSummary = [...periodMap.values()].sort((a, b) => b.report_date.localeCompare(a.report_date));
    document.getElementById("periodsSummaryBody").innerHTML = pSummary.map(p => `
      <tr>
        <td class="tabular-nums">${esc(p.report_date)}</td>
        <td class="tabular-nums">${esc(p.period_str)}</td>
        <td class="num tabular-nums">${esc(p.cargo_rows)}</td>
        <td class="num tabular-nums">${fmt2(p.total_tons)}</td>
        <td class="num tabular-nums">${esc(p.vessel_rows)}</td>
        <td class="num tabular-nums">${esc(p.note_rows)}</td>
      </tr>
    `).join("");

    document.getElementById("deletePeriodSelect").innerHTML = pSummary
      .map(p => `<option value="${esc(p.report_date)}">${esc(p.period_str)} (${esc(p.report_date)})</option>`)
      .join("");
  }

  // --- EVENTS ---
  document.getElementById("skipSplashBtn").addEventListener("click", hideSplash);
  setTimeout(hideSplash, 900);

  document.getElementById("loginForm").addEventListener("submit", async e => {
    e.preventDefault();
    const btn = e.target.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      const email = document.getElementById("accessEmail").value.trim();
      const pwd = document.getElementById("accessPassword").value;
      await DB.signIn(email, pwd);
      document.getElementById("accessPassword").value = "";
      await showApp();
    } catch (err) {
      showAuth(/invalid|credentials/i.test(err.message) ? "Невірний email або пароль." : `Помилка входу: ${err.message}`);
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById("logoutBtn").addEventListener("click", async () => {
    await DB.signOut();
    showAuth();
  });

  document.getElementById("themeSelect").addEventListener("change", e => {
    document.body.className = e.target.value;
  });

  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      const target = btn.dataset.page;
      document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
      document.getElementById(`page-${target}`).classList.add("active");
    });
  });

  document.querySelectorAll(".subtab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".subtab-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      document.querySelectorAll(".subtab-panel").forEach(p => p.classList.remove("active"));
      document.getElementById(btn.dataset.subtab).classList.add("active");
    });
  });

  ["dashPeriod", "dashCluster", "dashPort", "dashDirection"].forEach(id => {
    document.getElementById(id).addEventListener("change", renderDashboard);
  });
  ["matPeriod", "matUnit", "matRowDim", "matColDim", "matMetric"].forEach(id => {
    document.getElementById(id).addEventListener("change", renderMatrix);
  });
  ["corCluster", "corPort", "corMetric"].forEach(id => {
    document.getElementById(id).addEventListener("change", renderCorridors);
  });
  ["repPeriod", "repType"].forEach(id => {
    document.getElementById(id).addEventListener("change", renderReport);
  });

  document.getElementById("reloadDbBtn").addEventListener("click", refreshAllData);

  document.getElementById("exportMatrixXlsxBtn").addEventListener("click", () => {
    const objs = state.lastMatrixRows.map(r => {
      const obj = {};
      state.lastMatrixHeaders.forEach((h, i) => { obj[h] = r[i]; });
      return obj;
    });
    window.PortReportsJS.exportRowsToXlsx(objs, "port_matrix.xlsx", "Матриця");
  });

  document.getElementById("exportMatrixPdfBtn").addEventListener("click", () => {
    window.PortReportsJS.exportTableToPdf(
      "Зведена матриця вантажообігу",
      `Період: ${document.getElementById("matPeriod").value || "усі"}`,
      state.lastMatrixHeaders,
      state.lastMatrixRows,
      "port_matrix.pdf",
      true
    );
  });

  document.getElementById("downloadReportXlsxBtn").addEventListener("click", () => {
    const objs = state.lastReportRows.map(r => {
      const obj = {};
      state.lastReportHeaders.forEach((h, i) => { obj[h] = r[i]; });
      return obj;
    });
    window.PortReportsJS.exportRowsToXlsx(objs, "port_audit_report.xlsx", "Звіт");
  });

  document.getElementById("downloadReportPdfBtn").addEventListener("click", () => {
    window.PortReportsJS.exportTableToPdf(
      "Аналітичний звіт по морських портах",
      `Період: ${document.getElementById("repPeriod").value || "усі"}`,
      state.lastReportHeaders,
      state.lastReportRows,
      "port_audit_report.pdf",
      false
    );
  });

  async function handleFilesProcess(saveToDb) {
    const input = document.getElementById("xlsxFileInput");
    const logEl = document.getElementById("importLog");
    const incPrev = document.getElementById("includePrevYearChk").checked;
    if (!input.files || !input.files.length) {
      logEl.innerHTML = "<div style='color:#dc2626;'>Оберіть хоча б один .xlsx файл.</div>";
      return;
    }

    logEl.innerHTML = "<div>Обробка файлів...</div>";
    const lines = [];
    for (const file of input.files) {
      try {
        const res = await window.ExcelParserJS.parseExcelFile(file, incPrev);
        if (res.skipped) {
          lines.push(`<div><strong>${esc(file.name)}</strong> — пропущено</div>`);
          for (const w of (res.warnings || [])) {
            lines.push(`<div style="color:#d97706;">⚠️ ${esc(w)}</div>`);
          }
        } else if (res.fileType === "форма-12") {
          lines.push(`<div><strong>${esc(file.name)}</strong> (Форма 12): судозаходів = <b>${(res.records || []).length}</b>, попереджень = ${(res.warnings || []).length}</div>`);
          for (const w of (res.warnings || []).slice(0, 20)) {
            lines.push(`<div style="color:#d97706;">⚠️ ${esc(w)}</div>`);
          }
          if (saveToDb && res.records && res.records.length) {
            const cnt = await DB.saveShipCallsToSupabase(res.records);
            lines.push(`<div style="color:#16a34a;">✅ Записано у fact_ship_calls: ${cnt} рядків</div>`);
          }
        } else if (res.fileType === "форма-13") {
          lines.push(`<div><strong>${esc(file.name)}</strong> (Форма 13): рядків по причалах = <b>${(res.records || []).length}</b>, попереджень = ${(res.warnings || []).length}</div>`);
          for (const w of (res.warnings || []).slice(0, 20)) {
            lines.push(`<div style="color:#d97706;">⚠️ ${esc(w)}</div>`);
          }
          if (saveToDb && res.records && res.records.length) {
            const cnt = await DB.saveCargoByBerthToSupabase(res.records);
            lines.push(`<div style="color:#16a34a;">✅ Записано у fact_cargo_by_berth: ${cnt} рядків</div>`);
          }
        } else if (res.fileType === "23-м") {
          lines.push(`<div><strong>${esc(file.name)}</strong> (23-м): розпізнано рядків = <b>${res.records.length}</b>, попереджень = ${res.warnings.length}</div>`);
          for (const w of res.warnings.slice(0, 20)) {
            lines.push(`<div style="color:#d97706;">⚠️ ${esc(w)}</div>`);
          }
          if (saveToDb) {
            const ins = await DB.syncAndSaveCargo(res.records);
            lines.push(`<div style="color:#16a34a;">✅ Записано у fact_cargo_turnover: ${ins} рядків</div>`);
          }
        } else if (res.fileType === "25-вод") {
          lines.push(`<div><strong>${esc(file.name)}</strong> (25-вод): суднозаходів = <b>${res.vessels.length}</b>, приміток = <b>${res.notes.length}</b></div>`);
          for (const w of (res.warnings || []).slice(0, 20)) {
            lines.push(`<div style="color:#d97706;">⚠️ ${esc(w)}</div>`);
          }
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
      } catch (err) {
        lines.push(`<div style="color:#dc2626;">❌ Помилка у файлі ${esc(file.name)}: ${esc(err.message)}</div>`);
      }
    }
    logEl.innerHTML = lines.join("");
    if (saveToDb) await refreshAllData();
  }

  document.getElementById("parseAndSaveBtn").addEventListener("click", () => handleFilesProcess(true));
  document.getElementById("previewOnlyBtn").addEventListener("click", () => handleFilesProcess(false));

  document.getElementById("saveOperatorsBtn").addEventListener("click", async () => {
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

  document.getElementById("deletePeriodBtn").addEventListener("click", async () => {
    const dt = document.getElementById("deletePeriodSelect").value;
    if (!dt) return;
    try {
      await DB.deletePeriodFromSupabase(dt);
      showNotice(`✅ Період ${dt} видалено з Supabase.`);
      await refreshAllData();
    } catch (err) {
      showNotice(`❌ Помилка видалення періоду: ${err.message}`);
    }
  });

  if (isAuthed()) {
    showApp();
  } else {
    showAuth();
  }
})();
