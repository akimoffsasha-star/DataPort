// Клієнт Supabase для DataPort: вхід (Supabase Auth), REST-запити з пагінацією, безпечні записи.
// Доступ до даних захищено RLS у БД (див. supabase/schema.sql): без входу таблиці порожні/недоступні.
(function () {
  const cfg = window.APP_CONFIG || {};
  const SESSION_STORAGE_KEY = "dataport_sb_session_v1";
  const PAGE_SIZE = 1000; // Supabase за замовчуванням віддає не більше 1000 рядків за запит
  const WRITE_CHUNK = 400;

  // Кластери відомих портів (нові порти з файлів потрапляють у «Інші», доки їх не змінять вручну)
  const PORT_CLUSTERS = {
    "Ізмаїльський морський порт": "Дунайський кластер",
    "Ренійський морський порт": "Дунайський кластер",
    'Морський порт "Усть-Дунайськ"': "Дунайський кластер",
    "Одеський морський порт": "Велика Одеса",
    'Морський порт "Південний"': "Велика Одеса",
    "Морський порт Чорноморськ": "Велика Одеса"
  };
  const STATE_OPERATORS = new Set([
    "ДП «Ізмаїльський МТП»",
    "ДП «МТП «Південний»",
    "ДП «Ренійский МТП»",
    'Морський торговельний порт "Чорноморськ"'
  ]);

  function isSupabaseConfigured() {
    return (
      typeof cfg.SUPABASE_URL === "string" &&
      cfg.SUPABASE_URL.startsWith("https://") &&
      !cfg.SUPABASE_URL.includes("YOUR-PROJECT-REF") &&
      typeof cfg.SUPABASE_ANON_KEY === "string" &&
      cfg.SUPABASE_ANON_KEY.length > 20 &&
      !cfg.SUPABASE_ANON_KEY.includes("YOUR-SUPABASE-ANON-KEY")
    );
  }

  const baseUrl = () => String(cfg.SUPABASE_URL || "").replace(/\/+$/, "");

  // ------------------------------------------------------------------ Auth
  let session = null;
  try {
    session = JSON.parse(sessionStorage.getItem(SESSION_STORAGE_KEY) || "null");
  } catch (_) {
    session = null;
  }

  function saveSession(s) {
    session = s;
    try {
      if (s) sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(s));
      else sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch (_) { /* приватний режим — сесія живе лише в пам'яті */ }
  }

  function normalizeSession(j) {
    return {
      access_token: j.access_token,
      refresh_token: j.refresh_token,
      expires_at: Date.now() + (Number(j.expires_in) || 3600) * 1000,
      email: (j.user && j.user.email) || "",
      role: (j.user && j.user.app_metadata && j.user.app_metadata.role) || "viewer"
    };
  }

  async function authRequest(grantType, body) {
    const res = await fetch(`${baseUrl()}/auth/v1/token?grant_type=${grantType}`, {
      method: "POST",
      headers: { apikey: cfg.SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = j.error_description || j.msg || j.message || `HTTP ${res.status}`;
      throw new Error(msg);
    }
    return normalizeSession(j);
  }

  async function signIn(email, password) {
    saveSession(await authRequest("password", { email, password }));
    return session;
  }

  async function refreshSession() {
    if (!session || !session.refresh_token) throw new Error("Сесія завершена. Увійдіть знову.");
    try {
      saveSession(await authRequest("refresh_token", { refresh_token: session.refresh_token }));
    } catch (e) {
      saveSession(null);
      throw new Error("Сесія завершена. Увійдіть знову.");
    }
    return session;
  }

  async function signOut() {
    const token = session && session.access_token;
    saveSession(null);
    if (token && isSupabaseConfigured()) {
      try {
        await fetch(`${baseUrl()}/auth/v1/logout`, {
          method: "POST",
          headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` }
        });
      } catch (_) { /* не критично */ }
    }
  }

  const hasSession = () => !!(session && session.access_token);
  const getUser = () => (session ? { email: session.email, role: session.role } : null);
  const canWrite = () => !!session && ["admin", "editor"].includes(session.role);

  // ------------------------------------------------------------------ REST
  function headers(prefer) {
    const h = {
      apikey: cfg.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${(session && session.access_token) || cfg.SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json"
    };
    if (prefer) h.Prefer = prefer;
    return h;
  }

  // Єдина точка виклику REST: автооновлення токена при 401/протермінуванні
  async function rest(method, path, { body, prefer } = {}) {
    if (session && session.expires_at && Date.now() > session.expires_at - 30000) {
      await refreshSession();
    }
    const doFetch = () =>
      fetch(`${baseUrl()}/rest/v1/${path}`, {
        method,
        headers: headers(prefer),
        body: body === undefined ? undefined : JSON.stringify(body)
      });
    let res = await doFetch();
    if (res.status === 401 && session) {
      await refreshSession();
      res = await doFetch();
    }
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Supabase ${method} ${path.split("?")[0]} [${res.status}]: ${txt}`);
    }
    return res.status === 204 ? null : res.json().catch(() => null);
  }

  // Повна вибірка з пагінацією (order має бути детермінованим!)
  async function selectAll(pathWithQuery) {
    const out = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const page = await rest("GET", `${pathWithQuery}&limit=${PAGE_SIZE}&offset=${offset}`);
      out.push(...(page || []));
      if (!page || page.length < PAGE_SIZE) break;
    }
    return out;
  }

  // mode: "ignore" — існуючі записи НЕ змінюються (довідники); "merge" — оновлюються (факти)
  async function upsert(table, rows, onConflict, mode = "merge") {
    if (!rows || !rows.length) return;
    const resolution = mode === "ignore" ? "ignore-duplicates" : "merge-duplicates";
    for (let i = 0; i < rows.length; i += WRITE_CHUNK) {
      await rest("POST", `${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
        body: rows.slice(i, i + WRITE_CHUNK),
        prefer: `resolution=${resolution},return=minimal`
      });
    }
  }

  async function insert(table, rows) {
    for (let i = 0; i < rows.length; i += WRITE_CHUNK) {
      await rest("POST", table, { body: rows.slice(i, i + WRITE_CHUNK), prefer: "return=minimal" });
    }
  }

  const del = (table, filter) => rest("DELETE", `${table}?${filter}`, { prefer: "return=minimal" });
  const patch = (table, filter, obj) => rest("PATCH", `${table}?${filter}`, { body: obj, prefer: "return=minimal" });

  // ------------------------------------------------------------------ Читання
  async function loadAllData() {
    if (!isSupabaseConfigured()) {
      if (cfg.ENABLE_DEMO_FALLBACK && window.DataPortDemo) return window.DataPortDemo();
      throw new Error("Не заповнено SUPABASE_URL або SUPABASE_ANON_KEY у config.js");
    }

    const optional = p => selectAll(p).catch(() => []);
    const [viewRows, portsRows, vesselRows, noteRows, opRows, corCargo, corVessels, corAttacks, shipCallsRows, cargoByBerthRows] =
      await Promise.all([
        selectAll("v_cargo_analytics?select=*&order=report_date.desc,fact_id.asc"),
        selectAll("dim_ports?select=port_id,port_name,cluster&order=port_id.asc"),
        selectAll("fact_port_vessels?select=report_date,port_id,vessels_count&order=report_date.desc,port_id.asc"),
        selectAll("fact_operator_notes?select=report_date,port_id,operator_id,decline_reason,work_done&order=report_date.desc,port_id.asc,operator_id.asc"),
        selectAll("dim_operators?select=operator_id,raw_name,canonical_name,port_id,ownership_type&order=operator_id.asc"),
        optional("fact_corridors_cargo?select=*&order=report_date.asc,port_name.asc,metric_type.asc"),
        optional("fact_corridors_vessels?select=*&order=report_date.asc,port_name.asc"),
        optional("fact_corridors_attacks?select=*&order=attack_date.asc"),
        optional("fact_ship_calls?select=*&order=report_month.desc,port.asc,seq_no.asc"),
        optional("fact_cargo_by_berth?select=*&order=report_year.desc,report_month.desc,port.asc")
      ]);

    const portById = new Map(portsRows.map(p => [p.port_id, p]));
    const opById = new Map(opRows.map(o => [o.operator_id, o]));
    const num = v => (v === null || v === undefined ? null : Number(v));

    const cargoView = viewRows.map(r => {
      const dt = String(r.report_date || "").slice(0, 10);
      return {
        ...r,
        report_date: dt,
        period_str: dt.slice(0, 7),
        volume: Number(r.volume || 0),
        volume_prev_month: num(r.volume_prev_month),
        volume_prev_year: num(r.volume_prev_year)
      };
    });

    const vessels = vesselRows.map(v => {
      const dt = String(v.report_date || "").slice(0, 10);
      const p = portById.get(v.port_id) || {};
      return {
        report_date: dt,
        period_str: dt.slice(0, 7),
        cluster: p.cluster || "Інші",
        port_name: p.port_name || `Порт #${v.port_id}`,
        vessels_count: Number(v.vessels_count || 0)
      };
    });

    const notes = noteRows.map(n => {
      const p = portById.get(n.port_id) || {};
      const o = opById.get(n.operator_id) || {};
      return {
        report_date: String(n.report_date || "").slice(0, 7),
        port_name: p.port_name || `Порт #${n.port_id}`,
        operator_name: o.canonical_name || o.raw_name || `Оператор #${n.operator_id}`,
        decline_reason: n.decline_reason || "—",
        work_done: n.work_done || "—"
      };
    });

    const operators = opRows.map(o => ({ ...o, port_name: (portById.get(o.port_id) || {}).port_name || "—" }));

    return {
      source: "supabase",
      cargoView, vessels, notes, operators,
      corridorsCargo: corCargo,
      corridorsVessels: corVessels,
      corridorsAttacks: corAttacks,
      shipCalls: shipCallsRows || [],
      cargoByBerth: cargoByBerthRows || []
    };
  }

  // ------------------------------------------------------------------ Запис
  function requireWrite() {
    if (!isSupabaseConfigured()) {
      throw new Error("Для запису в БД налаштуйте SUPABASE_URL та SUPABASE_ANON_KEY (config.js).");
    }
    if (!canWrite()) {
      throw new Error("Недостатньо прав: запис дозволено ролям admin/editor (див. README, розділ «Користувачі»).");
    }
  }

  async function syncAndSaveCargo(rows) {
    requireWrite();
    if (!rows || !rows.length) return 0;

    // Довідники: ignore-duplicates — наявні кластери та ручні правки операторів не затираються
    const ports = [...new Set(rows.map(r => r.port_name).filter(Boolean))];
    await upsert("dim_ports", ports.map(p => ({ port_name: p, cluster: PORT_CLUSTERS[p] || "Інші" })), "port_name", "ignore");
    const portMap = new Map((await selectAll("dim_ports?select=port_id,port_name&order=port_id.asc")).map(p => [p.port_name, p.port_id]));

    const opSeed = new Map();
    for (const r of rows) {
      if (r.operator_name && !opSeed.has(r.operator_name)) {
        opSeed.set(r.operator_name, {
          raw_name: r.operator_name,
          canonical_name: r.operator_name,
          port_id: portMap.get(r.port_name) || null,
          ownership_type: STATE_OPERATORS.has(r.operator_name) ? "Державний" : "Не визначено"
        });
      }
    }
    await upsert("dim_operators", [...opSeed.values()], "raw_name", "ignore");
    const opMap = new Map((await selectAll("dim_operators?select=operator_id,raw_name&order=operator_id.asc")).map(o => [o.raw_name, o.operator_id]));

    const cargoSeed = new Map();
    for (const r of rows) {
      if (r.cargo_name && !cargoSeed.has(r.cargo_name)) {
        cargoSeed.set(r.cargo_name, {
          cargo_name: r.cargo_name,
          group_level_1: r.group_level_1 || "Інші",
          group_level_2: r.group_level_2 || null,
          unit: r.unit || "тис. тонн"
        });
      }
    }
    await upsert("dim_cargo", [...cargoSeed.values()], "cargo_name", "ignore");
    const cargoMap = new Map((await selectAll("dim_cargo?select=cargo_id,cargo_name&order=cargo_id.asc")).map(c => [c.cargo_name, c.cargo_id]));

    const facts = rows
      .map(r => ({
        report_date: r.report_date,
        direction: r.direction,
        port_id: portMap.get(r.port_name),
        operator_id: opMap.get(r.operator_name),
        cargo_id: cargoMap.get(r.cargo_name),
        unit: r.unit || "тис. тонн",
        volume: Number(r.volume || 0)
      }))
      .filter(x => x.port_id && x.operator_id && x.cargo_id);
    if (facts.length !== rows.length) {
      throw new Error(`Не вдалося зіставити ${rows.length - facts.length} рядків з довідниками — запис скасовано.`);
    }

    // Перезапис лише тих місяців, що є у файлі
    for (const d of [...new Set(facts.map(f => f.report_date))]) {
      await del("fact_cargo_turnover", `report_date=eq.${encodeURIComponent(d)}`);
    }
    await insert("fact_cargo_turnover", facts);
    return facts.length;
  }

  async function save25VodToSupabase(vesselsRows, notesRows) {
    requireWrite();
    const ports = [...new Set([...(vesselsRows || []), ...(notesRows || [])].map(r => r.port_name).filter(Boolean))];
    await upsert("dim_ports", ports.map(p => ({ port_name: p, cluster: PORT_CLUSTERS[p] || "Інші" })), "port_name", "ignore");
    const portMap = new Map((await selectAll("dim_ports?select=port_id,port_name&order=port_id.asc")).map(p => [p.port_name, p.port_id]));

    if (notesRows && notesRows.length) {
      const opSeed = new Map();
      for (const n of notesRows) {
        if (!opSeed.has(n.operator_name)) {
          opSeed.set(n.operator_name, {
            raw_name: n.operator_name,
            canonical_name: n.operator_name,
            port_id: portMap.get(n.port_name) || null,
            ownership_type: STATE_OPERATORS.has(n.operator_name) ? "Державний" : "Не визначено"
          });
        }
      }
      await upsert("dim_operators", [...opSeed.values()], "raw_name", "ignore");
    }
    const opMap = new Map((await selectAll("dim_operators?select=operator_id,raw_name&order=operator_id.asc")).map(o => [o.raw_name, o.operator_id]));

    let vCount = 0;
    const payloadV = (vesselsRows || [])
      .map(v => ({ report_date: v.report_date, port_id: portMap.get(v.port_name), vessels_count: Number(v.vessels_count || 0) }))
      .filter(x => x.port_id);
    if (payloadV.length) {
      await upsert("fact_port_vessels", payloadV, "report_date,port_id");
      vCount = payloadV.length;
    }

    let nCount = 0;
    const payloadN = (notesRows || [])
      .map(n => ({
        report_date: n.report_date,
        port_id: portMap.get(n.port_name),
        operator_id: opMap.get(n.operator_name),
        decline_reason: n.decline_reason || null,
        work_done: n.work_done || null
      }))
      .filter(x => x.port_id && x.operator_id);
    if (payloadN.length) {
      await upsert("fact_operator_notes", payloadN, "report_date,port_id,operator_id");
      nCount = payloadN.length;
    }
    return { vCount, nCount };
  }

  // Файл «Коридори» містить усю історію: перезаписуємо таблицю цілком
  async function saveCorridorsToSupabase(cor) {
    requireWrite();
    const summary = {};
    if (cor.cargo && cor.cargo.length) {
      await del("fact_corridors_cargo", "period_str=not.is.null");
      await insert("fact_corridors_cargo", cor.cargo);
      summary.cargo = cor.cargo.length;
    }
    if (cor.vessels && cor.vessels.length) {
      await del("fact_corridors_vessels", "period_str=not.is.null");
      await insert("fact_corridors_vessels", cor.vessels);
      summary.vessels = cor.vessels.length;
    }
    if (cor.attacks && cor.attacks.length) {
      await del("fact_corridors_attacks", "attack_date=not.is.null"); // було neq.__none__ → помилка типу date
      await insert("fact_corridors_attacks", cor.attacks);
      summary.attacks = cor.attacks.length;
    }
    return summary;
  }

  async function updateOperatorsInSupabase(updatedRows) {
    requireWrite();
    for (const r of updatedRows) {
      await patch("dim_operators", `operator_id=eq.${encodeURIComponent(r.operator_id)}`, {
        canonical_name: r.canonical_name,
        ownership_type: r.ownership_type
      });
    }
  }

  async function deletePeriodFromSupabase(reportDate) {
    requireWrite();
    const f = `report_date=eq.${encodeURIComponent(reportDate)}`;
    await del("fact_cargo_turnover", f);
    await del("fact_port_vessels", f);
    await del("fact_operator_notes", f);
  }


  // ===== Форма 12 =====
  async function saveShipCallsToSupabase(records) {
    requireWrite();
    if (!records || !records.length) return 0;
    // Перезаписуємо дані цього місяця для цих портів (простіший варіант — повний insert)
    const months = [...new Set(records.map(r => r.report_month).filter(Boolean))];
    for (const m of months) {
      await del("fact_ship_calls", `report_month=eq.${encodeURIComponent(m)}`);
    }
    await insert("fact_ship_calls", records);
    return records.length;
  }

  // ===== Форма 13 =====
async function saveCargoByBerthToSupabase(records) {
    requireWrite();
    if (!records || !records.length) return 0;
    const validKeys = [...new Set(
      records
        .map(r => ({ y: Number(r.report_year), m: Number(r.report_month) }))
        .filter(x => Number.isInteger(x.y) && x.y > 1900 && Number.isInteger(x.m) && x.m >= 1 && x.m <= 12)
        .map(x => `${x.y}-${String(x.m).padStart(2, "0")}`)
    )];
    for (const k of validKeys) {
      const [y, m] = k.split("-");
      await del("fact_cargo_by_berth", `report_year=eq.${Number(y)}&report_month=eq.${Number(m)}`);
    }
    await insert("fact_cargo_by_berth", records);
    return records.length;
  }


  // Для GitHub Actions keep-alive / діагностики
  async function ping() {
    return rest("GET", "dim_ports?select=port_id&limit=1");
  }

  window.DataPortDB = {
    isSupabaseConfigured, loadAllData,
    signIn, signOut, hasSession, getUser, canWrite,
    syncAndSaveCargo, save25VodToSupabase, saveCorridorsToSupabase,
    saveShipCallsToSupabase, saveCargoByBerthToSupabase,
    updateOperatorsInSupabase, deletePeriodFromSupabase, ping
  };
})();
