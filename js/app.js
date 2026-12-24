/* Спільне для кабінету і адмінки: підключення до Supabase, вхід, дрібні помічники */
(function(){
const C = window.SB_CONFIG || {};
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let tt;
function toast(m, bad){const t=$('toast');if(!t)return;t.textContent=m;t.classList.toggle('bad',!!bad);t.classList.add('show');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('show'),3600)}

/* зрозумілі українські повідомлення замість англійських помилок Supabase */
function errText(e){
  const m = String(e && (e.message || e.error_description || e) || '');
  if (/Invalid login credentials/i.test(m)) return 'Невірна пошта або пароль';
  if (/Email not confirmed/i.test(m)) return 'Підтвердіть пошту: ми надіслали лист із посиланням';
  if (/already registered|already exists/i.test(m)) return 'Ця пошта вже зареєстрована. Увійдіть або відновіть пароль';
  if (/Password should be at least|weak/i.test(m)) return 'Пароль закороткий: щонайменше 8 символів';
  if (/rate limit|too many/i.test(m)) return 'Забагато спроб. Спробуйте за кілька хвилин';
  if (/valid email|invalid.*email|Unable to validate email/i.test(m)) return 'Перевірте адресу пошти';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Немає зʼєднання. Перевірте інтернет';
  if (/row-level security|not allowed|permission/i.test(m)) return 'Немає прав на цю дію';
  return m || 'Щось пішло не так';
}

/* 1 сторінка, 2 сторінки, 5 сторінок */
const pages = n => `${n} ${n%10===1 && n%100!==11 ? 'сторінка' : n%10>=2 && n%10<=4 && (n%100<12 || n%100>14) ? 'сторінки' : 'сторінок'}`;

const configured = !!(C.url && C.key);
const sb = configured && window.supabase ? window.supabase.createClient(C.url, C.key, {auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:'implicit'}}) : null;

const promoOn = p => !!(p.old_price && p.price && (!p.promo_until || Date.parse(p.promo_until) > Date.now()));
/* ціна, яку платить клієнт зараз: після кінця акції повертається звичайна (стара) ціна */
const curPrice = p => (p.old_price && p.promo_until && !promoOn(p)) ? p.old_price : p.price;
/* листи з Supabase (підтвердження, відновлення пароля) працюють лише з власною поштою SMTP.
   mail: false = без самостійної реєстрації і відновлення пароля: кабінети створює Наталі в адмінці. */
const mailOn = C.mail !== false;
const money = n => n == null ? '' : `${n} грн`;

