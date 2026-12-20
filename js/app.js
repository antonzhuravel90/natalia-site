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

const configured = !!(C.url && C.key);
const sb = configured && window.supabase ? window.supabase.createClient(C.url, C.key, {auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}}) : null;

const promoOn = p => !!(p.old_price && p.price && (!p.promo_until || Date.parse(p.promo_until) > Date.now()));
const money = n => n == null ? '' : `${n} грн`;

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
      <p>${mode==='in' ? esc(opts.lead || 'Тут живуть ваші книги і журнали: читайте онлайн і завантажуйте PDF.')
        : mode==='up' ? 'Вкажіть ту саму пошту, яку ви назвали Наталі під час покупки. Так ваші книги одразу зʼявляться в кабінеті.'
        : mode==='forgot' ? 'Надішлемо на пошту посилання, щоб задати новий пароль.'
        : 'Придумайте новий пароль, щонайменше 8 символів.'}</p>
      ${mode==='in'||mode==='up' ? `<div class="tabs" role="tablist"><button type="button" data-m="in" class="${mode==='in'?'on':''}">Увійти</button>${opts.noSignup?'':`<button type="button" data-m="up" class="${mode==='up'?'on':''}">Зареєструватися</button>`}</div>`:''}
      <form novalidate>
        ${mode!=='reset' ? `<div class="f"><label for="aEmail">Пошта</label><input id="aEmail" type="email" autocomplete="email" inputmode="email" required></div>`:''}
        ${mode!=='forgot' ? `<div class="f"><label for="aPass">${mode==='reset'?'Новий пароль':'Пароль'}</label><input id="aPass" type="password" minlength="8" autocomplete="${mode==='in'?'current-password':'new-password'}" required></div>`:''}
        <button class="btn" type="submit">${mode==='in'?'Увійти':mode==='up'?'Створити кабінет':mode==='forgot'?'Надіслати посилання':'Зберегти пароль'}</button>
        <div class="err" id="aErr" role="alert"></div>
      </form>
      <div class="alt">${mode==='in' ? '<button class="lnk" type="button" data-m="forgot">Забули пароль?</button>'
        : mode==='forgot' ? '<button class="lnk" type="button" data-m="in">Повернутися до входу</button>' : ''}</div>
    </div>`;
    root.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { mode = b.dataset.m; draw(); });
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

window.APP = { $, esc, toast, errText, sb, configured, authPanel, notConfigured, promoOn, money };
})();
