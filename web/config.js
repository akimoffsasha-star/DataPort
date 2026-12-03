// Конфігурація DataPort. У GitHub Pages цей файл ПЕРЕЗАПИСУЄТЬСЯ під час деплою
// (.github/workflows/deploy-pages.yml) значеннями Actions Variables SUPABASE_URL / SUPABASE_ANON_KEY.
//
// anon-ключ Supabase — публічний за задумом; безпеку даних забезпечують вхід (Supabase Auth) та RLS.
// НІКОЛИ не вставляйте сюди service_role ключ або паролі.
window.APP_CONFIG = {
  SUPABASE_URL: "https://ogopbpmxpxjzvzktxder.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_TW3_RvzDwi2GTaTwFNQz9Q_u3wAwLiw",

  // true — якщо Supabase не налаштовано, показати локальні демо-дані (без входу)
  ENABLE_DEMO_FALLBACK: true
};
