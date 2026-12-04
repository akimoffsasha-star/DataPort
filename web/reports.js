/* DataPort · Оформлений експорт звітів для керівництва (ExcelJS + Word + CSV fallback) */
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
      cell.border = {
        top: { style: "thin" }, left: { style: "thin" },
        bottom: { style: "thin" }, right: { style: "thin" }
      };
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

  // Експорт довільної таблиці через ExcelJS (з fallback на SheetJS)
  async function exportRowsToXlsx(rows, filename, sheetName, title) {
    if (!rows || !rows.length) {
      alert("Немає даних для експорту.");
      return;
    }
    if (window.ExcelJS) {
      const wb = new window.ExcelJS.Workbook();
      wb.creator = "DataPort ДМВВТ";
      wb.created = new Date();
      const ws = wb.addWorksheet(sheetName || "Звіт");
      const headers = Object.keys(rows[0]);
      const widths = headers.map((h) => Math.max(14, Math.min(38, h.length + 6)));
      styleWorksheet(
        ws,
        title || "ДМВВТ · DataPort — Аналітичний звіт",
        `Сформовано: ${new Date().toLocaleString("uk-UA")}`,
        headers,
        widths
      );
      rows.forEach((r) => {
        const vals = headers.map((h) => {
          const v = r[h];
          if (typeof v === "number") return v;
          const clean = String(v ?? "").replace(/\s+/g, "").replace(",", ".");
          return /^-?\d+(\.\d+)?$/.test(clean) && clean.length < 12 ? Number(clean) : (v ?? "");
        });
        const row = ws.addRow(vals);
        const numCols = vals.map((v, i) => (typeof v === "number" ? i + 1 : 0)).filter(Boolean);
        applyRowStyle(row, numCols);
      });
      const buf = await wb.xlsx.writeBuffer();
      downloadBlob(
        new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
        filename || "dataport_export.xlsx"
      );
      return;
    }
    if (window.XLSX) {
      const ws = window.XLSX.utils.json_to_sheet(rows);
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, ws, sheetName || "Звіт");
      window.XLSX.writeFile(wb, filename || "dataport_export.xlsx");
    }
  }

  // Повний керівний Excel-звіт (3 аркуші)
  async function exportExecutiveExcel(ctx) {
    if (!window.ExcelJS) {
      return exportRowsToXlsx(ctx.operators || [], "DataPort_Звіт.xlsx", "Оператори");
    }
    const wb = new window.ExcelJS.Workbook();
    wb.creator = "Міністерство з відновлення, інфраструктури та транспорту України · ДМВВТ";
    wb.created = new Date();

    const dateStr = new Date().toLocaleString("uk-UA");
    const sliceText = `Період/зріз: ${ctx.sliceLabel || "Усі періоди"} · Сформовано: ${dateStr}`;

    // Аркуш 1: Зведення та порти
    const ws1 = wb.addWorksheet("Зведення по портах");
    styleWorksheet(
      ws1,
      "ЗВЕДЕНА ІНФОРМАЦІЯ ЩОДО ВАНТАЖООБІГУ МОРСЬКИХ ПОРТІВ УКРАЇНИ",
      sliceText,
      ["№", "Морський порт", "Кластер", "Поточний обсяг, тис. т", "Минулий рік, тис. т", "YoY, %", "Частка, %"],
      [6, 34, 22, 22, 22, 14, 14]
    );
    (ctx.ports || []).forEach((p, idx) => {
      const row = ws1.addRow([
        idx + 1,
        p.port_name,
        p.cluster || "—",
        Number(p.volume) || 0,
        Number(p.prev_year) || 0,
        p.yoy_pct != null ? Number(p.yoy_pct.toFixed(1)) : "—",
        Number(p.share.toFixed(1))
      ]);
      applyRowStyle(row, [1, 4, 5, 6, 7]);
      if (typeof p.yoy_pct === "number") {
        row.getCell(6).font = {
          name: "Times New Roman", size: 10, bold: true,
          color: { argb: p.yoy_pct >= 0 ? "FF15803D" : "FFB91C1C" }
        };
      }
    });
    const totRow1 = ws1.addRow([
      "", "РАЗОМ ПО ПОРТАХ", "",
      Number(ctx.kpi?.volume || 0),
      Number(ctx.kpi?.prevVolume || 0),
      ctx.kpi?.yoyPct != null ? Number(ctx.kpi.yoyPct.toFixed(1)) : "—",
      100
    ]);
    applyRowStyle(totRow1, [4, 5, 6, 7]);
    totRow1.eachCell((c) => { c.font = { name: "Times New Roman", size: 10, bold: true }; });

    // Аркуш 2: Оператори
    const ws2 = wb.addWorksheet("Рейтинг операторів");
    styleWorksheet(
      ws2,
      "РЕЙТИНГ ПОРТОВИХ ОПЕРАТОРІВ ТА КОНЦЕНТРАЦІЯ РИНКУ",
      `${sliceText} · CR3=${fmtNum(ctx.concentration?.cr3, 1)}% · HHI=${fmtNum(ctx.concentration?.hhi, 0)}`,
      ["№", "Оператор", "Порт", "Форма власності", "Обсяг, тис. т", "Минулий рік, тис. т", "YoY, %", "Частка, %"],
      [6, 36, 30, 18, 20, 20, 13, 13]
    );
    (ctx.operators || []).forEach((op, idx) => {
      const row = ws2.addRow([
        idx + 1,
        op.operator_name,
        op.port_name,
        op.ownership_type,
        Number(op.volume) || 0,
        Number(op.prev_year) || 0,
        op.yoy_pct != null ? Number(op.yoy_pct.toFixed(1)) : "—",
        Number(op.share.toFixed(2))
      ]);
      applyRowStyle(row, [1, 5, 6, 7, 8]);
    });

    // Аркуш 3: Морські коридори (якщо є дані)
    if (ctx.corridors && ctx.corridors.length) {
      const ws3 = wb.addWorksheet("Морський коридор");
      styleWorksheet(
        ws3,
        "ДИНАМІКА ПЕРЕВЕЗЕНЬ УКРАЇНСЬКИМ МОРСЬКИМ КОРИДОРОМ",
        sliceText,
        ["Період", "Кластер", "Порт", "Загальний обсяг, тис. т", "Зернові, тис. т", "Суднозаходи"],
        [14, 22, 32, 22, 20, 16]
      );
      ctx.corridors.forEach((c) => {
        const row = ws3.addRow([c.period, c.cluster, c.port_name, c.total_volume, c.grain_volume, c.vessels]);
        applyRowStyle(row, [4, 5, 6]);
      });
    }

    const buf = await wb.xlsx.writeBuffer();
    const fname = `DataPort_Звіт_${new Date().toISOString().slice(0, 10)}.xlsx`;
    downloadBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), fname);
  }

  // Експорт оформленої аналітичної довідки в Word (.doc з графіками)
  function exportExecutiveWord(ctx) {
    const captureChart = (canvasId) => {
      try {
        const el = document.getElementById(canvasId);
        if (!el || el.width === 0) return "";
        return el.toDataURL("image/png");
      } catch (_) {
        return "";
      }
    };

    const imgPorts = captureChart("chartPortsBar");
    const imgTrend = captureChart("chartMonthlyTrend");
    const dateNow = new Date().toLocaleString("uk-UA");

    const portsHtml = (ctx.ports || []).map((p, i) => `
      <tr>
        <td style="text-align:center;">${i + 1}</td>
        <td>${escHtml(p.port_name)}</td>
        <td>${escHtml(p.cluster || "—")}</td>
        <td class="num">${fmtNum(p.volume)}</td>
        <td class="num">${fmtNum(p.prev_year)}</td>
        <td class="num">${p.yoy_pct == null ? "—" : `${p.yoy_pct >= 0 ? "+" : ""}${fmtNum(p.yoy_pct, 1)}%`}</td>
        <td class="num">${fmtNum(p.share, 1)}%</td>
      </tr>`).join("");

    const opsHtml = (ctx.operators || []).slice(0, 25).map((o, i) => `
      <tr>
        <td style="text-align:center;">${i + 1}</td>
        <td>${escHtml(o.operator_name)}</td>
        <td>${escHtml(o.port_name)}</td>
        <td>${escHtml(o.ownership_type)}</td>
        <td class="num">${fmtNum(o.volume)}</td>
        <td class="num">${o.yoy_pct == null ? "—" : `${o.yoy_pct >= 0 ? "+" : ""}${fmtNum(o.yoy_pct, 1)}%`}</td>
        <td class="num">${fmtNum(o.share, 1)}%</td>
      </tr>`).join("");

    const html = `
<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<title>Аналітична довідка DataPort</title>
<style>
  @page Section1 { size: 21cm 29.7cm; margin: 1.5cm 1.5cm 1.5cm 1.8cm; }
  div.Section1 { page: Section1; }
  body { font-family: "Times New Roman", serif; font-size: 11pt; color: #0f172a; line-height: 1.35; }
  .banner { background: #0f2744; color: #ffffff; padding: 12px 16px; border-bottom: 3px solid #0ea5e9; margin-bottom: 12px; }
  .banner h1 { font-size: 13.5pt; margin: 0 0 4px 0; text-transform: uppercase; letter-spacing: 0.3px; }
  .banner p { font-size: 9.5pt; margin: 0; color: #e2e8f0; }
  .meta { font-size: 10pt; color: #334155; margin-bottom: 12px; }
  h2 { font-size: 12pt; color: #0f2744; border-bottom: 1.5px solid #0f2744; padding-bottom: 3px; margin: 14px 0 8px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 9.5pt; }
  th { background: #0f2744; color: #ffffff; font-weight: bold; padding: 5px 6px; border: 1px solid #0f2744; text-align: left; }
  td { padding: 4px 6px; border: 1px solid #cbd5e1; vertical-align: middle; }
  th.num, td.num { text-align: right; }
  .kpi-tbl td { background: #f8fafc; }
  .kpi-val { font-size: 12pt; font-weight: bold; color: #0f2744; }
  .chart-wrap { text-align: center; margin: 8px 0 12px; }
  .chart-wrap img { max-width: 100%; height: auto; border: 1px solid #cbd5e1; }
  .sign { margin-top: 18px; font-size: 10pt; color: #475569; border-top: 1px solid #cbd5e1; padding-top: 6px; }
</style>
</head>
<body>
<div class="Section1">
  <div class="banner">
    <h1>Аналітична довідка щодо вантажообігу морських портів України</h1>
    <p>Міністерство з відновлення, інфраструктури та транспорту України · Департамент морського та внутрішнього водного транспорту</p>
  </div>

  <div class="meta">
    <strong>Звітний зріз:</strong> ${escHtml(ctx.sliceLabel || "Усі періоди")} &nbsp;|&nbsp;
    <strong>Дата формування:</strong> ${escHtml(dateNow)}
  </div>

  <h2>1. Ключові показники ефективності</h2>
  <table class="kpi-tbl">
    <tr>
      <td><b>Вантажообіг:</b><br><span class="kpi-val">${fmtNum(ctx.kpi?.volume)} тис. т</span></td>
      <td><b>Динаміка YoY:</b><br><span class="kpi-val">${ctx.kpi?.yoyPct == null ? "—" : `${ctx.kpi.yoyPct >= 0 ? "+" : ""}${fmtNum(ctx.kpi.yoyPct, 1)}%`}</span></td>
      <td><b>Суднозаходи:</b><br><span class="kpi-val">${fmtNum(ctx.kpi?.vessels, 0)} од.</span></td>
      <td><b>Частка експорту:</b><br><span class="kpi-val">${fmtNum(ctx.kpi?.exportShare, 1)}%</span></td>
      <td><b>Контейнери:</b><br><span class="kpi-val">${fmtNum(ctx.kpi?.teu, 0)} TEU</span></td>
      <td><b>Концентрація:</b><br><span class="kpi-val">CR3 ${fmtNum(ctx.concentration?.cr3, 1)}% · HHI ${fmtNum(ctx.concentration?.hhi, 0)}</span></td>
    </tr>
  </table>

  ${imgPorts || imgTrend ? `<h2>2. Візуальна динаміка та структура</h2>` : ""}
  ${imgPorts ? `<div class="chart-wrap"><div><b>Вантажообіг по портах</b></div><img src="${imgPorts}" width="620" /></div>` : ""}
  ${imgTrend ? `<div class="chart-wrap"><div><b>Динаміка вантажообігу по періодах</b></div><img src="${imgTrend}" width="620" /></div>` : ""}

  <h2>3. Показники в розрізі морських портів</h2>
  <table>
    <thead>
      <tr>
        <th style="width:28px;text-align:center;">№</th>
        <th>Морський порт</th>
        <th>Кластер</th>
        <th class="num">Обсяг, тис. т</th>
        <th class="num">Минулий рік</th>
        <th class="num">YoY, %</th>
        <th class="num">Частка</th>
      </tr>
    </thead>
    <tbody>${portsHtml || '<tr><td colspan="7" style="text-align:center;">Дані відсутні</td></tr>'}</tbody>
  </table>

  <h2>4. Топ-25 портових операторів</h2>
  <table>
    <thead>
      <tr>
        <th style="width:28px;text-align:center;">№</th>
        <th>Оператор</th>
        <th>Порт</th>
        <th>Власність</th>
        <th class="num">Обсяг, тис. т</th>
        <th class="num">YoY, %</th>
        <th class="num">Частка</th>
      </tr>
    </thead>
    <tbody>${opsHtml || '<tr><td colspan="7" style="text-align:center;">Дані відсутні</td></tr>'}</tbody>
  </table>

  <div class="sign">
    Документ сформовано автоматично системою DataPort · Департамент морського та внутрішнього водного транспорту.
  </div>
</div>
</body>
</html>`;

    const blob = new Blob(["\ufeff", html], { type: "application/msword;charset=utf-8" });
    downloadBlob(blob, `DataPort_Довідка_${new Date().toISOString().slice(0, 10)}.doc`);
  }

  window.PortReportsJS = {
    exportRowsToXlsx,
    exportExecutiveExcel,
    exportExecutiveWord
  };
})();
