// Парсер Excel (.xlsx) у браузері через SheetJS (XLSX) для форм 23-м, 25-вод, Форми 12, Форми 13 та Коридори
(function () {
  const UKR_MONTHS = {
    "січень": 1, "січня": 1,
    "лютий": 2, "лютого": 2,
    "березень": 3, "березня": 3,
    "квітень": 4, "квітня": 4,
    "травень": 5, "травня": 5,
    "червень": 6, "червня": 6,
    "липень": 7, "липня": 7,
    "серпень": 8, "серпня": 8,
    "вересень": 9, "вересня": 9,
    "жовтень": 10, "жовтня": 10,
    "листопад": 11, "листопада": 11,
    "грудень": 12, "грудня": 12
  };

  const CORRIDOR_PORT_CANONICAL = {
    "одеса": ["Одеський морський порт", "Велика Одеса"],
    "південний": ['Морський порт "Південний"', "Велика Одеса"],
    "чорноморськ": ["Морський порт Чорноморськ", "Велика Одеса"],
    "чорном.": ["Морський порт Чорноморськ", "Велика Одеса"],
    "ізмаїл": ["Ізмаїльський морський порт", "Дунайський кластер"],
    "рені": ["Ренійський морський порт", "Дунайський кластер"],
    "усть-дунайськ": ['Морський порт "Усть-Дунайськ"', "Дунайський кластер"],
    "усть-дунай.": ['Морський порт "Усть-Дунайськ"', "Дунайський кластер"]
  };

  const CARGO_META = {
    "ВСЬОГО ВАНТАЖІВ": ["Всього", null, "тис. тонн", true],
    "НАЛИВНІ": ["Наливні", null, "тис. тонн", true],
    "Нафта": ["Наливні", "Нафта", "тис. тонн", false],
    "Нафтопродукти": ["Наливні", "Нафтопродукти", "тис. тонн", false],
    "Олія": ["Наливні", "Олія", "тис. тонн", false],
    "Хімічні": ["Наливні", "Хімічні наливні", "тис. тонн", false],
    "Інші наливні вантажі": ["Наливні", "Інші наливні", "тис. тонн", false],
    "СУХОВАНТАЖНІ СИПУЧІ": ["Суховантажні сипучі", null, "тис. тонн", true],
    "Вугілля": ["Суховантажні сипучі", "Вугілля", "тис. тонн", false],
    "в т.ч. імпортне енергетичне вугілля": ["Суховантажні сипучі", "Вугілля", "тис. тонн", true],
    "Кокс": ["Суховантажні сипучі", "Кокс", "тис. тонн", false],
    "Руда всяка": ["Суховантажні сипучі", "Руда всяка", "тис. тонн", false],
    "Будівельні": ["Суховантажні сипучі", "Будівельні", "тис. тонн", false],
    "Цемент": ["Суховантажні сипучі", "Цемент", "тис. тонн", false],
    "Хімічні, мінеральні добрива": ["Суховантажні сипучі", "Добрива сипучі", "тис. тонн", false],
    "Цукор": ["Суховантажні сипучі", "Цукор", "тис. тонн", false],
    "Хлібні - всього": ["Суховантажні сипучі", "Хлібні", "тис. тонн", true],
    "з них зерно": ["Суховантажні сипучі", "Хлібні", "тис. тонн", false],
    "Інші сипучі вантажі": ["Суховантажні сипучі", "Інші сипучі", "тис. тонн", false],
    "ТАРНО-ШТУЧНІ ВАНТАЖІ": ["Тарно-штучні", null, "тис. тонн", true],
    "Автотехніка й сільгосптехніка": ["Тарно-штучні", "Автотехніка", "тис. тонн", false],
    "Лісні вантажі": ["Тарно-штучні", "Лісні вантажі", "тис. тонн", false],
    "Чорні метали - всього": ["Тарно-штучні", "Чорні метали", "тис. тонн", true],
    "з них - чавун": ["Тарно-штучні", "Чорні метали", "тис. тонн", false],
    "- металопрокат": ["Тарно-штучні", "Чорні метали", "тис. тонн", false],
    "- брухт": ["Тарно-штучні", "Чорні метали", "тис. тонн", false],
    "- інші вантажі чорних металів": ["Тарно-штучні", "Чорні метали", "тис. тонн", false],
    "Кольорові метали - всього": ["Тарно-штучні", "Кольорові метали", "тис. тонн", true],
    "з них - прокат": ["Тарно-штучні", "Кольорові метали", "тис. тонн", false],
    "- брухт_кол": ["Тарно-штучні", "Кольорові метали", "тис. тонн", false],
    "- інші вантажі кол.металів": ["Тарно-штучні", "Кольорові метали", "тис. тонн", false],
    "Папір": ["Тарно-штучні", "Папір", "тис. тонн", false],
    "Бавовна,льон та ін.вол.вантажі": ["Тарно-штучні", "Волокнисті вантажі", "тис. тонн", false],
    "Хім.та мін. добрива": ["Тарно-штучні", "Добрива в тарі", "тис. тонн", false],
    "Цемент в тарі": ["Тарно-штучні", "Цемент в тарі", "тис. тонн", false],
    "Пром.товари в ящиках і кіпах": ["Тарно-штучні", "Промтовари", "тис. тонн", false],
    "Нафтопродукти в тарі": ["Тарно-штучні", "Нафтопродукти в тарі", "тис. тонн", false],
    "Продовольчі вантажі   - всього": ["Тарно-штучні", "Продовольчі", "тис. тонн", false],
    "з них - швидкопсовні вантажі": ["Тарно-штучні", "Продовольчі", "тис. тонн", true],
    "Контейнери(тонн)": ["Тарно-штучні", "Контейнери", "тис. тонн", false],
    "Контейнери(шт)": ["Спецпоказники", "Контейнери", "шт", false],
    "Контейнери(теu)": ["Спецпоказники", "Контейнери", "TEU", false],
    "Автомобілі великовантажні (тонн)": ["Тарно-штучні", "Автомобілі великовантажні", "тис. тонн", false],
    "Автомобілі великовантажні (шт)": ["Спецпоказники", "Автомобілі великовантажні", "шт", false],
    "Інші тарно-штучні вантажі": ["Тарно-штучні", "Інші тарно-штучні", "тис. тонн", false]
  };

  function normSpace(v) {
    return String(v ?? "").trim().replace(/\s+/g, " ");
  }

  function getPortCluster(portName) {
    const low = String(portName || "").toLowerCase();
    if (/одес|півден|чорномор/.test(low)) return "Велика Одеса";
    if (/ізмаїл|рені|дунай/.test(low)) return "Дунайський кластер";
    return "Інші";
  }

  function monthNameToNum(v) {
    if (v == null) return null;
    if (typeof v === "number") return v;
    const s = String(v).toLowerCase().trim();
    return UKR_MONTHS[s] || null;
  }

  // Розумний числовий парсер: коректно розпізнає і "2,970.00", і "2 970,50", і "2.61"
  function parseNumSmart(val) {
    if (val === null || val === undefined || val === "") return null;
    if (typeof val === "number") return Number.isFinite(val) ? val : null;
    let s = String(val).replace(/\u00a0/g, "").replace(/\s+/g, "").trim();
    if (!s) return null;
    if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
      s = s.replace(/,/g, "");
    } else if (/^-?\d{1,3}(\.\d{3})+(,\d+)$/.test(s)) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      s = s.replace(",", ".");
    }
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  function toNum(val) {
    const n = parseNumSmart(val);
    return n === null ? 0 : n;
  }

  function toYmd(v) {
    if (v instanceof Date && !Number.isNaN(v.getTime())) {
      const d = new Date(v.getTime() + 12 * 3600 * 1000);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }
    if (typeof v === "number" && v > 25000 && v < 80000) {
      const utc = new Date(Math.round((v - 25569) * 86400 * 1000) + 12 * 3600 * 1000);
      return `${utc.getUTCFullYear()}-${String(utc.getUTCMonth() + 1).padStart(2, "0")}-${String(utc.getUTCDate()).padStart(2, "0")}`;
    }
    if (typeof v === "string") {
      const m = v.trim().match(/^(\d{1,2})\.(\d{1,2})\.(20\d{2})$/);
      if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
      if (/^20\d{2}-\d{2}-\d{2}/.test(v.trim())) return v.trim().slice(0, 10);
    }
    return null;
  }

  function parseTimeStr(timeVal) {
    if (timeVal == null || timeVal === "") return "00:00";
    if (timeVal instanceof Date && !Number.isNaN(timeVal.getTime())) {
      return `${String(timeVal.getHours()).padStart(2, "0")}:${String(timeVal.getMinutes()).padStart(2, "0")}`;
    }
    if (typeof timeVal === "number" && timeVal >= 0 && timeVal < 1) {
      const totalMin = Math.round(timeVal * 24 * 60);
      const hh = Math.floor(totalMin / 60) % 24;
      const mm = totalMin % 60;
      return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    }
    const t = String(timeVal).trim().replace(".", ":");
    if (/^\d{1,2}:\d{2}$/.test(t)) {
      const [h, m] = t.split(":");
      return `${h.padStart(2, "0")}:${m}`;
    }
    return "00:00";
  }

  function parseDateTime(dateVal, timeVal) {
    const ymd = toYmd(dateVal);
    if (!ymd) return null;
    const t = parseTimeStr(timeVal);
    const dt = new Date(`${ymd}T${t}:00`);
    return isNaN(dt.getTime()) ? `${ymd}T00:00:00Z` : dt.toISOString();
  }

  function extractReportMonth(fileName) {
    const fn = String(fileName || "").toLowerCase();
    const ymMatch = fn.match(/(?:^|[^0-9])(0?[1-9]|1[0-2])\.(20\d{2})(?:[^0-9]|$)/);
    if (ymMatch) {
      return `${ymMatch[2]}-${ymMatch[1].padStart(2, "0")}-01`;
    }
    for (const [name, num] of Object.entries(UKR_MONTHS)) {
      if (fn.includes(name)) {
        const yMatch = fn.match(/(20\d{2})/);
        const year = yMatch ? yMatch[1] : String(new Date().getFullYear());
        return `${year}-${String(num).padStart(2, "0")}-01`;
      }
    }
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  }

  function extractReportDate(titleText) {
    const s = String(titleText || "").toLowerCase();
    let monthNum = null;
    for (const [mName, idx] of Object.entries(UKR_MONTHS)) {
      const re = new RegExp(`(^|[^а-яіїєґa-z0-9_])${mName}([^а-яіїєґa-z0-9_]|$)`, "i");
      if (re.test(s)) {
        monthNum = idx;
        break;
      }
    }
    const monthsInTitle = new Set();
    for (const [mName, idx] of Object.entries(UKR_MONTHS)) {
      if (new RegExp(`(^|[^а-яіїєґa-z0-9_])${mName}([^а-яіїєґa-z0-9_]|$)`, "i").test(s)) monthsInTitle.add(idx);
    }
    if (monthsInTitle.size > 1) {
      throw new Error(`Файл накопичувальний (кілька місяців у заголовку: '${String(titleText).trim().slice(0, 90)}'). Завантажуйте помісячні файли.`);
    }
    const ym = s.match(/(20\d{2})/);
    if (!monthNum || !ym) {
      throw new Error(`Не вдалося визначити дату звіту із заголовка: '${titleText}'`);
    }
    const mm = String(monthNum).padStart(2, "0");
    return `${ym[1]}-${mm}-01`;
  }

  function normalizePortName(name) {
    if (!name) return null;
    const low = normSpace(name).toLowerCase();
    if (!low.includes("морський порт") || low.startsWith("всього")) return null;
    if (low.includes("ізмаїл")) return "Ізмаїльський морський порт";
    if (low.includes("реній")) return "Ренійський морський порт";
    if (low.includes("усть-дунай")) return 'Морський порт "Усть-Дунайськ"';
    if (low.includes("одес")) return "Одеський морський порт";
    if (low.includes("півден")) return 'Морський порт "Південний"';
    if (low.includes("чорномор")) return "Морський порт Чорноморськ";
    return null;
  }

  function normalizeOperatorName(name) {
    return normSpace(name).replace(/Элеватор/g, "Елеватор").replace(/Арго/g, "Агро");
  }

  function cleanNote(val) {
    if (val === null || val === undefined) return null;
    const s = String(val).trim();
    if (!s || /^[*.,\-\s]+$/.test(s)) return null;
    return s;
  }

  function mapCorridorPort(rawName) {
    const key = normSpace(rawName).toLowerCase().replace(/-\s+/g, "-");
    if (CORRIDOR_PORT_CANONICAL[key]) return CORRIDOR_PORT_CANONICAL[key];
    return [normSpace(rawName), "Інші порти"];
  }

  function hasForm12Sheet(sheetNames) {
    return (sheetNames || []).some(s => /форма\s*12|реєстр\s*судозаходів/i.test(normSpace(s).replace(/i/g, "і")));
  }

  function hasForm13Sheet(sheetNames) {
    return (sheetNames || []).some(s => /форма\s*13|термінал|причал/i.test(normSpace(s).replace(/i/g, "і")));
  }

  function detectFileType(fileName, sheetNames) {
    const fn = String(fileName || "").toLowerCase();
    const sheets = (sheetNames || []).map(s => normSpace(s).toLowerCase().replace(/i/g, "і"));
    if (fn.includes("коридор") || fn.includes("corridor") || sheets.some(s => ["вантажі", "суднозаходи", "атаки"].includes(s))) {
      return "коридори";
    }
    if (hasForm12Sheet(sheetNames) && hasForm13Sheet(sheetNames)) return "форми-12-13";
    if (hasForm12Sheet(sheetNames)) return "форма-12";
    if (hasForm13Sheet(sheetNames)) return "форма-13";
    if (sheets.some(s => ["експорт", "імпорт", "транзит", "внутрішнє сполучення"].includes(s))) return "23-м";
    return "25-вод";
  }

  function parse23M(wb, includePrevYear) {
    const targetSheets = {
      "експорт": "Експорт",
      "імпорт": "Імпорт",
      "транзит": "Транзит",
      "внутрішнє сполучення": "Внутрішнє сполучення"
    };
    const records = [];
    const warnings = [];
    const sheetsWithoutOperators = [];

    for (const sName of wb.SheetNames) {
      const normS = normSpace(sName).toLowerCase().replace(/i/g, "і");
      if (!targetSheets[normS]) continue;
      const direction = targetSheets[normS];
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sName], { header: 1, raw: true, defval: null });
      if (!rows.length) continue;

      const a1 = rows[0] ? rows[0][0] : null;
      const repDate = extractReportDate(a1);
      const yr = Number(repDate.slice(0, 4));
      const prevDate = `${yr - 1}-${repDate.slice(5, 10)}`;
      const validYears = new Set([String(yr - 1), String(yr), String(yr + 1)]);

      const r4 = rows[3] || [];
      const r5 = rows[4] || [];
      const maxCol = Math.max(r4.length, r5.length);

      const entities = [];
      let currentPort = null;
      let col = 1;
      while (col < maxCol) {
        const header = r4[col];
        const sub = String(r5[col] ?? "").trim();
        if (header && validYears.has(sub)) {
          const hStr = normSpace(header);
          if (!hStr.toLowerCase().startsWith("всього по")) {
            const pMatch = normalizePortName(hStr);
            if (pMatch) {
              currentPort = pMatch;
            } else if (currentPort) {
              entities.push({
                colPrev: col,
                colCurr: col + 1,
                portName: currentPort,
                cluster: getPortCluster(currentPort),
                opName: normalizeOperatorName(hStr)
              });
            }
          }
          col += 3;
        } else {
          col += 1;
        }
      }

      if (!entities.length) {
        sheetsWithoutOperators.push(sName);
        continue;
      }

      let inNonFerrous = false;
      const cargoRowMap = new Map();
      for (let rIdx = 5; rIdx < rows.length; rIdx++) {
        const rawC = rows[rIdx] ? rows[rIdx][0] : null;
        if (!rawC) continue;
        let cName = normSpace(rawC);
        if (cName.toLowerCase().includes("кольорові метали")) inNonFerrous = true;
        if (cName === "- брухт" && inNonFerrous) cName = "- брухт_кол";

        const matchedKey = Object.keys(CARGO_META).find(k => normSpace(k).toLowerCase() === cName.toLowerCase());
        if (matchedKey) {
          cargoRowMap.set(matchedKey, rIdx);
        } else if ((rows[rIdx] || []).slice(1).some(v => typeof v === "number" && v !== 0)) {
          warnings.push(`[${direction}] Невідомий рядок вантажу «${cName}» (рядок ${rIdx + 1}) має дані, але відсутній у CARGO_META — його обсяги НЕ завантажено.`);
        }
      }

      const addForTarget = (targetDate, useCurrCol) => {
        for (const ent of entities) {
          const cIdx = useCurrCol ? ent.colCurr : ent.colPrev;
          let opTonSum = 0;

          for (const [key, rIdx] of cargoRowMap.entries()) {
            const [grp1, grp2, unit, isSummary] = CARGO_META[key];
            if (isSummary) continue;
            const val = toNum(rows[rIdx] ? rows[rIdx][cIdx] : 0);
            if (val === 0) continue;
            records.push({
              report_date: targetDate,
              direction,
              cluster: ent.cluster,
              port_name: ent.portName,
              operator_name: ent.opName,
              cargo_name: key === "- брухт_кол" ? "Брухт кольорових металів" : key,
              group_level_1: grp1,
              group_level_2: grp2,
              unit,
              volume: Math.round(val * 1000) / 1000
            });
            if (unit === "тис. тонн") opTonSum += val;
          }

          const breadRow = cargoRowMap.get("Хлібні - всього");
          const grainRow = cargoRowMap.get("з них зерно");
          if (breadRow !== undefined) {
            const breadTotal = toNum(rows[breadRow] ? rows[breadRow][cIdx] : 0);
            const grain = grainRow !== undefined ? toNum(rows[grainRow] ? rows[grainRow][cIdx] : 0) : 0;
            const breadDiff = Math.round((breadTotal - grain) * 1000) / 1000;
            if (breadDiff > 0.001) {
              records.push({
                report_date: targetDate,
                direction,
                cluster: ent.cluster,
                port_name: ent.portName,
                operator_name: ent.opName,
                cargo_name: "Хлібні (інші / без деталізації)",
                group_level_1: "Суховантажні сипучі",
                group_level_2: "Хлібні",
                unit: "тис. тонн",
                volume: breadDiff
              });
              opTonSum += breadDiff;
            }
          }

          const totalRowIdx = cargoRowMap.get("ВСЬОГО ВАНТАЖІВ");
          if (totalRowIdx !== undefined) {
            const fileTot = toNum(rows[totalRowIdx] ? rows[totalRowIdx][cIdx] : 0);
            if (Math.abs(opTonSum - fileTot) > 0.05) {
              warnings.push(`[${direction} | ${targetDate}] ${ent.opName} (${ent.portName}): сума ${opTonSum.toFixed(2)} т.т vs ВСЬОГО ${fileTot.toFixed(2)} т.т`);
            }
          }
        }
      };

      addForTarget(repDate, true);
      if (includePrevYear) addForTarget(prevDate, false);
    }

    if (sheetsWithoutOperators.length && !records.length) {
      warnings.push("Файл містить лише зведені дані по портах (без колонок операторів, схоже на «без ПО»). Нічого не завантажено — використайте файл «23-м … з ПО».");
    } else if (sheetsWithoutOperators.length) {
      warnings.push(`Аркуші без даних по операторах пропущено: ${sheetsWithoutOperators.join(", ")}`);
    }
    return { records, warnings };
  }

  function locate25VodColumns(rows) {
    const cols = { vPrev: 17, vCurr: 18, reason: 20, work: 21 };
    for (const row of rows.slice(0, 6)) {
      (row || []).forEach((val, idx) => {
        if (!val) return;
        const low = normSpace(val).toLowerCase();
        if (low.includes("кількість оброблених суден")) { cols.vPrev = idx; cols.vCurr = idx + 1; }
        else if (low.includes("причин") && low.includes("падін")) cols.reason = idx;
        else if (low.includes("проведена робота")) cols.work = idx;
      });
    }
    return cols;
  }

  function parse25Vod(wb, includePrevYear) {
    const firstSheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, raw: true, defval: null });
    const repDate = extractReportDate(rows[0] ? rows[0][0] : "");
    const yr = Number(repDate.slice(0, 4));
    const prevDate = `${yr - 1}-${repDate.slice(5, 10)}`;
    const cols = locate25VodColumns(rows);

    const vessels = [];
    const notes = [];
    const warnings = [];
    let currentPort = null;
    let grandTotal = null;

    for (let i = 5; i < rows.length; i++) {
      const r = rows[i] || [];
      if (r[0] && normSpace(r[0]).toLowerCase().startsWith("всього по всім")) {
        grandTotal = { prev: Math.round(toNum(r[cols.vPrev])), curr: Math.round(toNum(r[cols.vCurr])) };
        continue;
      }
      const pMatch = normalizePortName(r[0]);
      if (pMatch) {
        currentPort = pMatch;
        vessels.push({ report_date: repDate, port_name: currentPort, cluster: getPortCluster(currentPort), vessels_count: Math.round(toNum(r[cols.vCurr])) });
        if (includePrevYear) {
          vessels.push({ report_date: prevDate, port_name: currentPort, cluster: getPortCluster(currentPort), vessels_count: Math.round(toNum(r[cols.vPrev])) });
        }
      } else if (currentPort && r[1]) {
        const reason = cleanNote(r[cols.reason]);
        const work = cleanNote(r[cols.work]);
        if (reason || work) {
          notes.push({
            report_date: repDate,
            port_name: currentPort,
            operator_name: normalizeOperatorName(r[1]),
            decline_reason: reason,
            work_done: work
          });
        }
      }
    }

    if (grandTotal) {
      const sum = d => vessels.filter(v => v.report_date === d).reduce((a, v) => a + v.vessels_count, 0);
      if (sum(repDate) !== grandTotal.curr) {
        warnings.push(`Сума суден по портах (${sum(repDate)}) ≠ «Всього по всім морським портам» (${grandTotal.curr}).`);
      }
      if (includePrevYear && sum(prevDate) !== grandTotal.prev) {
        warnings.push(`Сума суден за ${prevDate.slice(0, 7)} (${sum(prevDate)}) ≠ «Всього по всім морським портам» (${grandTotal.prev}).`);
      }
    }
    if (!notes.length && vessels.length) {
      warnings.push("Коментарі по операторах відсутні (можливо, це файл «без ПО» або всі поля порожні).");
    }
    return { vessels, notes, warnings };
  }

  function parseCorridors(wb) {
    const out = { cargo: [], vessels: [], attacks: [] };

    if (wb.Sheets["Вантажі"]) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets["Вантажі"], { header: 1, raw: true, defval: null });
      const r1 = rows[0] || [];
      const r2 = rows[1] || [];
      const portCols = [];
      let lastPort = null;
      for (let c = 2; c < Math.max(r1.length, r2.length); c++) {
        if (r1[c] !== null && r1[c] !== undefined) lastPort = normSpace(r1[c]);
        if (lastPort && r2[c] !== null && r2[c] !== undefined) {
          portCols.push({ c, pName: lastPort, metricType: String(r2[c]).trim() });
        }
      }
      let curYear = null;
      for (let i = 2; i < rows.length; i++) {
        const row = rows[i] || [];
        if (row[0] !== null && row[0] !== undefined) {
          const ym = String(row[0]).match(/(20\d{2})/);
          if (ym) curYear = Number(ym[1]);
        }
        const mRaw = String(row[1] ?? "").trim().toLowerCase();
        const mNum = UKR_MONTHS[mRaw];
        if (!curYear || !mNum) continue;
        const mm = String(mNum).padStart(2, "0");
        const repDate = `${curYear}-${mm}-01`;
        const periodStr = `${curYear}-${mm}`;

        const byPort = new Map();
        for (const pc of portCols) {
          if (pc.pName === "ОДЕСА" || pc.pName === "ДУНАЙ") continue;
          const v = row[pc.c];
          if (v === null || v === undefined || v === "") continue;
          if (!byPort.has(pc.pName)) byPort.set(pc.pName, {});
          byPort.get(pc.pName)[pc.metricType] = Math.round(toNum(v) * 100) / 100;
        }

        for (const [pShort, metrics] of byPort.entries()) {
          const [portFull, cluster] = mapCorridorPort(pShort);
          const tot = metrics["Всього"] || 0;
          const grain = metrics["Зерно"] || 0;
          const other = Math.round(Math.max(tot - grain, 0) * 100) / 100;
          for (const [mType, vol] of [["Всього", tot], ["Зерно", grain], ["Інші вантажі (незернові)", other]]) {
            out.cargo.push({
              report_date: repDate, period_str: periodStr, year: curYear, month: mNum,
              cluster, port_short: pShort, port_name: portFull, metric_type: mType, volume: vol
            });
          }
        }
      }
    }

    if (wb.Sheets["Суднозаходи"]) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets["Суднозаходи"], { header: 1, raw: true, defval: null });
      const r1 = rows[0] || [];
      const sCols = [];
      for (let c = 2; c < r1.length; c++) {
        if (r1[c] !== null && r1[c] !== undefined) {
          const pClean = normSpace(r1[c]);
          if (pClean !== "ОДЕСА" && pClean !== "ДУНАЙ") sCols.push({ c, pClean });
        }
      }
      let curYear = null;
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i] || [];
        if (row[0] !== null && row[0] !== undefined) {
          const ym = String(row[0]).match(/(20\d{2})/);
          if (ym) curYear = Number(ym[1]);
        }
        const mNum = UKR_MONTHS[String(row[1] ?? "").trim().toLowerCase()];
        if (!curYear || !mNum) continue;
        const mm = String(mNum).padStart(2, "0");
        for (const sc of sCols) {
          const v = row[sc.c];
          if (v === null || v === undefined || v === "") continue;
          const [portFull, cluster] = mapCorridorPort(sc.pClean);
          out.vessels.push({
            report_date: `${curYear}-${mm}-01`, period_str: `${curYear}-${mm}`,
            year: curYear, month: mNum, cluster, port_short: sc.pClean, port_name: portFull,
            vessels_count: Math.round(toNum(v))
          });
        }
      }
    }

    if (wb.Sheets["Атаки"]) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets["Атаки"], { header: 1, raw: true, defval: null });
      const dateRowIdx = rows.findIndex(r => (r || []).filter(v => toYmd(v) !== null && !(typeof v === "number" && !(v instanceof Date))).length >= 2);
      const labelRow = { objects: -1, vessels: -1, casualties: -1 };
      rows.forEach((r, i) => {
        const lab = normSpace(r && r[0]).toLowerCase().replace(/[’`]/g, "'");
        if (lab === "об'єкти" || lab === "обєкти") labelRow.objects = i;
        else if (lab === "судна") labelRow.vessels = i;
        else if (lab === "особи") labelRow.casualties = i;
      });
      if (dateRowIdx >= 0) {
        const maxLen = Math.max(0, ...rows.map(r => (r || []).length));
        const val = (ri, c) => (ri >= 0 && rows[ri] ? Math.round(toNum(rows[ri][c])) : 0);
        let prevObj = null, prevVes = null, prevCas = null;
        for (let c = 1; c < maxLen; c++) {
          const dStr = toYmd(rows[dateRowIdx][c]);
          if (!dStr) continue;
          const obj = val(labelRow.objects, c);
          const ves = val(labelRow.vessels, c);
          const cas = val(labelRow.casualties, c);
          out.attacks.push({
            attack_date: dStr, period_str: dStr.slice(0, 7),
            objects_damaged: obj, vessels_damaged: ves, casualties: cas,
            delta_objects: prevObj !== null ? obj - prevObj : 0,
            delta_vessels: prevVes !== null ? ves - prevVes : 0,
            delta_casualties: prevCas !== null ? cas - prevCas : 0
          });
          prevObj = obj; prevVes = ves; prevCas = cas;
        }
      }
    }

    return out;
  }

  // ========== Форма 12: Реєстр судозаходів (raw: true — без втрати дедвейту) ==========
  function parseForm12(wb, fileName) {
    const sheetName = wb.SheetNames.find(n => /форма\s*12|реєстр/i.test(normSpace(n))) || wb.SheetNames[0];
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true });
    const records = [];
    const warnings = [];

    let headerIdx = -1;
    for (let i = 0; i < Math.min(10, rows.length); i++) {
      if (String(rows[i]?.[0] || "").toLowerCase().includes("назва морського порту")) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx < 0) {
      warnings.push("Форма 12: не знайдено рядок заголовків");
      return { records, warnings };
    }

    const reportMonthStr = extractReportMonth(fileName);
    const startRow = (rows[headerIdx + 1]?.[0] == 1 || rows[headerIdx + 1]?.[1] == 2) ? headerIdx + 2 : headerIdx + 1;

    for (let i = startRow; i < rows.length; i++) {
      const r = rows[i];
      if (!r || !r[0]) continue;

      const port = normSpace(r[0]);
      const shipName = normSpace(r[7]).replace(/¶/g, "");
      if (!port || !shipName) continue;

      let imoRaw = r[6] != null ? normSpace(r[6]) : "";
      if (typeof r[6] === "number" && Number.isFinite(r[6])) {
        imoRaw = String(Math.round(r[6])).padStart(7, "0");
      }
      const imo = (!imoRaw || /^бн$/i.test(imoRaw)) ? null : imoRaw;

      records.push({
        report_month: reportMonthStr,
        port,
        seq_no: parseNumSmart(r[1]),
        arrival_ts: parseDateTime(r[2], r[3]),
        departure_ts: parseDateTime(r[4], r[5]),
        imo,
        ship_name: shipName,
        ship_type: normSpace(r[8]),
        flag: normSpace(r[9]),
        dwt: parseNumSmart(r[10]),
        purpose: normSpace(r[11]),
        cargo_name: normSpace(r[12]),
        cargo_qty: parseNumSmart(r[13]),
        agent: normSpace(r[14]),
        source_file: fileName
      });
    }

    if (!records.length) warnings.push("Форма 12: записів не знайдено");
    return { records, warnings };
  }

  // ========== Форма 13: Перевалка по причалах (raw: true) ==========
  function parseForm13(wb, fileName) {
    const sheetName = wb.SheetNames.find(n => /форма\s*13|термінал|причал/i.test(normSpace(n)));
    if (!sheetName) return { records: [], warnings: [] };

    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true });
    const records = [];
    const warnings = [];

    let headerIdx = -1;
    for (let i = 0; i < Math.min(10, rows.length); i++) {
      if (String(rows[i]?.[0] || "").toLowerCase().includes("назва морського порту")) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx < 0) {
      warnings.push("Форма 13: не знайдено рядок заголовків");
      return { records, warnings };
    }

    const fallbackYm = extractReportMonth(fileName);
    const fallbackYear = Number(fallbackYm.slice(0, 4));
    const fallbackMonth = Number(fallbackYm.slice(5, 7));
    const startRow = (rows[headerIdx + 1]?.[0] == 1 || rows[headerIdx + 1]?.[1] == 2) ? headerIdx + 2 : headerIdx + 1;

    for (let i = startRow; i < rows.length; i++) {
      const r = rows[i];
      if (!r || !r[0]) continue;

      const port = normSpace(r[0]);
      const berth = normSpace(r[4]);
      const cargoType = normSpace(r[5]);
      const direction = normSpace(r[6]);
      const vol = parseNumSmart(r[7]);

      if (!port || (!berth && !cargoType && vol === null)) continue;

      records.push({
        report_year: Math.round(parseNumSmart(r[1]) || fallbackYear),
        report_month: monthNameToNum(r[2]) || Math.round(parseNumSmart(r[2]) || fallbackMonth),
        port,
        operator: normSpace(r[3]),
        berth,
        cargo_type: cargoType,
        direction,
        volume: vol ?? 0,
        unit: normSpace(r[8]) || "тис. тонн",
        source_file: fileName
      });
    }

    if (!records.length) warnings.push("Форма 13: записів не знайдено");
    return { records, warnings };
  }

  async function parseExcelFile(file, includePrevYear) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array", cellDates: true });
    return parseWorkbook(wb, file.name, includePrevYear);
  }

  function parseWorkbook(wb, fileName, includePrevYear) {
    const fileType = detectFileType(fileName, wb.SheetNames);
    const fnLower = String(fileName || "").toLowerCase();

    if (/(?:^|[\s._,(])без[\s._-]*по(?:$|[\s._,)])|без_по|безпо/i.test(fnLower)) {
      return {
        fileType, skipped: true, records: [], form13Records: [], vessels: [], notes: [],
        warnings: [`Файл «без ПО» пропущено («${fileName}»). Використовуйте версію «з ПО».`]
      };
    }

    if (/січень\s*[-–]\s*\w+|за\s+січень\s*[-–]/i.test(fnLower) ||
        /січень\s*-\s*(лютий|березень|квітень|травень|червень|липень|серпень|вересень|жовтень|листопад|грудень)/i.test(fnLower)) {
      return {
        fileType, skipped: true, records: [], form13Records: [], vessels: [], notes: [],
        warnings: [`Накопичувальний файл пропущено («${fileName}»). Завантажуйте помісячні файли.`]
      };
    }

    if (fileType === "форми-12-13") {
      const f12 = parseForm12(wb, fileName);
      const f13 = parseForm13(wb, fileName);
      return {
        fileType, records: f12.records, form13Records: f13.records,
        warnings: [...(f12.warnings || []), ...(f13.warnings || [])]
      };
    }
    if (fileType === "форма-12") return { fileType, ...parseForm12(wb, fileName) };
    if (fileType === "форма-13") {
      const f13 = parseForm13(wb, fileName);
      return { fileType, records: [], form13Records: f13.records, warnings: f13.warnings };
    }
    if (fileType === "23-м") return { fileType, ...parse23M(wb, includePrevYear) };
    if (fileType === "25-вод") return { fileType, ...parse25Vod(wb, includePrevYear) };
    return { fileType, corridors: parseCorridors(wb) };
  }

  const api = {
    parseExcelFile, parseWorkbook,
    _internal: { toYmd, parseNumSmart, getPortCluster, parseForm12, parseForm13, parse23M, parse25Vod, parseCorridors, detectFileType }
  };
  if (typeof window !== "undefined") window.ExcelParserJS = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
