/* Підключення до Supabase. Усі значення публічні (їх видно в браузері), це нормально:
   доступ до даних і файлів обмежують правила в supabase/schema.sql.
   url, key: Supabase -> Project Settings -> API Keys (Project URL і publishable key).
   telegram: Client ID бота з @BotFather -> бот -> Login Widget (порожньо = без входу через Telegram). */
window.SB_CONFIG = {
  url: "https://zvnxyhblwfysrjhpydvz.supabase.co",
  key: "sb_publishable_OiryVmtSHCpnusUpMEtpEQ_DvhJOeb-",
  telegram: "9076011771"
};
