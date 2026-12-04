/* DataPort BI — Full Supabase Auth + Read/Write client */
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
      volume: Number(r.volume) || 0,
      prev_year: Number(r.volume_prev_year) || 0,
      teu: /teu/i.test(String(r.unit || "")) ? Number(r.volume) || 0 : 0,
      vessels: 0,
      unit: r.unit || "тис. тонн"
    };
  }

  async function fetchAllData() {
    const client = ensureSdk();
    if (!client) return null;

    // Prefer analytics view; fall back to empty arrays on missing objects
    let cargoRaw = [];
    try {
      cargoRaw = await fetchAllRows(client, "v_cargo_analytics");
    } catch (e) {
      console.warn("v_cargo_analytics:", e?.message || e);
    }

    let ports = [], operators = [], vessels = [], notes = [];
    let corCargo = [], corVessels = [], attacks = [];
    try {
      [ports, operators, vessels, notes, corCargo, corVessels, attacks] = await Promise.all([
        fetchAllRows(client, "dim_ports").catch(() => []),
        fetchAllRows(client, "dim_operators").catch(() => []),
        fetchAllRows(client, "fact_port_vessels").catch(() => []),
        fetchAllRows(client, "fact_operator_notes").catch(() => []),
        fetchAllRows(client, "fact_corridors_cargo").catch(() => []),
        fetchAllRows(client, "fact_corridors_vessels").catch(() => []),
        fetchAllRows(client, "fact_corridors_attacks").catch(() => [])
      ]);
    } catch (e) {
      console.warn("dim/fact fetch:", e?.message || e);
    }

    const portById = Object.fromEntries((ports || []).map((p) => [p.port_id, p]));
    const opById = Object.fromEntries((operators || []).map((o) => [o.operator_id, o]));

    const cargo = (cargoRaw || []).map(mapCargoViewRow);

    // attach vessel counts to cargo periods where possible
    const vesselByPortDate = {};
    (vessels || []).forEach((v) => {
      const p = portById[v.port_id];
      const key = `${v.report_date}|${p ? p.port_name : v.port_id}`;
      vesselByPortDate[key] = (vesselByPortDate[key] || 0) + (Number(v.vessels_count) || 0);
    });

    const shipCalls = (vessels || []).map((v) => {
      const p = portById[v.port_id];
      return {
        period: String(v.report_date || "").slice(0, 7),
        port_name: p ? p.port_name : "",
        vessel_name: "",
        cargo_name: "",
        tonnage: 0,
        vessels_count: Number(v.vessels_count) || 0
      };
    });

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

    // Aggregate corridor cargo for UI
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
      shipCalls,
      berths: [],
      corridors: Object.values(corrAgg),
      corridorsRaw: corCargo || [],
      corridorsVessels: corVessels || [],
      attacks: attacksMapped,
      notes: notesMapped,
      operatorsDict
    };
  }

  // ---------- Write helpers ----------
  async function ensurePort(client, cache, portName, cluster) {
    const key = String(portName || "").trim();
    if (!key) throw new Error("Порожня назва порту");
    if (cache.ports[key]) return cache.ports[key];
    const { data: existing, error: selErr } = await client
      .from("dim_ports")
      .select("port_id, port_name, cluster")
      .eq("port_name", key)
      .maybeSingle();
    if (selErr) throw selErr;
    if (existing) {
      cache.ports[key] = existing.port_id;
      return existing.port_id;
    }
    const { data: inserted, error: insErr } = await client
      .from("dim_ports")
      .insert({ port_name: key, cluster: cluster || "Інші" })
      .select("port_id")
      .single();
    if (insErr) throw insErr;
    cache.ports[key] = inserted.port_id;
    return inserted.port_id;
  }

  async function ensureOperator(client, cache, rawName, portId, ownership) {
    const key = String(rawName || "").trim();
    if (!key) throw new Error("Порожня назва оператора");
    if (cache.operators[key]) return cache.operators[key];
    const { data: existing, error: selErr } = await client
      .from("dim_operators")
      .select("operator_id, raw_name")
      .eq("raw_name", key)
      .maybeSingle();
    if (selErr) throw selErr;
    if (existing) {
      cache.operators[key] = existing.operator_id;
      return existing.operator_id;
    }
    const { data: inserted, error: insErr } = await client
      .from("dim_operators")
      .insert({
        raw_name: key,
        canonical_name: key,
        port_id: portId || null,
        ownership_type: ownership || "Не визначено"
      })
      .select("operator_id")
      .single();
    if (insErr) throw insErr;
    cache.operators[key] = inserted.operator_id;
    return inserted.operator_id;
  }

  async function ensureCargo(client, cache, cargoName, group1, group2, unit) {
    const key = String(cargoName || "").trim();
    if (!key) throw new Error("Порожня номенклатура вантажу");
    if (cache.cargo[key]) return cache.cargo[key];
    const { data: existing, error: selErr } = await client
      .from("dim_cargo")
      .select("cargo_id, cargo_name")
      .eq("cargo_name", key)
      .maybeSingle();
    if (selErr) throw selErr;
    if (existing) {
      cache.cargo[key] = existing.cargo_id;
      return existing.cargo_id;
    }
    const { data: inserted, error: insErr } = await client
      .from("dim_cargo")
      .insert({
        cargo_name: key,
        group_level_1: group1 || null,
        group_level_2: group2 || null,
        unit: unit || "тис. тонн"
      })
      .select("cargo_id")
      .single();
    if (insErr) throw insErr;
    cache.cargo[key] = inserted.cargo_id;
    return inserted.cargo_id;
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
    // Group by report_date + direction for replace semantics
    const byKey = {};
    for (const r of records) {
      const d = r.report_date;
      const dir = r.direction;
      const k = d + "||" + dir;
      if (!byKey[k]) byKey[k] = [];
      byKey[k].push(r);
    }
    let inserted = 0;
    for (const [k, group] of Object.entries(byKey)) {
      const [reportDate, direction] = k.split("||");
      // delete existing for this date+direction (full month reload)
      const { error: delErr } = await client
        .from("fact_cargo_turnover")
        .delete()
        .eq("report_date", reportDate)
        .eq("direction", direction);
      if (delErr) throw delErr;

      const rows = [];
      for (const r of group) {
        const portId = await ensurePort(client, cache, r.port_name, r.cluster);
        const opId = await ensureOperator(client, cache, r.operator_name, portId, r.ownership_type);
        const cargoId = await ensureCargo(
          client,
          cache,
          r.cargo_name,
          r.group_level_1,
          r.group_level_2,
          r.unit
        );
        rows.push({
          report_date: reportDate,
          direction,
          port_id: portId,
          operator_id: opId,
          cargo_id: cargoId,
          unit: r.unit || "тис. тонн",
          volume: Number(r.volume) || 0
        });
      }
      await chunkedInsert(client, "fact_cargo_turnover", rows);
      inserted += rows.length;
    }
    return { inserted };
  }

  async function save25Vod(client, cache, vessels, notes) {
    let vIns = 0;
    let nIns = 0;
    if (vessels && vessels.length) {
      for (const v of vessels) {
        const portId = await ensurePort(client, cache, v.port_name);
        const { error } = await client.from("fact_port_vessels").upsert(
          {
            report_date: v.report_date,
            port_id: portId,
            vessels_count: Number(v.vessels_count) || 0
          },
          { onConflict: "report_date,port_id" }
        );
        if (error) throw error;
        vIns += 1;
      }
    }
    if (notes && notes.length) {
      for (const n of notes) {
        const portId = await ensurePort(client, cache, n.port_name);
        const opId = await ensureOperator(client, cache, n.operator_name, portId);
        const { error } = await client.from("fact_operator_notes").upsert(
          {
            report_date: n.report_date,
            port_id: portId,
            operator_id: opId,
            decline_reason: n.decline_reason || null,
            work_done: n.work_done || null
          },
          { onConflict: "report_date,port_id,operator_id" }
        );
        if (error) throw error;
        nIns += 1;
      }
    }
    return { vessels: vIns, notes: nIns };
  }

  async function saveCorridors(client, corridorsObj) {
    const cargo = corridorsObj?.cargo || [];
    const vessels = corridorsObj?.vessels || [];
    const attacks = corridorsObj?.attacks || [];

    // Full replace as documented
    const { error: e1 } = await client.from("fact_corridors_cargo").delete().neq("port_name", "");
    if (e1) {
      // empty table may fail neq; try delete all via gte
      await client.from("fact_corridors_cargo").delete().gte("report_date", "1900-01-01");
    }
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
      // upsert by primary key attack_date
      for (let i = 0; i < rows.length; i += 200) {
        const slice = rows.slice(i, i + 200);
        const { error } = await client
          .from("fact_corridors_attacks")
          .upsert(slice, { onConflict: "attack_date" });
        if (error) throw error;
      }
    }
    return {
      cargo: cargo.length,
      vessels: vessels.length,
      attacks: attacks.length
    };
  }

  /**
   * Save array of { fileName, result } from ExcelParserJS
   */
  async function saveParsedBatch(parsedItems) {
    const client = ensureSdk();
    if (!client) throw new Error("Supabase не налаштовано");

    // Ensure authenticated session for RLS write
    const { data: sess } = await client.auth.getSession();
    if (!sess?.session) {
      throw new Error("Немає активної сесії Supabase. Увійдіть як admin/editor.");
    }

    const cache = { ports: {}, operators: {}, cargo: {} };
    // warm cache
    try {
      const [ports, ops, cargos] = await Promise.all([
        fetchAllRows(client, "dim_ports"),
        fetchAllRows(client, "dim_operators"),
        fetchAllRows(client, "dim_cargo")
      ]);
      ports.forEach((p) => {
        cache.ports[p.port_name] = p.port_id;
      });
      ops.forEach((o) => {
        cache.operators[o.raw_name] = o.operator_id;
      });
      cargos.forEach((c) => {
        cache.cargo[c.cargo_name] = c.cargo_id;
      });
    } catch (_) {}

    const summary = [];
    for (const item of parsedItems || []) {
      if (!item || item.skipped) continue;
      const res = item.result || item;
      const ft = res.fileType || "";
      try {
        if (ft === "23-м" && res.records?.length) {
          const r = await save23M(client, cache, res.records);
          summary.push({ file: item.fileName, type: ft, ...r });
        } else if (ft === "25-вод") {
          const r = await save25Vod(client, cache, res.vessels || [], res.notes || []);
          summary.push({ file: item.fileName, type: ft, ...r });
        } else if (ft === "коридори") {
          const obj = res.corridors || res;
          const r = await saveCorridors(client, obj);
          summary.push({ file: item.fileName, type: ft, ...r });
        } else {
          summary.push({
            file: item.fileName,
            type: ft,
            skipped: true,
            reason: "Тип файлу не має повного запису в БД (форми 12/13 — лише сесія)"
          });
        }
      } catch (err) {
        summary.push({
          file: item.fileName,
          type: ft,
          error: err?.message || String(err)
        });
        throw err;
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
