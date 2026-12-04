
(function ensureDbBridge() {
  const sb = window.supabaseClient || window.sbClient || {};
  const demo = window.DEMO_DATA || window.demoData || {};
  if (!window.DataPortDB) window.DataPortDB = {};
  const d = window.DataPortDB;
  if (typeof d.isSupabaseConfigured !== "function") {
    d.isSupabaseConfigured = () => (typeof sb.hasValidCredentials === "function" ? sb.hasValidCredentials() : false);
  }
  if (typeof d.hasSession !== "function") {
    d.hasSession = () => (typeof sb.hasSession === "function" ? sb.hasSession() : sessionStorage.getItem("dataport_session_active") === "1");
  }
  if (typeof d.getUser !== "function") {
    d.getUser = () => (typeof sb.getUser === "function" ? sb.getUser() : { email: "analyst@miwt.gov.ua" });
  }
  if (typeof d.signIn !== "function") {
    d.signIn = async (email, password) => {
      if (typeof sb.signIn === "function") {
        const res = await sb.signIn(email, password);
        if (res && res.error) throw res.error;
        return res;
      }
      return { user: { email: email || "analyst@miwt.gov.ua" } };
    };
  }
  if (typeof d.signOut !== "function") {
    d.signOut = async () => {
      if (typeof sb.signOut === "function") return await sb.signOut();
      return { error: null };
    };
  }
  if (typeof d.loadAllData !== "function") {
    d.loadAllData = async () => {
      const live = typeof sb.fetchAllData === "function" ? await sb.fetchAllData() : null;
      const hasLive = live && Array.isArray(live.cargo) && live.cargo.length > 0;
      if (hasLive) {
        return {
          source: "supabase",
          cargoView: live.cargo || [],
          vessels: live.shipCalls || [],
          notes: live.notes || [],
          operators: live.operatorsDict || [],
          corridorsCargo: live.corridors || [],
          corridorsVessels: [],
          corridorsAttacks: live.attacks || [],
          shipCalls: live.shipCalls || [],
          cargoByBerth: live.berths || []
        };
      }
      return {
        source: "demo",
        cargoView: demo.cargoView || demo.cargo || [],
        vessels: demo.vessels || [],
        notes: demo.notes || [],
        operators: demo.operators || [],
        corridorsCargo: demo.corridorsCargo || [],
        corridorsVessels: demo.corridorsVessels || [],
        corridorsAttacks: demo.corridorsAttacks || [],
        shipCalls: demo.shipCalls || [],
        cargoByBerth: demo.cargoByBerth || []
      };
    };
  }
})();