/* ---------- вхід через Telegram (OpenID Connect + серверна функція telegram-login) ---------- */
const tgOn = !!(sb && C.telegram);
const b64url = a => btoa(String.fromCharCode(...a)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const tgBack = () => location.origin + location.pathname;
/* tgMode 'widget' (типово): класичне вікно входу Telegram, повертає дані з підписом бота.
   tgMode 'oidc': OpenID Connect з поверненням на сторінку (потрібна зареєстрована адреса повернення в BotFather). */
const tgWidget = (C.tgMode || 'widget') !== 'oidc';
async function tgSession(body){
  const r = await fetch(C.url.replace(/\/$/,'') + '/functions/v1/telegram-login', {method:'POST',
    headers:{'Content-Type':'application/json', apikey:C.key}, body:JSON.stringify(body)});
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.token_hash) throw new Error(d.error || 'tg');
  const {error} = await sb.auth.verifyOtp({token_hash:d.token_hash, type:'magiclink'}); if (error) throw error;
}
let tgLib = null;
const tgLoad = () => tgLib || (tgLib = new Promise((ok, bad) => {
  const s = document.createElement('script'); s.src = C.tgWidgetJs || 'https://telegram.org/js/telegram-widget.js?22'; s.async = true;
  s.onload = () => ok(); s.onerror = () => { tgLib = null; bad(new Error('tg script')); }; document.head.appendChild(s);
}));
if (tgOn && tgWidget) tgLoad().catch(() => {});
async function tgStart(){
  if (tgWidget) {
    try { await tgLoad(); } catch { toast('Не вдалося відкрити Telegram. Перевірте інтернет і спробуйте ще раз', true); return; }
    window.Telegram.Login.auth({bot_id: String(C.telegram), request_access: 'write', lang: 'uk'}, async user => {
      if (!user) { toast('Вхід через Telegram скасовано', true); return; }
      try { await tgSession({widget: user}); toast('Ви увійшли через Telegram'); }
      catch (e) { console.warn(e); toast('Не вдалося увійти через Telegram. Спробуйте ще раз або увійдіть поштою', true); }
    });
    return;
  }
  const v = b64url(crypto.getRandomValues(new Uint8Array(48))), st = b64url(crypto.getRandomValues(new Uint8Array(16)));
  sessionStorage.setItem('nz-tg', JSON.stringify({v, st}));
  const ch = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))));
  location.href = (C.tgAuthUrl || 'https://oauth.telegram.org/auth') + '?' + new URLSearchParams({response_type:'code', client_id:String(C.telegram),
    redirect_uri:tgBack(), scope:'openid profile phone', state:st, code_challenge:ch, code_challenge_method:'S256'});
}
/* повертає true, якщо сторінка відкрилась після Telegram (вхід виконано або показано помилку) */
async function tgFinish(){
  const q = new URLSearchParams(location.search), code = q.get('code'), state = q.get('state');
  if (!tgOn || (!code && !q.get('error')) || !state) return false;
  history.replaceState(null, '', location.pathname + location.hash);
  const saved = JSON.parse(sessionStorage.getItem('nz-tg') || 'null'); sessionStorage.removeItem('nz-tg');
  if (q.get('error') || !code) { toast('Вхід через Telegram скасовано', true); return true; }
  if (!saved || saved.st !== state) { toast('Не вдалося увійти через Telegram. Спробуйте ще раз', true); return true; }
  try {
    await tgSession({code, verifier:saved.v, redirect_uri:tgBack()});
    toast('Ви увійшли через Telegram');
  } catch (e) { console.warn(e); toast('Не вдалося увійти через Telegram. Спробуйте ще раз або увійдіть поштою', true); }
  return true;
}
/* як показати користувача: @username для Telegram, інакше пошта */
function whoText(u){ if (!u) return ''; const m = u.app_metadata || {}; if (m.tg_id) return m.tg_username ? '@' + m.tg_username : (m.tg_name || 'Telegram'); return u.email || ''; }
const gOn = !!(sb && C.google);
const tgBtnOnly = () => tgOn ? `<button class="btn tg" type="button" id="tgBtn"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M21.9 4.3 18.7 19.4c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.3-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13 1.4 11.5c-1-.3-1-1 .2-1.5L20.5 2.8c.9-.3 1.6.2 1.4 1.5z"/></svg>Увійти через Telegram</button>` : '';
const gBtn = () => gOn ? `<button class="btn gg" type="button" id="gBtn"><svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>Увійти через Google</button>` : '';
const tgBtn = (noTg) => { const b = (noTg ? '' : tgBtnOnly()) + gBtn(); return b ? b + '<div class="or"><span>або поштою</span></div>' : ''; };
async function gStart(){
  const {error} = await sb.auth.signInWithOAuth({provider:'google', options:{redirectTo: location.origin + location.pathname}});
  if (error) throw error;
}

