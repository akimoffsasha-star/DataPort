// Локальна перевірка парсера на реальних файлах (НЕ комітьте ці файли у репозиторій):
//   node tests/validate-real-files.mjs <папка_з_xlsx> [...ще папки]
// Для кожного файлу виводить тип, кількість рядків, контрольні суми та попередження.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
globalThis.XLSX = require("xlsx");
const parser = require("../web/etl_parser.js");

const dirs = process.argv.slice(2);
if (!dirs.length) { console.error("Вкажіть папку(и) з .xlsx"); process.exit(2); }

const files = dirs.flatMap(d => fs.readdirSync(d).filter(f => f.endsWith(".xlsx")).map(f => path.join(d, f)));
let problems = 0;
for (const f of files) {
  const wb = XLSX.read(fs.readFileSync(f), { type: "buffer", cellDates: true });
  const name = path.basename(f).slice(0, 70);
  let res;
  try {
    res = parser.parseWorkbook(wb, path.basename(f), true);
  } catch (e) {
    console.log(`ПРОПУЩЕНО ${name}: ${e.message.slice(0, 120)}`);
    continue;
  }
  if (res.fileType === "23-м") {
    const tons = res.records.filter(r => r.unit === "тис. тонн");
    const byDir = {};
    for (const r of tons) byDir[`${r.report_date}|${r.direction}`] = (byDir[`${r.report_date}|${r.direction}`] || 0) + r.volume;
    console.log(`23-м   ${name}: рядків=${res.records.length}, попереджень=${res.warnings.length}`);
    for (const [k, v] of Object.entries(byDir).sort()) console.log(`         ${k.padEnd(34)} ${v.toFixed(2)}`);
  } else if (res.fileType === "25-вод") {
    console.log(`25-вод ${name}: суден=${res.vessels.length}, приміток=${res.notes.length}, попереджень=${res.warnings.length}`);
  } else {
    const c = res.corridors;
    console.log(`коридори ${name}: вантажів=${c.cargo.length}, суднозаходів=${c.vessels.length}, атак=${c.attacks.length}`);
  }
  for (const w of (res.warnings || []).slice(0, 5)) { console.log("   ⚠", w); problems++; }
}
process.exit(0);
