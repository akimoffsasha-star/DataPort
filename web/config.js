/* DataPort BI — Runtime Configuration
 * На GitHub Pages цей файл перезаписується workflow deploy-pages.yml
 * з Variables: SUPABASE_URL, SUPABASE_ANON_KEY.
 */
window.APP_CONFIG = Object.assign(
  {
    APP_NAME: "DataPort BI",
    VERSION: "3.0",
    ORG_NAME: "Міністерство з відновлення, інфраструктури та транспорту України",
    DEPT_NAME: "Департамент морського та внутрішнього водного транспорту",
    DEFAULT_LOCATION: "Київ",
    SUPABASE_URL: "",
    SUPABASE_ANON_KEY: "",
    ALLOW_DEMO_FALLBACK: false,
    ENABLE_DEMO_FALLBACK: false
  },
  window.APP_CONFIG || {}
);
