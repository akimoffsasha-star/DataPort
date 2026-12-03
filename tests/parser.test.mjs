// Юніт-тести парсера на синтетичних книгах (реальні файли відомства в репозиторій не потрапляють).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
globalThis.XLSX = require("xlsx");
const parser = require("../web/etl_parser.js");
const { toYmd } = parser._internal;

const book = sheets => {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name);
  return XLSX.read(XLSX.write(wb, { type: "buffer", bookType: "xlsx", cellDates: true }), { type: "buffer", cellDates: true });
};

// Мінімальний лист 23-м: 1 порт, 1 оператор; «Хлібні - всього» (10) = зерно (6) + інше (4)
function sheet23(title, withOperator = true) {
  const head4 = ["Показник", "Всього по морським портам", null, null, "Ізмаїльський морський порт", null, null];
  const head5 = [null, 2025, 2026, "%", 2025, 2026, "%"];
  if (withOperator) { head4.push('ДП «Ізмаїльський МТП»', null, null); head5.push(2025, 2026, "%"); }
  const row = (name, a, b) => {
    const r = [name, a, b, null, a, b, null];
    if (withOperator) r.push(a, b, null);
    return r;
  };
  return [
    [title], [], [], head4, head5,
    row("ВСЬОГО ВАНТАЖІВ", 20, 30),
    row("Хлібні - всього", 10, 10),
    row("з них зерно", 6, 6),
    row("Руда всяка", 10, 20)
  ];
}

test("toYmd не зсуває дату в часовому поясі Києва", () => {
  // SheetJS віддає Date за секунди ДО півночі локального часу
  const justBeforeMidnight = new Date(2026, 3, 29, 23, 59, 56);
  assert.equal(toYmd(justBeforeMidnight), "2026-04-30");
  assert.equal(toYmd(new Date(2026, 3, 30, 0, 0, 0)), "2026-04-30");
  assert.equal(toYmd("30.04.2026"), "2026-04-30");
  assert.equal(toYmd(865), null);
});

test("23-м: сума по оператору = ВСЬОГО, залишок «Хлібних» не губиться", () => {
  const wb = book({ "Експорт": sheet23("Обсяги за жовтень 2026 року") });
  const { records, warnings } = parser.parseWorkbook(wb, "23-м.xlsx", true);
  assert.deepEqual(warnings, []);
  const sum = d => records.filter(r => r.report_date === d && r.unit === "тис. тонн").reduce((a, r) => a + r.volume, 0);
  assert.equal(sum("2026-10-01"), 30);
  assert.equal(sum("2025-10-01"), 20);
  assert.ok(records.some(r => r.cargo_name === "Хлібні (інші / без деталізації)" && r.volume === 4));
});

test("23-м «без ПО»: нічого не завантажується, є попередження", () => {
  const wb = book({ "Експорт": sheet23("Обсяги за жовтень 2026 року", false) });
  const { records, warnings } = parser.parseWorkbook(wb, "23-м без ПО.xlsx", false);
  assert.equal(records.length, 0);
  assert.match(warnings[0], /без ПО|лише зведені/);
});

test("накопичувальний файл (січень-жовтень) відхиляється", () => {
  const wb = book({ "Експорт": sheet23("Обсяги за січень-жовтень 2026 року") });
  assert.throws(() => parser.parseWorkbook(wb, "23-м.xlsx", false), /накопичувальний/);
});

test("25-вод: колонки за заголовком, звірка суми суден", () => {
  const rows = [
    ["Обсяги за жовтень 2026 р."], [],
    ["№", "Назва", "ВСЬОГО", null, null, null, null, null, null, null, null, null, null, null, null, null, null, "КІЛЬКІСТЬ ОБРОБЛЕНИХ СУДЕН, од.", null, null, "Причині падіння", "Проведена робота"],
    [], [],
    ["Всього по всім морським портам", ...Array(16).fill(null), 10, 12],
    ["Одеський морський порт", ...Array(16).fill(null), 4, 5],
    [null, "ТОВ Оператор", ...Array(15).fill(null), null, null, null, null, "Воєнний стан", "Ремонт"],
    ["Морський порт \"Південний\"", ...Array(16).fill(null), 6, 7]
  ];
  const wb = book({ TDSheet: rows });
  const { vessels, notes, warnings } = parser.parseWorkbook(wb, "25-вод.xlsx", true);
  assert.equal(vessels.filter(v => v.report_date === "2026-10-01").reduce((a, v) => a + v.vessels_count, 0), 12);
  assert.equal(notes.length, 1);
  assert.deepEqual(warnings, []);
});

test("Коридори: атаки за підписами рядків, дати без зсуву", () => {
  const d = (y, m, day) => new Date(y, m - 1, day);
  const ws = XLSX.utils.aoa_to_sheet([
    [],
    [null, "Квітень", "Травень"],
    [null, d(2026, 4, 30), d(2026, 5, 14)],
    ["Об'єкти", 865, 909],
    ["Судна", 177, 181],
    ["Особи", 244, 246]
  ], { cellDates: true });
  ws["!ref"] = "A2:C6"; // як у реальному файлі: порожній перший рядок
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Атаки");
  const back = XLSX.read(XLSX.write(wb, { type: "buffer", bookType: "xlsx", cellDates: true }), { type: "buffer", cellDates: true });
  const { corridors } = parser.parseWorkbook(back, "Коридори.xlsx", false);
  assert.equal(corridors.attacks.length, 2);
  assert.equal(corridors.attacks[0].attack_date, "2026-04-30");
  assert.equal(corridors.attacks[1].delta_objects, 44);
  assert.equal(corridors.attacks[1].casualties, 246);
});
