/* DataPort · Оформлений експорт для керівництва ДМВВТ (Word із вибором розділів + ExcelJS) */
(function () {
  "use strict";

  function escHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtNum(n, d = 2) {
    if (n == null || Number.isNaN(Number(n))) return "—";
    return Number(n).toLocaleString("uk-UA", { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function styleWorksheet(ws, titleText, subtitleText, headers, colWidths) {
    ws.views = [{ state: "frozen", ySplit: 4 }];
    ws.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

    ws.mergeCells(1, 1, 1, headers.length);
    const tCell = ws.getCell(1, 1);
    tCell.value = titleText;
    tCell.font = { name: "Times New Roman", size: 13, bold: true, color: { argb: "FFFFFFFF" } };
    tCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F2744" } };
    tCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(1).height = 26;

    ws.mergeCells(2, 1, 2, headers.length);
    const sCell = ws.getCell(2, 1);
    sCell.value = subtitleText;
    sCell.font = { name: "Times New Roman", size: 10, italic: true, color: { argb: "FF334155" } };
    sCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
    ws.getRow(2).height = 20;

    const hRow = ws.getRow(4);
    hRow.values = headers;
    hRow.height = 24;
    hRow.eachCell((cell) => {
      cell.font = { name: "Times New Roman", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1A3A5C" } };
      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      cell.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
    });

    colWidths.forEach((w, idx) => { ws.getColumn(idx + 1).width = w; });
  }

  function applyRowStyle(row, numCols = []) {
    row.eachCell((cell, colIdx) => {
      cell.font = { name: "Times New Roman", size: 10 };
      cell.border = {
        top: { style: "thin", color: { argb: "FFCBD5E1" } },
        left: { style: "thin", color: { argb: "FFCBD5E1" } },
        bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
        right: { style: "thin", color: { argb: "FFCBD5E1" } }
      };
      if (numCols.includes(colIdx)) {
        cell.alignment = { vertical: "middle", horizontal: "right" };
        if (typeof cell.value === "number") cell.numFmt = "#,##0.00";
      } else {
        cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
      }
    });
  }

  async function exportRowsToXlsx(rows, filename, sheetName, title) {
    if (!rows || !rows.length) {
      alert("Немає даних для експорту.");
      return;
    }
    if (window.ExcelJS) {
      const wb = new window.ExcelJS.Workbook();
      wb.creator = "Міністерство з відновлення, інфраструктури та транспорту України · ДМВВТ";
      const ws = wb.addWorksheet(sheetName || "Звіт");
      const headers = Object.keys(rows[0]);
      const widths = headers.map((h) => Math.max(14, Math.min(38, h.length + 6)));
      styleWorksheet(ws, title || "ДМВВТ · DataPort — Аналітичний звіт", `Сформовано: ${new Date().toLocaleString("uk-UA")}`, headers, widths);
      rows.forEach((r) => {
        const vals = headers.map((h) => {
          const v = r[h];
          if (typeof v === "number") return v;
          const clean = String(v ?? "").replace(/\s+/g, "").replace(",", ".");
          return /^-?\d+(\.\d+)?$/.test(clean) && clean.length < 12 ? Number(clean) : (v ?? "");
        });
        const row = ws.addRow(vals);
        applyRowStyle(row, vals.map((v, i) => (typeof v === "number" ? i + 1 : 0)).filter(Boolean));
      });
      const buf = await wb.xlsx.writeBuffer();
      downloadBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename || "dataport.xlsx");
      return;
    }
    if (window.XLSX) {
      const ws = window.XLSX.utils.json_to_sheet(rows);
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, ws, sheetName || "Звіт");
      window.XLSX.writeFile(wb, filename || "dataport.xlsx");
    }
  }

  async function exportExecutiveExcel(ctx) {
    if (!window.ExcelJS) return exportRowsToXlsx(ctx.operators || [], "DataPort_Звіт.xlsx", "Оператори");
    const wb = new window.ExcelJS.Workbook();
    wb.creator = "Міністерство з відновлення, інфраструктури та транспорту України · ДМВВТ";
    const sliceText = `Період/зріз: ${ctx.sliceLabel || "Усі періоди"} · Сформовано: ${new Date().toLocaleString("uk-UA")}`;

    const ws1 = wb.addWorksheet("Зведення по портах");
    styleWorksheet(
      ws1,
      "ЗВЕДЕНА ІНФОРМАЦІЯ ЩОДО ВАНТАЖООБІГУ МОРСЬКИХ ПОРТІВ УКРАЇНИ",
      sliceText,
      ["№", "Морський порт", "Кластер", "Всього, тис. т", "Експорт", "Імпорт", "Внутр. сполуч.", "YoY, %", "Частка, %"],
      [6, 32, 20, 18, 16, 16, 16, 12, 12]
    );
    (ctx.cargoDirections || []).forEach((p, idx) => {
      const matchPort = (ctx.ports || []).find((x) => x.port_name === p.port_name);
      const row = ws1.addRow([
        idx + 1, p.port_name, matchPort?.cluster || "—",
        p.total, p.exportVol, p.importVol, p.domesticVol,
        matchPort?.yoy_pct != null ? Number(matchPort.yoy_pct.toFixed(1)) : "—",
        matchPort ? Number(matchPort.share.toFixed(1)) : 0
      ]);
      applyRowStyle(row, [1, 4, 5, 6, 7, 8, 9]);
    });

    const ws2 = wb.addWorksheet("Рейтинг операторів");
    styleWorksheet(
      ws2,
      "РЕЙТИНГ ПОРТОВИХ ОПЕРАТОРІВ ТА КОНЦЕНТРАЦІЯ РИНКУ",
      `${sliceText} · CR3=${fmtNum(ctx.concentration?.cr3, 1)}% · HHI=${fmtNum(ctx.concentration?.hhi, 0)}`,
      ["№", "Оператор", "Порт", "Обсяг, тис. т", "Минулий рік, тис. т", "YoY, %", "Частка, %"],
      [6, 38, 30, 20, 20, 13, 13]
    );
    (ctx.operators || []).forEach((op, idx) => {
      const row = ws2.addRow([
        idx + 1, op.operator_name, op.port_name, Number(op.volume) || 0,
        Number(op.prev_year) || 0, op.yoy_pct != null ? Number(op.yoy_pct.toFixed(1)) : "—", Number(op.share.toFixed(2))
      ]);
      applyRowStyle(row, [1, 4, 5, 6, 7]);
    });

    if (ctx.vesselsSummary && ctx.vesselsSummary.length) {
      const ws3 = wb.addWorksheet("Судна, причали, оператори");
      styleWorksheet(
        ws3,
        "ОБРОБЛЕНІ СУДНА, НОМЕНКЛАТУРИ, ПРИЧАЛИ ТА ПОРТОВІ ОПЕРАТОРИ",
        sliceText,
        ["Порт", "Оброблено суден", "Номенклатура вантажів", "Причали", "Портові оператори"],
        [30, 18, 42, 34, 42]
      );
      ctx.vesselsSummary.forEach((v) => {
        const row = ws3.addRow([v.port_name, v.vesselsCount, v.cargosText, v.berthsText, v.operatorsText]);
        applyRowStyle(row, [2]);
      });
    }

    if (ctx.shipCalls && ctx.shipCalls.length) {
      const ws4 = wb.addWorksheet("Судна (Форма 12)");
      styleWorksheet(
        ws4,
        "РЕЄСТР ОБРОБЛЕНИХ СУДЕН (ІМО, НАЗВА, ПРАПОР, ДЕДВЕЙТ)",
        sliceText,
        ["ІМО № судна", "Назва судна", "Прапор", "Дедвейт (DWT), т", "Порт", "Вантаж", "Дата"],
        [14, 28, 18, 18, 28, 26, 14]
      );
      ctx.shipCalls.slice(0, 1000).forEach((s) => {
        const row = ws4.addRow([s.imo || "БН", s.ship_name, s.flag || "—", s.dwt ?? "", s.port_name, s.cargo_name || "—", s.arrival_ts ? String(s.arrival_ts).slice(0, 10) : s.period]);
        applyRowStyle(row, [4]);
      });
    }

    const buf = await wb.xlsx.writeBuffer();
    downloadBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `DataPort_Звіт_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  // Гнучкий конструктор Word із вибором розділів
  function exportExecutiveWord(ctx, options = {}) {
    const sections = new Set(options.sections || ["kpi", "ports", "directions", "domestic", "cargos", "operators", "charts"]);
    const customTitle = options.title || "Аналітична довідка щодо вантажообігу та роботи морських портів України";
    const analystNote = String(options.analystNote || "").trim();
    const dateNow = new Date().toLocaleString("uk-UA");

    const captureChart = (canvasId) => {
      try {
        const el = document.getElementById(canvasId);
        return el && el.width > 0 ? el.toDataURL("image/png") : "";
      } catch (_) { return ""; }
    };

    const blocks = [];
    let secNo = 1;

    if (sections.has("kpi")) {
      blocks.push(`
        <h2>${secNo++}. Ключові показники ефективності</h2>
        <table class="kpi-tbl">
          <tr>
            <td><b>Вантажообіг:</b><br><span class="kpi-val">${fmtNum(ctx.kpi?.volume)} тис. т</span></td>
            <td><b>Динаміка YoY:</b><br><span class="kpi-val">${ctx.kpi?.yoyPct == null ? "—" : `${ctx.kpi.yoyPct >= 0 ? "+" : ""}${fmtNum(ctx.kpi.yoyPct, 1)}%`}</span></td>
            <td><b>Суднозаходи:</b><br><span class="kpi-val">${fmtNum(ctx.kpi?.vessels, 0)} од.</span></td>
            <td><b>Частка експорту:</b><br><span class="kpi-val">${fmtNum(ctx.kpi?.exportShare, 1)}%</span></td>
            <td><b>Контейнери:</b><br><span class="kpi-val">${fmtNum(ctx.kpi?.teu, 0)} TEU</span></td>
            <td><b>Концентрація:</b><br><span class="kpi-val">CR3 ${fmtNum(ctx.concentration?.cr3, 1)}% · HHI ${fmtNum(ctx.concentration?.hhi, 0)}</span></td>
          </tr>
        </table>`);
    }

    if (sections.has("ports")) {
      blocks.push(`
        <h2>${secNo++}. Вантажообіг у розрізі морських портів і кластерів</h2>
        <table>
          <thead><tr><th style="width:28px;text-align:center;">№</th><th>Порт</th><th>Кластер</th><th class="num">Обсяг, тис. т</th><th class="num">Минулий рік</th><th class="num">YoY, %</th><th class="num">Частка</th></tr></thead>
          <tbody>${(ctx.ports || []).map((p, i) => `
            <tr>
              <td style="text-align:center;">${i + 1}</td>
              <td>${escHtml(p.port_name)}</td>
              <td>${escHtml(p.cluster || "—")}</td>
              <td class="num">${fmtNum(p.volume)}</td>
              <td class="num">${fmtNum(p.prev_year)}</td>
              <td class="num">${p.yoy_pct == null ? "—" : `${p.yoy_pct >= 0 ? "+" : ""}${fmtNum(p.yoy_pct, 1)}%`}</td>
              <td class="num">${fmtNum(p.share, 1)}%</td>
            </tr>`).join("")}</tbody>
        </table>`);
    }

    if (sections.has("directions")) {
      blocks.push(`
        <h2>${secNo++}. Вантажі за напрямками (всього, експорт, імпорт, внутрішнє сполучення)</h2>
        <table>
          <thead><tr><th>Порт</th><th class="num">Всього</th><th class="num">Експорт</th><th class="num">Імпорт</th><th class="num">Внутрішнє сполучення</th><th class="num">Транзит</th></tr></thead>
          <tbody>${(ctx.cargoDirections || []).map((d) => `
            <tr>
              <td>${escHtml(d.port_name)}</td>
              <td class="num"><b>${fmtNum(d.total)}</b></td>
              <td class="num">${fmtNum(d.exportVol)}</td>
              <td class="num">${fmtNum(d.importVol)}</td>
              <td class="num">${fmtNum(d.domesticVol)}</td>
              <td class="num">${fmtNum(d.transitVol)}</td>
            </tr>`).join("")}</tbody>
        </table>`);
    }

    if (sections.has("domestic")) {
      blocks.push(`
        <h2>${secNo++}. Внутрішні перевезення (внутрішнє сполучення)</h2>
        <table>
          <thead><tr><th>Порт</th><th class="num">Обсяг внутрішніх перевезень, тис. т</th><th class="num">Частка у внутрішніх перевезеннях</th></tr></thead>
          <tbody>${(ctx.domesticByPort || []).length
            ? ctx.domesticByPort.map((d) => `<tr><td>${escHtml(d.port_name)}</td><td class="num">${fmtNum(d.volume)}</td><td class="num">${fmtNum(d.share, 1)}%</td></tr>`).join("")
            : '<tr><td colspan="3" style="text-align:center;">Внутрішні перевезення за обраний період відсутні</td></tr>'}</tbody>
        </table>`);
    }

    if (sections.has("cargos")) {
      blocks.push(`
        <h2>${secNo++}. Топ-10 номенклатур вантажів</h2>
        <table>
          <thead><tr><th style="width:28px;text-align:center;">№</th><th>Номенклатура вантажу</th><th class="num">Обсяг, тис. т</th><th class="num">Частка</th></tr></thead>
          <tbody>${(ctx.cargosTop || []).slice(0, 10).map((c, i) => `
            <tr><td style="text-align:center;">${i + 1}</td><td>${escHtml(c.cargo_name)}</td><td class="num">${fmtNum(c.volume)}</td><td class="num">${fmtNum(c.share, 1)}%</td></tr>`).join("")}</tbody>
        </table>`);
    }

    if (sections.has("operators")) {
      blocks.push(`
        <h2>${secNo++}. Рейтинг портових операторів (Топ-25)</h2>
        <table>
          <thead><tr><th style="width:28px;text-align:center;">№</th><th>Оператор</th><th>Порт</th><th class="num">Обсяг, тис. т</th><th class="num">YoY, %</th><th class="num">Частка</th></tr></thead>
          <tbody>${(ctx.operators || []).slice(0, 25).map((o, i) => `
            <tr><td style="text-align:center;">${i + 1}</td><td>${escHtml(o.operator_name)}</td><td>${escHtml(o.port_name)}</td><td class="num">${fmtNum(o.volume)}</td><td class="num">${o.yoy_pct == null ? "—" : `${o.yoy_pct >= 0 ? "+" : ""}${fmtNum(o.yoy_pct, 1)}%`}</td><td class="num">${fmtNum(o.share, 1)}%</td></tr>`).join("")}</tbody>
        </table>`);
    }

    if (sections.has("vessels_summary")) {
      blocks.push(`
        <h2>${secNo++}. Оброблені судна, номенклатури, причали та портові оператори</h2>
        <table>
          <thead><tr><th>Порт</th><th class="num">Суден</th><th>Номенклатура вантажів</th><th>Причали</th><th>Портові оператори</th></tr></thead>
          <tbody>${(ctx.vesselsSummary || []).map((v) => `
            <tr><td>${escHtml(v.port_name)}</td><td class="num">${fmtNum(v.vesselsCount, 0)}</td><td>${escHtml(v.cargosText)}</td><td>${escHtml(v.berthsText)}</td><td>${escHtml(v.operatorsText)}</td></tr>`).join("")}</tbody>
        </table>`);
    }

    if (sections.has("berths")) {
      blocks.push(`
        <h2>${secNo++}. Перевалка вантажів за причалами (Форма 13)</h2>
        <table>
          <thead><tr><th>Порт</th><th>Причал</th><th>Оператор</th><th>Вантаж</th><th class="num">Обсяг, тис. т</th></tr></thead>
          <tbody>${(ctx.berths || []).slice(0, 60).map((b) => `
            <tr><td>${escHtml(b.port_name)}</td><td>${escHtml(b.berth_name || "—")}</td><td>${escHtml(b.operator_name || "—")}</td><td>${escHtml(b.cargo_name || "—")}</td><td class="num">${fmtNum(b.volume)}</td></tr>`).join("")}</tbody>
        </table>`);
    }

    if (sections.has("vessels_list")) {
      blocks.push(`
        <h2>${secNo++}. Реєстр оброблених суден (ІМО, назва, прапор, дедвейт)</h2>
        <table>
          <thead><tr><th>ІМО № судна</th><th>Назва судна</th><th>Прапор</th><th class="num">Дедвейт (DWT), т</th><th>Порт</th><th>Вантаж</th></tr></thead>
          <tbody>${(ctx.shipCalls || []).slice(0, 80).map((s) => `
            <tr><td>${escHtml(s.imo || "БН")}</td><td>${escHtml(s.ship_name)}</td><td>${escHtml(s.flag || "—")}</td><td class="num">${s.dwt != null ? fmtNum(s.dwt, 0) : "—"}</td><td>${escHtml(s.port_name)}</td><td>${escHtml(s.cargo_name || "—")}</td></tr>`).join("")}</tbody>
        </table>`);
    }

    if (sections.has("corridors")) {
      blocks.push(`
        <h2>${secNo++}. Український морський коридор та інциденти безпеки</h2>
        <table>
          <thead><tr><th>Період</th><th>Кластер</th><th>Порт</th><th class="num">Обсяг, тис. т</th><th class="num">Зернові, тис. т</th><th class="num">Судна</th></tr></thead>
          <tbody>${(ctx.corridors || []).slice(0, 40).map((c) => `
            <tr><td>${escHtml(c.period)}</td><td>${escHtml(c.cluster)}</td><td>${escHtml(c.port_name)}</td><td class="num">${fmtNum(c.total_volume)}</td><td class="num">${fmtNum(c.grain_volume)}</td><td class="num">${fmtNum(c.vessels, 0)}</td></tr>`).join("")}</tbody>
        </table>`);
    }

    if (sections.has("notes")) {
      blocks.push(`
        <h2>${secNo++}. Пояснення операторів щодо динаміки та вжитих заходів</h2>
        <table>
          <thead><tr><th>Період</th><th>Порт</th><th>Оператор</th><th>Причини зміни</th><th>Вжиті заходи</th></tr></thead>
          <tbody>${(ctx.notes || []).slice(0, 40).map((n) => `
            <tr><td>${escHtml(n.period)}</td><td>${escHtml(n.port_name)}</td><td>${escHtml(n.operator_name)}</td><td>${escHtml(n.reasons || "—")}</td><td>${escHtml(n.actions || "—")}</td></tr>`).join("")}</tbody>
        </table>`);
    }

    if (sections.has("charts")) {
      const i1 = captureChart("chartPortsBar");
      const i2 = captureChart("chartDomesticBar");
      const i3 = captureChart("chartDirectionsPill");
      const i4 = captureChart("chartClustersYoy");
      if (i1 || i2 || i3 || i4) {
        blocks.push(`<h2>${secNo++}. Візуальна аналітика</h2>`);
        if (i1) blocks.push(`<div class="chart-wrap"><div><b>Вантажообіг по портах</b></div><img src="${i1}" width="620" /></div>`);
        if (i2) blocks.push(`<div class="chart-wrap"><div><b>Внутрішні перевезення</b></div><img src="${i2}" width="620" /></div>`);
        if (i3) blocks.push(`<div class="chart-wrap"><div><b>Структура за напрямками перевезень</b></div><img src="${i3}" width="620" /></div>`);
        if (i4) blocks.push(`<div class="chart-wrap"><div><b>Велика Одеса vs Дунайський кластер</b></div><img src="${i4}" width="620" /></div>`);
      }
    }

    const html = `
<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<title>${escHtml(customTitle)}</title>
<style>
  @page Section1 { size: 21cm 29.7cm; margin: 1.5cm 1.4cm 1.5cm 1.8cm; }
  div.Section1 { page: Section1; }
  body { font-family: "Times New Roman", serif; font-size: 11pt; color: #0f172a; line-height: 1.35; }
  .banner { background: #0f2744; color: #ffffff; padding: 12px 16px; border-bottom: 3px solid #0ea5e9; margin-bottom: 12px; }
  .banner h1 { font-size: 13pt; margin: 0 0 4px 0; text-transform: uppercase; }
  .banner p { font-size: 9.5pt; margin: 0; color: #e2e8f0; }
  .meta { font-size: 10pt; color: #334155; margin-bottom: 10px; }
  .note-box { background: #f0f9ff; border-left: 3px solid #0284c7; padding: 8px 12px; margin-bottom: 12px; font-size: 10.5pt; }
  h2 { font-size: 11.5pt; color: #0f2744; border-bottom: 1.5px solid #0f2744; padding-bottom: 3px; margin: 14px 0 8px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 9.5pt; }
  th { background: #0f2744; color: #ffffff; font-weight: bold; padding: 5px 6px; border: 1px solid #0f2744; text-align: left; }
  td { padding: 4px 6px; border: 1px solid #cbd5e1; vertical-align: middle; }
  th.num, td.num { text-align: right; }
  .kpi-tbl td { background: #f8fafc; }
  .kpi-val { font-size: 11.5pt; font-weight: bold; color: #0f2744; }
  .chart-wrap { text-align: center; margin: 8px 0 12px; }
  .chart-wrap img { max-width: 100%; height: auto; border: 1px solid #cbd5e1; }
  .sign { margin-top: 16px; font-size: 9.5pt; color: #475569; border-top: 1px solid #cbd5e1; padding-top: 6px; }
</style>
</head>
<body>
<div class="Section1">
  <div class="banner">
    <h1>${escHtml(customTitle)}</h1>
    <p>Міністерство з відновлення, інфраструктури та транспорту України · Департамент морського та внутрішнього водного транспорту</p>
  </div>
  <div class="meta"><strong>Звітний зріз:</strong> ${escHtml(ctx.sliceLabel || "Усі періоди")} &nbsp;|&nbsp; <strong>Дата формування:</strong> ${escHtml(dateNow)}</div>
  ${analystNote ? `<div class="note-box"><strong>Висновок фахівця ДМВВТ:</strong><br/>${escHtml(analystNote).replace(/\n/g, "<br/>")}</div>` : ""}
  ${blocks.join("\n")}
  <div class="sign">Сформовано в системі DataPort · Департамент морського та внутрішнього водного транспорту</div>
</div>
</body>
</html>`;

    downloadBlob(new Blob(["\ufeff", html], { type: "application/msword;charset=utf-8" }), `DataPort_Довідка_${new Date().toISOString().slice(0, 10)}.doc`);
  }

  window.PortReportsJS = {
    exportRowsToXlsx,
    exportExecutiveExcel,
    exportExecutiveWord
  };
})();