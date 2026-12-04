/*DataPort — Full Supabase Auth + Read/Write client (включно з Формами 12/13 та MV-кешем) */
(function () {
  "use strict";

  const LOCAL_SESSION_KEY = "dataport_local_user";
  const PAGE = 1000;

  function getClientConfig() {
    const cfg = window.APP_CONFIG || {};
    return {
      url: String(cfg.SUPABASE_URL || "").trim(),
      anonKey: String(cfg.SUPABASE_ANON_KEY || "").trim()
    };
  }

  function hasValidCredentials() {
    const { url, anonKey } = getClientConfig();
    return Boolean(
      url &&
        anonKey &&
        /^https?:\/\//i.test(url) &&
        !/YOUR_PROJECT|your-project|placeholder/i.test(url) &&
        anonKey.length > 20
    );
  }

  let sdkInstance = null;
  let localUser = null;

  function ensureSdk() {
    if (!hasValidCredentials()) return null;
    if (sdkInstance) return sdkInstance;
    if (window.supabase && typeof window.supabase.createClient === "function") {
      const { url, anonKey } = getClientConfig();
      sdkInstance = window.supabase.createClient(url, anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false
        }
      });
    }
    return sdkInstance;
  }

  function getUser() {
    if (localUser) return localUser;
    try {
      const raw = sessionStorage.getItem(LOCAL_SESSION_KEY);
      if (raw) {
        localUser = JSON.parse(raw);
        return localUser;
      }
    } catch (_) {}
    return null;
  }

  function hasSession() {
    return Boolean(sessionStorage.getItem("dataport_session_active") === "1" || getUser());
  }

  async function signIn(email, password) {
    const cleanEmail = String(email || "").trim();
    const client = ensureSdk();
    if (!client) {
      return {
        user: null,
        error: new Error(
          "Supabase не налаштовано. Додайте SUPABASE_URL і SUPABASE_ANON_KEY у config / GitHub Variables."
        )
      };
    }
    if (!cleanEmail || !password) {
      return {
        user: null,
        error: new Error("Введіть електронну пошту та пароль доступу.")
      };
    }
    const { data, error } = await client.auth.signInWithPassword({
      email: cleanEmail,
      password
    });
    if (error) return { user: null, error };
    localUser = data?.user || { email: cleanEmail };
    try {
      sessionStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify({ email: localUser.email || cleanEmail }));
      sessionStorage.setItem("dataport_session_active", "1");
      sessionStorage.setItem("dataport_user_email", cleanEmail);
    } catch (_) {}
    return { user: localUser, error: null };
  }

  async function signOut() {
    localUser = null;
    try {
      sessionStorage.removeItem(LOCAL_SESSION_KEY);
      sessionStorage.removeItem("dataport_session_active");
      sessionStorage.removeItem("dataport_user_email");
    } catch (_) {}
    const client = ensureSdk();
    if (!client) return { error: null };
    try {
      return await client.auth.signOut();
    } catch (_) {
      return { error: null };
    }
  }

  async function fetchAllRows(client, table, columns) {
    const all = [];
    let from = 0;
    for (;;) {
      const { data, error } = await client
        .from(table)
        .select(columns || "*")
        .range(from, from + PAGE - 1);
      if (error) throw error;
      if (!data || !data.length) break;
      all.push(...data);
      if (data.length < PAGE) break;
      from += PAGE;
    }
    return all;
  }

  function mapCargoViewRow(r) {
    const unit = String(r.unit || "тис. тонн");
    const rawVol = Number(r.volume) || 0;
    const isTeu = /teu/i.test(unit);
    const isPcs = /шт/i.test(unit);
    return {
      period: r.period_str || (r.report_date ? String(r.report_date).slice(0, 7) : ""),
      report_date: r.report_date,
      cluster: r.cluster || "",
      port_name: r.port_name || "",
      direction: r.direction || "",
      group_level_1: r.group_level_1 || "",
      group_level_2: r.group_level_2 || "",
      cargo_name: r.cargo_name || "",
      operator_name: r.operator_name || "",
      ownership_type: r.ownership_type || "",
      volume: isTeu || isPcs ? 0 : rawVol,
      raw_volume: rawVol,
      prev_year: isTeu || isPcs ? 0 : Number(r.volume_prev_year) || 0,
      teu: isTeu ? rawVol : 0,
      vessels: 0,
      unit
    };
  }

  async function fetchAllData() {
    const client = ensureSdk();
    if (!client) return null;

    let cargoRaw = [];
    try {
      cargoRaw = await fetchAllRows(client, "v_cargo_analytics");
    } catch (e) {
      console.warn("v_cargo_analytics:", e?.message || e);
    }

    let ports = [], operators = [], vessels = [], notes = [];
    let corCargo = [], corVessels = [], attacks = [];
    let shipCallsRaw = [], berthsRaw = [];

    try {
      [ports, operators, vessels, notes, corCargo, corVessels, attacks, shipCallsRaw, berthsRaw] = await Promise.all([
        fetchAllRows(client, "dim_ports").catch(() => []),
        fetchAllRows(client, "dim_operators").catch(() => []),
        fetchAllRows(client, "fact_port_vessels").catch(() => []),
        fetchAllRows(client, "fact_operator_notes").catch(() => []),
        fetchAllRows(client, "fact_corridors_cargo").catch(() => []),
        fetchAllRows(client, "fact_corridors_vessels").catch(() => []),
        fetchAllRows(client, "fact_corridors_attacks").catch(() => []),
        fetchAllRows(client, "fact_ship_calls").catch(() => []),
        fetchAllRows(client, "fact_berth_cargo").catch(() => [])
      ]);
    } catch (e) {
      console.warn("dim/fact fetch:", e?.message || e);
    }

    const portById = Object.fromEntries((ports || []).map((p) => [p.port_id, p]));
    const opById = Object.fromEntries((operators || []).map((o) => [o.operator_id, o]));

    const cargo = (cargoRaw || []).map(mapCargoViewRow);

    const portVessels = (vessels || []).map((v) => {
      const p = portById[v.port_id];
      return {
        period: String(v.report_date || "").slice(0, 7),
        report_date: v.report_date || "",
        port_name: p ? p.port_name : "",
        cluster: p ? p.cluster : "",
        vessels_count: Number(v.vessels_count) || 0
      };
    });


    const shipCalls = (shipCallsRaw || []).map((s) => ({
      period: String(s.report_month || s.arrival_ts || "").slice(0, 7),
      port_name: s.port_name || "",
      imo: s.imo || "БН",
      vessel_name: s.ship_name || "",
      ship_name: s.ship_name || "",
      flag: s.flag || "—",
      dwt: s.dwt != null ? Number(s.dwt) : null,
      ship_type: s.ship_type || "",
      purpose: s.purpose || "",
      arrival_ts: s.arrival_ts || "",
      cargo_name: s.cargo_name || "",
      tonnage: Number(s.cargo_qty) || 0
    }));

    const berths = (berthsRaw || []).map((b) => ({
      period: b.period_str || (b.report_year && b.report_month ? `${b.report_year}-${String(b.report_month).padStart(2, "0")}` : ""),
      port_name: b.port_name || "",
      berth_name: b.berth_name || "",
      operator_name: b.operator_name || "",
      cargo_name: b.cargo_name || "",
      direction: b.direction || "",
      volume: Number(b.volume) || 0,
      unit: b.unit || "тис. тонн"
    }));

    const notesMapped = (notes || []).map((n) => {
      const p = portById[n.port_id];
      const o = opById[n.operator_id];
      return {
        period: String(n.report_date || "").slice(0, 7),
        port_name: p ? p.port_name : "",
        operator_name: o ? o.canonical_name : "",
        reasons: n.decline_reason || "",
        actions: n.work_done || ""
      };
    });

    const operatorsDict = (operators || []).map((o) => {
      const p = portById[o.port_id];
      return {
        id: o.operator_id,
        raw_name: o.raw_name,
        canonical_name: o.canonical_name,
        port_name: p ? p.port_name : "",
        ownership_type: o.ownership_type || ""
      };
    });

    const corrAgg = {};
    (corCargo || []).forEach((r) => {
      const period = r.period_str || String(r.report_date || "").slice(0, 7);
      const port = r.port_name || "";
      const key = period + "||" + port;
      if (!corrAgg[key]) {
        corrAgg[key] = {
          period,
          cluster: r.cluster || "",
          port_name: port,
          total_volume: 0,
          grain_volume: 0,
          vessels: 0
        };
      }
      const mt = String(r.metric_type || "").toLowerCase();
      const vol = Number(r.volume) || 0;
      if (mt.includes("всього")) corrAgg[key].total_volume = vol;
      else if (mt.includes("зерн")) corrAgg[key].grain_volume = vol;
    });
    (corVessels || []).forEach((v) => {
      const period = v.period_str || String(v.report_date || "").slice(0, 7);
      const key = period + "||" + (v.port_name || "");
      if (corrAgg[key]) corrAgg[key].vessels = Number(v.vessels_count) || 0;
    });

    const attacksMapped = (attacks || []).map((a) => ({
      event_date: a.attack_date || a.event_date || "",
      objects_total: a.objects_damaged ?? null,
      objects_delta: a.delta_objects ?? null,
      vessels_total: a.vessels_damaged ?? null,
      vessels_delta: a.delta_vessels ?? null,
      casualties_total: a.casualties ?? null,
      casualties_delta: a.delta_casualties ?? null
    }));

    return {
      cargo,
      portVessels,
      shipCalls,
      berths,
      corridors: Object.values(corrAgg),
      corridorsRaw: corCargo || [],
      corridorsVessels: corVessels || [],
      attacks: attacksMapped,
      notes: notesMapped,
      operatorsDict
    };
  }

  // ---------- Write helpers ----------
  async function ensurePortsBatch(client, cache, items) {
    const missing = new Map();
    for (const { portName, cluster } of items) {
      const key = String(portName || "").trim();
      if (key && !cache.ports[key] && !missing.has(key)) {
        missing.set(key, { port_name: key, cluster: cluster || "Інші" });
      }
    }
    if (!missing.size) return;
    const rows = Array.from(missing.values());
    const { data, error } = await client
      .from("dim_ports")
      .upsert(rows, { onConflict: "port_name" })
      .select("port_id, port_name");
    if (error) throw error;
    (data || []).forEach((p) => { cache.ports[p.port_name] = p.port_id; });
  }

  async function ensureOperatorsBatch(client, cache, items) {
    const missing = new Map();
    for (const { rawName, portId, ownership } of items) {
      const key = String(rawName || "").trim();
      if (key && !cache.operators[key] && !missing.has(key)) {
        missing.set(key, {
          raw_name: key,
          canonical_name: key,
          port_id: portId || null,
          ownership_type: ownership || "Не визначено"
        });
      }
    }
    if (!missing.size) return;
    const rows = Array.from(missing.values());
    for (let i = 0; i < rows.length; i += 200) {
      const { data, error } = await client
        .from("dim_operators")
        .upsert(rows.slice(i, i + 200), { onConflict: "raw_name" })
        .select("operator_id, raw_name");
      if (error) throw error;
      (data || []).forEach((o) => { cache.operators[o.raw_name] = o.operator_id; });
    }
  }

  async function ensureCargoBatch(client, cache, items) {
    const missing = new Map();
    for (const { cargoName, group1, group2, unit } of items) {
      const key = String(cargoName || "").trim();
      if (key && !cache.cargo[key] && !missing.has(key)) {
        missing.set(key, {
          cargo_name: key,
          group_level_1: group1 || null,
          group_level_2: group2 || null,
          unit: unit || "тис. тонн"
        });
      }
    }
    if (!missing.size) return;
    const rows = Array.from(missing.values());
    for (let i = 0; i < rows.length; i += 200) {
      const { data, error } = await client
        .from("dim_cargo")
        .upsert(rows.slice(i, i + 200), { onConflict: "cargo_name" })
        .select("cargo_id, cargo_name");
      if (error) throw error;
      (data || []).forEach((c) => { cache.cargo[c.cargo_name] = c.cargo_id; });
    }
  }

  async function chunkedInsert(client, table, rows, size) {
    size = size || 300;
    for (let i = 0; i < rows.length; i += size) {
      const slice = rows.slice(i, i + size);
      const { error } = await client.from(table).insert(slice);
      if (error) throw error;
    }
  }

  async function save23M(client, cache, records) {
    if (!records || !records.length) return { inserted: 0 };

    await ensurePortsBatch(client, cache, records.map((r) => ({ portName: r.port_name, cluster: r.cluster })));
    await ensureOperatorsBatch(
      client,
      cache,
      records.map((r) => ({
        rawName: r.operator_name,
        portId: cache.ports[String(r.port_name || "").trim()],
        ownership: r.ownership_type
      }))
    );
    await ensureCargoBatch(
      client,
      cache,
      records.map((r) => ({
        cargoName: r.cargo_name,
        group1: r.group_level_1,
        group2: r.group_level_2,
        unit: r.unit
      }))
    );

    const byKey = {};
    for (const r of records) {
      const k = r.report_date + "||" + r.direction;
      if (!byKey[k]) byKey[k] = [];
      byKey[k].push(r);
    }

    let inserted = 0;
    for (const [k, group] of Object.entries(byKey)) {
      const [reportDate, direction] = k.split("||");
      const { error: delErr } = await client
        .from("fact_cargo_turnover")
        .delete()
        .eq("report_date", reportDate)
        .eq("direction", direction);
      if (delErr) throw delErr;

      // Дедуплікація по бізнес-ключу uq_fact_cargo_biz
      const dedup = new Map();
      for (const r of group) {
        const portId = cache.ports[String(r.port_name || "").trim()];
        const opId = cache.operators[String(r.operator_name || "").trim()];
        const cargoId = cache.cargo[String(r.cargo_name || "").trim()];
        const unit = r.unit || "тис. тонн";
        if (!portId || !opId || !cargoId) continue;
        const bizKey = `${reportDate}|${direction}|${portId}|${opId}|${cargoId}|${unit}`;
        const prev = dedup.get(bizKey);
        const vol = Number(r.volume) || 0;
        if (prev) {
          prev.volume = Math.round((prev.volume + vol) * 1000) / 1000;
        } else {
          dedup.set(bizKey, {
            report_date: reportDate,
            direction,
            port_id: portId,
            operator_id: opId,
            cargo_id: cargoId,
            unit,
            volume: vol
          });
        }
      }
      const rows = Array.from(dedup.values());
      await chunkedInsert(client, "fact_cargo_turnover", rows);
      inserted += rows.length;
    }
    return { inserted };
  }

  async function save25Vod(client, cache, vessels, notes) {
    const portItems = [
      ...(vessels || []).map((v) => ({ portName: v.port_name })),
      ...(notes || []).map((n) => ({ portName: n.port_name }))
    ];
    await ensurePortsBatch(client, cache, portItems);
    await ensureOperatorsBatch(
      client,
      cache,
      (notes || []).map((n) => ({
        rawName: n.operator_name,
        portId: cache.ports[String(n.port_name || "").trim()]
      }))
    );

    const vMap = new Map();
    for (const v of vessels || []) {
      const portId = cache.ports[String(v.port_name || "").trim()];
      if (!portId) continue;
      vMap.set(`${v.report_date}|${portId}`, {
        report_date: v.report_date,
        port_id: portId,
        vessels_count: Number(v.vessels_count) || 0
      });
    }
    const vRows = Array.from(vMap.values());
    for (let i = 0; i < vRows.length; i += 200) {
      const { error } = await client
        .from("fact_port_vessels")
        .upsert(vRows.slice(i, i + 200), { onConflict: "report_date,port_id" });
      if (error) throw error;
    }

    const nMap = new Map();
    for (const n of notes || []) {
      const portId = cache.ports[String(n.port_name || "").trim()];
      const opId = cache.operators[String(n.operator_name || "").trim()];
      if (!portId || !opId) continue;
      nMap.set(`${n.report_date}|${portId}|${opId}`, {
        report_date: n.report_date,
        port_id: portId,
        operator_id: opId,
        decline_reason: n.decline_reason || null,
        work_done: n.work_done || null
      });
    }
    const nRows = Array.from(nMap.values());
    for (let i = 0; i < nRows.length; i += 200) {
      const { error } = await client
        .from("fact_operator_notes")
        .upsert(nRows.slice(i, i + 200), { onConflict: "report_date,port_id,operator_id" });
      if (error) throw error;
    }

    return { vessels: vRows.length, notes: nRows.length };
  }

  async function saveForm12(client, records, fileName) {
    if (!records || !records.length) return 0;
    const byMonth = {};
    for (const r of records) {
      const m = String(r.report_month || "").slice(0, 7);
      if (!m) continue;
      if (!byMonth[m]) byMonth[m] = [];
      byMonth[m].push({
        report_month: m,
        port_name: r.port || r.port_name || "Не вказано",
        seq_no: r.seq_no ?? null,
        arrival_ts: r.arrival_ts || null,
        departure_ts: r.departure_ts || null,
        imo: r.imo || null,
        ship_name: r.ship_name || "Не вказано",
        ship_type: r.ship_type || null,
        flag: r.flag || null,
        dwt: r.dwt ?? null,
        purpose: r.purpose || null,
        cargo_name: r.cargo_name || null,
        cargo_qty: r.cargo_qty ?? null,
        agent: r.agent || null,
        source_file: r.source_file || fileName || null
      });
    }
    let inserted = 0;
    for (const [monthStr, rows] of Object.entries(byMonth)) {
      const { error: delErr } = await client
        .from("fact_ship_calls")
        .delete()
        .eq("report_month", monthStr);
      if (delErr) throw delErr;
      await chunkedInsert(client, "fact_ship_calls", rows);
      inserted += rows.length;
    }
    return inserted;
  }

  async function saveForm13(client, records, fileName) {
    if (!records || !records.length) return 0;
    const byPeriod = {};
    for (const r of records) {
      const yr = Number(r.report_year) || new Date().getFullYear();
      const mo = Number(r.report_month) || 1;
      const periodStr = `${yr}-${String(mo).padStart(2, "0")}`;
      if (!byPeriod[periodStr]) byPeriod[periodStr] = [];
      byPeriod[periodStr].push({
        report_year: yr,
        report_month: mo,
        period_str: periodStr,
        port_name: r.port || r.port_name || "Не вказано",
        operator_name: r.operator || r.operator_name || null,
        berth_name: r.berth || r.berth_name || null,
        cargo_name: r.cargo_type || r.cargo_name || null,
        direction: r.direction || null,
        volume: Number(r.volume) || 0,
        unit: r.unit || "тис. тонн",
        source_file: r.source_file || fileName || null
      });
    }
    let inserted = 0;
    for (const [periodStr, rows] of Object.entries(byPeriod)) {
      const { error: delErr } = await client
        .from("fact_berth_cargo")
        .delete()
        .eq("period_str", periodStr);
      if (delErr) throw delErr;
      await chunkedInsert(client, "fact_berth_cargo", rows);
      inserted += rows.length;
    }
    return inserted;
  }

  async function saveCorridors(client, corridorsObj) {
    const cargo = corridorsObj?.cargo || [];
    const vessels = corridorsObj?.vessels || [];
    const attacks = corridorsObj?.attacks || [];

    const { error: e1 } = await client.from("fact_corridors_cargo").delete().gte("report_date", "1900-01-01");
    if (e1) console.warn(e1);
    const { error: e2 } = await client.from("fact_corridors_vessels").delete().gte("report_date", "1900-01-01");
    if (e2) console.warn(e2);
    const { error: e3 } = await client.from("fact_corridors_attacks").delete().gte("attack_date", "1900-01-01");
    if (e3) console.warn(e3);

    if (cargo.length) {
      const rows = cargo.map((r) => ({
        report_date: r.report_date,
        period_str: r.period_str,
        year: r.year,
        month: r.month,
        cluster: r.cluster,
        port_short: r.port_short,
        port_name: r.port_name,
        metric_type: r.metric_type,
        volume: Number(r.volume) || 0
      }));
      await chunkedInsert(client, "fact_corridors_cargo", rows);
    }
    if (vessels.length) {
      const rows = vessels.map((r) => ({
        report_date: r.report_date,
        period_str: r.period_str,
        year: r.year,
        month: r.month,
        cluster: r.cluster,
        port_short: r.port_short,
        port_name: r.port_name,
        vessels_count: Number(r.vessels_count) || 0
      }));
      await chunkedInsert(client, "fact_corridors_vessels", rows);
    }
    if (attacks.length) {
      const rows = attacks.map((a) => ({
        attack_date: a.attack_date || a.event_date || a.report_date,
        period_str: a.period_str || null,
        objects_damaged: a.objects_damaged ?? a.objects_total ?? null,
        vessels_damaged: a.vessels_damaged ?? a.vessels_total ?? null,
        casualties: a.casualties ?? a.casualties_total ?? null,
        delta_objects: a.delta_objects ?? a.objects_delta ?? null,
        delta_vessels: a.delta_vessels ?? a.vessels_delta ?? null,
        delta_casualties: a.delta_casualties ?? a.casualties_delta ?? null
      }));
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await client
          .from("fact_corridors_attacks")
          .upsert(rows.slice(i, i + 200), { onConflict: "attack_date" });
        if (error) throw error;
      }
    }
    return { cargo: cargo.length, vessels: vessels.length, attacks: attacks.length };
  }

  async function saveParsedBatch(parsedItems, onProgress) {
    const client = ensureSdk();
    if (!client) throw new Error("Supabase не налаштовано");

    const { data: sess } = await client.auth.getSession();
    if (!sess?.session) {
      throw new Error("Немає активної сесії Supabase. Увійдіть як admin/editor.");
    }

    const cache = { ports: {}, operators: {}, cargo: {} };
    try {
      const [ports, ops, cargos] = await Promise.all([
        fetchAllRows(client, "dim_ports"),
        fetchAllRows(client, "dim_operators"),
        fetchAllRows(client, "dim_cargo")
      ]);
      ports.forEach((p) => { cache.ports[p.port_name] = p.port_id; });
      ops.forEach((o) => { cache.operators[o.raw_name] = o.operator_id; });
      cargos.forEach((c) => { cache.cargo[c.cargo_name] = c.cargo_id; });
    } catch (_) {}

    const activeItems = (parsedItems || []).filter((item) => item && !item.skipped);
    const summary = [];

    for (let idx = 0; idx < activeItems.length; idx++) {
      const item = activeItems[idx];
      const res = item.result || item;
      const ft = res.fileType || "";
      if (typeof onProgress === "function") {
        onProgress(`[${idx + 1}/${activeItems.length}] Запис ${item.fileName} (${ft})…`);
      }

      try {
        if (ft === "23-м" && res.records?.length) {
          const r = await save23M(client, cache, res.records);
          const entry = { file: item.fileName, type: ft, ...r };
          summary.push(entry);
          if (typeof onProgress === "function") onProgress(`  ✓ ${item.fileName}: ${r.inserted} рядків`, "ok");
        } else if (ft === "25-вод") {
          const r = await save25Vod(client, cache, res.vessels || [], res.notes || []);
          const entry = { file: item.fileName, type: ft, ...r };
          summary.push(entry);
          if (typeof onProgress === "function") onProgress(`  ✓ ${item.fileName}: суден=${r.vessels}, приміток=${r.notes}`, "ok");
        } else if (ft === "коридори") {
          const obj = res.corridors || res;
          const r = await saveCorridors(client, obj);
          const entry = { file: item.fileName, type: ft, ...r };
          summary.push(entry);
          if (typeof onProgress === "function") onProgress(`  ✓ ${item.fileName}: вантажі=${r.cargo}, судна=${r.vessels}, інциденти=${r.attacks}`, "ok");
        } else if (ft === "форми-12-13" || ft === "форма-12" || ft === "форма-13") {
          const shipCnt = await saveForm12(client, res.records || [], item.fileName);
          const berthCnt = await saveForm13(client, res.form13Records || [], item.fileName);
          const entry = { file: item.fileName, type: ft, shipCalls: shipCnt, berths: berthCnt };
          summary.push(entry);
          if (typeof onProgress === "function") onProgress(`  ✓ ${item.fileName}: суднозаходів=${shipCnt}, причалів=${berthCnt}`, "ok");
        } else {
          summary.push({ file: item.fileName, type: ft, skipped: true, reason: "Невідомий тип файлу" });
        }
      } catch (err) {
        const msg = err?.message || String(err);
        summary.push({ file: item.fileName, type: ft, error: msg });
        if (typeof onProgress === "function") onProgress(`  ✗ ${item.fileName}: ${msg}`, "err");
        throw err;
      }
    }

    // Автооновлення MV-кешу після завантаження
    try {
      if (typeof onProgress === "function") onProgress("Оновлення кешу Materialized Views…");
      await client.rpc("refresh_dataport_cache", { p_force: false });
      if (typeof onProgress === "function") onProgress("  ✓ Кеш MV оновлено.", "ok");
    } catch (e) {
      if (typeof onProgress === "function") {
        onProgress(`  ! Попередження MV-кешу: ${e?.message || e}`, "warn");
      }
    }

    return summary;
  }

  window.supabaseClient = {
    isSupabaseConfigured: hasValidCredentials,
    hasValidCredentials,
    hasSession,
    getUser,
    signIn,
    signOut,
    fetchAllData,
    saveParsedBatch,
    ensureSdk
  };
  window.sbClient = window.supabaseClient;
})();