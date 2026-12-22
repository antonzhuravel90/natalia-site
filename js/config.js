/* Підключення до Supabase. Усі значення публічні (їх видно в браузері), це нормально:
   доступ до даних і файлів обмежують правила в supabase/schema.sql.
   url, key: Supabase -> Project Settings -> API Keys (Project URL і publishable key).
   telegram: Client ID бота з @BotFather -> бот -> Login Widget (порожньо = без входу через Telegram).
   google: true = кнопка «Увійти через Google» (спершу увімкніть Google у Supabase -> Authentication -> Sign In / Providers). */
window.SB_CONFIG = {
  url: "https://zvnxyhblwfysrjhpydvz.supabase.co",
  key: "sb_publishable_OiryVmtSHCpnusUpMEtpEQ_DvhJOeb-",
  telegram: "",          // бот 9076011771; вимкнено, доки BotFather не збереже адресу повернення
  google: false,
  mail: false            // true, коли в Supabase налаштовано власну пошту (SMTP): тоді клієнти можуть самі реєструватися і відновлювати пароль
};
