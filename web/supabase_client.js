/* DataPort BI — Supabase Auth & Data Client with Safe Offline/Demo Fallback */
(function () {
  "use strict";

  function getClientConfig() {
    const cfg = window.APP_CONFIG || {};
    return {
      url: String(cfg.SUPABASE_URL || "").trim(),
      anonKey: String(cfg.SUPABASE_ANON_KEY || "").trim()
    };
  }

  function hasValidCredentials() {
    const { url, anonKey } = getClientConfig();
    return Boolean(url && anonKey && /^https?:\/\//i.test(url));
  }

  let sdkInstance = null;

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

  async function signIn(email, password) {
    const client = ensureSdk();
    if (!client) {
      return {
        user: { email: email || "analyst@miwt.gov.ua" },
        error: null
      };
    }
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    return {
      user: data?.user || null,
      error: error || null
    };
  }

  async function signOut() {
    const client = ensureSdk();
    if (!client) return { error: null };
    return await client.auth.signOut();
  }

  async function fetchTableSafe(client, tableName) {
    try {
      const { data, error } = await client.from(tableName).select("*").limit(1000);
      if (error || !Array.isArray(data)) return null;
      return data;
    } catch (_) {
      return null;
    }
  }

  async function fetchAllData() {
    const client = ensureSdk();
    if (!client) {
      return null;
    }

    const [cargo, shipCalls, berths, corridors, attacks, notes, operatorsDict] = await Promise.all([
      fetchTableSafe(client, "cargo_turnover"),
      fetchTableSafe(client, "ship_calls"),
      fetchTableSafe(client, "berths_turnover"),
      fetchTableSafe(client, "corridors_stats"),
      fetchTableSafe(client, "port_attacks"),
      fetchTableSafe(client, "operator_notes"),
      fetchTableSafe(client, "operators_dict")
    ]);

    return {
      cargo,
      shipCalls,
      berths,
      corridors,
      attacks,
      notes,
      operatorsDict
    };
  }

  window.supabaseClient = {
    hasValidCredentials,
    signIn,
    signOut,
    fetchAllData
  };
  window.sbClient = window.supabaseClient;
})();