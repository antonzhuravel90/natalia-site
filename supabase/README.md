# Кабінет клієнта і адмінка: як увімкнути

Сайт лишається статичним (GitHub Pages). Вхід, база і приватні файли живуть у безкоштовному проєкті **Supabase**.

| Сторінка | Для кого | Що там |
|---|---|---|
| `kabinet.html` | клієнти | вхід через Telegram або за поштою та паролем, «Мої книги», читання PDF онлайн (гортання, збільшення, запамʼятовує сторінку), завантаження PDF |
| `admin.html` | Наталі | продукти (назва, опис, ціна, акція, обкладинка, повний PDF, уривок для сайту), доступи клієнтам за @username у Telegram, телефоном або поштою, список клієнтів, тексти сайту (послуги, навчання, «Про мене», контакти) |
| `index.html` | усі | крамниця, послуги, «Про мене» і контакти підтягуються з адмінки; якщо Supabase недоступний, показується вбудований вміст |

## Запуск (≈15 хвилин, один раз)

1. **Проєкт.** supabase.com → New project. Регіон: Central EU (Frankfurt). Пароль бази збережіть.
2. **База.** SQL Editor → New query → вставити весь `schema.sql` → Run. Потім так само `seed.sql` (переносить нинішні 3 продукти, послуги і тексти).
3. **Вхід.** Authentication → Sign In / Providers → Email: увімкнено.
   Authentication → URL Configuration → Site URL: `https://natalia.zhuravel.win`, Redirect URLs: `https://natalia.zhuravel.win/**`.
4. **Пошта для листів (рекомендовано).** Вбудована пошта Supabase надсилає лише кілька листів на годину і тільки учасникам проєкту. Для підтвердження пошти і «Забули пароль?» підключіть SMTP: Authentication → Emails → SMTP Settings (наприклад, Resend, безкоштовно 3000 листів/міс). Після цього залиште «Confirm email» увімкненим.
   Без SMTP: вимкніть «Confirm email», реєстрація працюватиме одразу, але відновлення пароля не надсилатиметься.
5. **Ключі.** Project Settings → API Keys: скопіювати Project URL і publishable key у `js/config.js`. Ці значення публічні, захист даних тримають правила в `schema.sql`.
6. **Адмін.** Наталі реєструється на `/kabinet.html` своєю поштою. Потім у SQL Editor:
   ```sql
   insert into public.admins (user_id) select id from auth.users where email = 'пошта_наталі' on conflict do nothing;
   ```
   Після цього `/admin.html` відкривається для неї.
7. **PDF.** В адмінці → Продукти → відкрити продукт → «Повний PDF» → вибрати файл → Зберегти. Сторінки рахуються самі, уривок для крамниці і обкладинка (якщо немає) робляться з PDF.

## Вхід через Telegram (необовʼязково)

1. **Бот.** У Telegram відкрити @BotFather → `/newbot`, назва «Наталі Журавель», логотип. Потім бот → Bot Settings → **Login Widget**: у Allowed URLs додати `https://natalia.zhuravel.win` і `https://natalia.zhuravel.win/kabinet.html`. Скопіювати **Client ID** і **Client Secret**.
2. **Функція.** Supabase → Edge Functions → Deploy a new function → Via Editor. Назва `telegram-login`, вставити весь `functions/telegram-login/index.ts`, Deploy. У налаштуваннях функції вимкнути **Verify JWT** (функція сама перевіряє вхід).
   Або з компʼютера: `npx supabase functions deploy telegram-login --no-verify-jwt`.
3. **Секрети.** Edge Functions → Secrets: `TG_CLIENT_ID` = Client ID, `TG_CLIENT_SECRET` = Client Secret, `SITE_URL` = `https://natalia.zhuravel.win`.
4. **Сайт.** У `js/config.js` вписати `telegram: "<Client ID>"`. На сторінці кабінету зʼявиться кнопка «Увійти через Telegram».

Як працює: Telegram підтверджує вхід (OpenID Connect), функція перевіряє підпис токена, створює або знаходить акаунт клієнта і відкриває кабінет. Telegram не дає пошту, тому доступи для таких клієнтів видаються за **@username** або **телефоном**. При першому вході доступ привʼязується до id в Telegram, тож пізніша зміна @username його не забирає.

## Міні-додаток у Telegram (бот @natalia_zhuravel_bot)

Міні-додаток це той самий сайт, відкритий усередині Telegram. Окремої копії немає: усе, що змінюється на сайті, одразу є і в боті.

1. Оновити функцію: `supabase functions deploy telegram-login --no-verify-jwt` (або в Dashboard -> Edge Functions -> telegram-login вставити новий `index.ts`). Нових секретів не треба: підпис Telegram перевіряється відкритим ключем, токен бота не потрібен.
2. @BotFather -> /mybots -> бот -> Bot Settings -> Configure Mini App -> Enable Mini App -> адреса `https://natalia.zhuravel.win/`.
3. Там само Bot Settings -> Menu Button -> адреса `https://natalia.zhuravel.win/`, назва кнопки, наприклад «Відкрити сайт».

Що відбувається в Telegram: шапка в кольорах сайту, кнопка «Назад» закриває вікна і читалку, посилання на Telegram відкриваються в самому Telegram, Інстаграм у браузері, PDF завантажується через вікно Telegram. Кабінет входить сам за акаунтом Telegram (той самий акаунт, що й кнопка «Увійти через Telegram» на сайті). Код: `js/tma.js`, `tmaLogin` у `js/app.js`.

## Як це працює для клієнта

1. Клієнт купує (як і зараз, через Телеграм).
2. Наталі в адмінці → «Доступи клієнтам» → @username клієнта (або телефон, або пошта) + продукт → «Відкрити доступ».
3. Клієнт заходить на `/kabinet.html` через Telegram (або реєструється з цією поштою) і бачить книгу.

## Безпека

- Повні PDF лежать у приватному сховищі `products`. Посилання на файл видається на 1 годину і лише власнику доступу або адміну.
- Доступ привʼязаний до **підтвердженої** пошти, тому з увімкненим «Confirm email» ніхто не отримає чужі книги, зареєструвавшись на чужу адресу.
- Адмін визначається за id користувача в таблиці `admins`, а не за поштою.
- Дані Telegram (@username, телефон, id) записує лише серверна функція в `app_metadata`; клієнт не може їх підмінити.
- Обкладинки і сторінки уривків лежать у публічному сховищі `media` (як і зараз на сайті).