/* ---------- форма входу / реєстрації / відновлення ---------- */
function authPanel(root, opts){
  opts = opts || {};
  let mode = 'in';
  const back = location.origin + location.pathname;
  function draw(){
    const titles = {in:'Вхід', up:'Реєстрація', forgot:'Відновити пароль', reset:'Новий пароль'};
    root.innerHTML = `<div class="panel">
      <div class="k">${esc(opts.kicker || 'Особистий кабінет')}</div>
      <h1>${titles[mode]}</h1>
      <p>${mode==='in' ? esc(opts.lead || (mailOn ? 'Тут живуть ваші книги і журнали: читайте онлайн і завантажуйте PDF.' : 'Тут живуть ваші книги: читайте онлайн і завантажуйте PDF. Після покупки Наталі надішле вам пошту і пароль для входу.'))
        : mode==='up' ? (tgOn ? 'Купували через Telegram? Просто увійдіть через Telegram. Або вкажіть пошту, яку ви назвали Наталі під час покупки.' : gOn ? 'Увійдіть через Google або вкажіть пошту. Беріть ту саму пошту, яку ви назвали Наталі під час покупки, тоді книги одразу зʼявляться в кабінеті.' : 'Вкажіть ту саму пошту, яку ви назвали Наталі під час покупки. Так ваші книги одразу зʼявляться в кабінеті.')
        : mode==='forgot' ? 'Надішлемо на пошту посилання, щоб задати новий пароль.'
        : 'Придумайте новий пароль, щонайменше 8 символів.'}</p>
      ${(mode==='in'||mode==='up') && !(opts.noSignup||!mailOn) ? `<div class="tabs" role="tablist"><button type="button" data-m="in" class="${mode==='in'?'on':''}">Увійти</button>${(opts.noSignup||!mailOn)?'':`<button type="button" data-m="up" class="${mode==='up'?'on':''}">Зареєструватися</button>`}</div>`:''}
      ${(mode==='in'||mode==='up') ? tgBtn(opts.noTelegram) : ''}
      <form novalidate>
        ${mode!=='reset' ? `<div class="f"><label for="aEmail">Пошта</label><input id="aEmail" type="email" autocomplete="email" inputmode="email" required></div>`:''}
        ${mode!=='forgot' ? `<div class="f"><label for="aPass">${mode==='reset'?'Новий пароль':'Пароль'}</label><input id="aPass" type="password" minlength="8" autocomplete="${mode==='in'?'current-password':'new-password'}" required></div>`:''}
        <button class="btn" type="submit">${mode==='in'?'Увійти':mode==='up'?'Створити кабінет':mode==='forgot'?'Надіслати посилання':'Зберегти пароль'}</button>
        <div class="err" id="aErr" role="alert"></div>
      </form>
      <div class="alt">${mode==='in' ? (mailOn ? '<button class="lnk" type="button" data-m="forgot">Забули пароль?</button>' : `<span class="muted">Забули пароль? ${opts.forgotHint || 'Напишіть Наталі в <a href="https://t.me/NataliaZhyravel" target="_blank" rel="noopener">Telegram</a>, вона задасть новий.'}</span>`)
        : mode==='forgot' ? '<button class="lnk" type="button" data-m="in">Повернутися до входу</button>' : ''}</div>
    </div>`;
    root.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { mode = b.dataset.m; draw(); });
    const tb = root.querySelector('#tgBtn'); if (tb) tb.onclick = () => { tb.disabled = true; tgStart().then(() => { if (tgWidget) tb.disabled = false; }).catch(() => { tb.disabled = false; toast('Не вдалося відкрити Telegram', true); }); };
    const gb = root.querySelector('#gBtn'); if (gb) gb.onclick = () => { gb.disabled = true; gStart().catch(e => { console.warn(e); gb.disabled = false; toast('Не вдалося відкрити вхід через Google', true); }); };
    const f = root.querySelector('form');
    f.onsubmit = async ev => {
      ev.preventDefault();
      const em = $('aEmail') ? $('aEmail').value.trim().toLowerCase() : '';
      const pw = $('aPass') ? $('aPass').value : '';
      const er = $('aErr'); er.textContent = '';
      if (mode!=='reset' && !/^\S+@\S+\.\S+$/.test(em)) { er.textContent = 'Перевірте адресу пошти'; return; }
      if (mode!=='forgot' && pw.length < 8) { er.textContent = 'Пароль закороткий: щонайменше 8 символів'; return; }
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        if (mode==='in') {
          const {error} = await sb.auth.signInWithPassword({email:em, password:pw}); if (error) throw error;
        } else if (mode==='up') {
          const {data, error} = await sb.auth.signUp({email:em, password:pw, options:{emailRedirectTo:back}}); if (error) throw error;
          if (data && data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) throw new Error('already registered');
          if (!data.session) { root.querySelector('.panel').innerHTML = `<div class="k">Майже готово</div><h1>Перевірте пошту</h1><p>Ми надіслали лист на <b>${esc(em)}</b>. Натисніть посилання в ньому, і кабінет відкриється.</p><p class="muted">Немає листа? Загляньте в «Спам» або «Промоакції».</p>`; return; }
        } else if (mode==='forgot') {
          const {error} = await sb.auth.resetPasswordForEmail(em, {redirectTo:back}); if (error) throw error;
          root.querySelector('.panel').innerHTML = `<div class="k">Відновлення</div><h1>Лист надіслано</h1><p>Якщо <b>${esc(em)}</b> зареєстрована, у листі буде посилання для нового пароля.</p><button class="btn line" type="button" id="aBack">До входу</button>`;
          $('aBack').onclick = () => { mode='in'; draw(); };
          return;
        } else if (mode==='reset') {
          const {error} = await sb.auth.updateUser({password:pw}); if (error) throw error;
          toast('Пароль змінено'); history.replaceState(null,'',location.pathname); opts.onReset && opts.onReset();
          return;
        }
      } catch (e) { er.textContent = errText(e); }
      finally { btn.disabled = false; }
    };
  }
  draw();
  return { setMode(m){ mode = m; draw(); } };
}

function notConfigured(root){
  root.innerHTML = `<div class="setup card"><div class="k">Налаштування</div><h2>Кабінет ще не підключено</h2>
    <p class="muted">Щоб кабінет запрацював, потрібен безкоштовний проєкт Supabase:</p>
    <ol><li>Створити проєкт на supabase.com</li><li>SQL Editor: виконати <code>supabase/schema.sql</code>, потім <code>supabase/seed.sql</code></li>
    <li>Вписати Project URL і publishable key у <code>js/config.js</code></li></ol></div>`;
}

window.APP = { pages, $, esc, toast, errText, sb, configured, authPanel, notConfigured, promoOn, curPrice, mailOn, money, tgOn, gOn, tgFinish, whoText };
})();
