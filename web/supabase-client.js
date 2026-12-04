/* Compatibility alias for supabase-client.js -> supabase_client.js */
(function () {
  "use strict";
  if (window.supabaseClient && !window.supabase_client) {
    window.supabase_client = window.supabaseClient;
  }
})();
