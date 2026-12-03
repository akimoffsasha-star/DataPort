// Експорт у Excel (.xlsx) через SheetJS та генерація PDF через jsPDF + autoTable
(function () {
  function exportRowsToXlsx(rows, fileName, sheetName = "Звіт") {
    if (typeof XLSX === "undefined") {
      alert("Бібліотека SheetJS не завантажилась.");
      return;
    }
    const ws = XLSX.utils.json_to_sheet(rows || []);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
    XLSX.writeFile(wb, fileName);
  }

  function exportTableToPdf(title, subtitle, headers, bodyRows, fileName, landscape = false) {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      alert("Бібліотека jsPDF не завантажилась.");
      return;
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: landscape ? "l" : "p", unit: "mm", format: "a4" });
    doc.setFontSize(13);
    doc.text(String(title || "Аналітичний звіт"), 12, 15);
    doc.setFontSize(9);
    doc.text(String(subtitle || ""), 12, 21);

    if (typeof doc.autoTable === "function") {
      doc.autoTable({
        head: [headers],
        body: bodyRows,
        startY: 26,
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [15, 76, 129] }
      });
    } else {
      let y = 30;
      for (const r of bodyRows) {
        doc.text(r.join(" | "), 12, y);
        y += 6;
      }
    }
    doc.save(fileName);
  }

  window.PortReportsJS = {
    exportRowsToXlsx,
    exportTableToPdf
  };
})();
