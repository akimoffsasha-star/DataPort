/* DataPort BI — Runtime Configuration & Safe Defaults */
window.APP_CONFIG = Object.assign(
  {
    APP_NAME: "DataPort BI",
    VERSION: "3.0",
    ORG_NAME: "Міністерство з відновлення, інфраструктури та транспорту України",
    DEPT_NAME: "Департамент морського та внутрішнього водного транспорту",
    DEFAULT_LOCATION: "Київ",
    SUPABASE_URL: window.SUPABASE_URL || "",
    SUPABASE_ANON_KEY: window.SUPABASE_ANON_KEY || "",
    ALLOW_DEMO_FALLBACK: true,
    ENABLE_DEMO_FALLBACK: true
  },
  window.APP_CONFIG || {}
);
