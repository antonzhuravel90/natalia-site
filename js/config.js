/* Підключення до Supabase. Обидва значення публічні (їх видно в браузері), це нормально:
   доступ до даних і файлів обмежують правила в supabase/schema.sql.
   Supabase -> Project Settings -> API: Project URL і publishable (або anon) key. */
window.SB_CONFIG = {
  url: "",
  key: ""
};
