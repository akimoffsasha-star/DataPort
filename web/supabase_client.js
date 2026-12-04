/* DataPort BI — Supabase Auth & Data Client with Safe Offline/Demo Fallback */
(function () {
  "use strict";

  const LOCAL_SESSION_KEY = "dataport_local_user";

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
      !/YOUR_PROJECT|your-project|placeholder/i.test(url)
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
    const cleanEmail = String(email || "").trim() || "analyst@miwt.gov.ua";
    const client = ensureSdk();
    if (!client) {
      localUser = { email: cleanEmail, mode: "local" };
      try {
        sessionStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(localUser));
      } catch (_) {}
      return {
        user: localUser,
        error: null
      };
    }

    if (!cleanEmail || !password) {
      return {
        user: null,
        error: new Error("Введіть електронну пошту та пароль доступу.")
      };
    }

    const { data, error } = await client.auth.signInWithPassword({ email: cleanEmail, password });
    if (error) {
      return { user: null, error };
    }
    localUser = data?.user || { email: cleanEmail };
    return {
      user: localUser,
      error: null
    };
  }

  async function signOut() {
    localUser = null;
    try {
      sessionStorage.removeItem(LOCAL_SESSION_KEY);
      sessionStorage.removeItem("dataport_session_active");
    } catch (_) {}
    const client = ensureSdk();
    if (!client) return { error: null };
    try {
      return await client.auth.signOut();
    } catch (_) {
      return { error: null };
    }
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
    isSupabaseConfigured: hasValidCredentials,
    hasValidCredentials,
    hasSession,
    getUser,
    signIn,
    signOut,
    fetchAllData
  };
  window.sbClient = window.supabaseClient;
})();
