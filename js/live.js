/* Головна сторінка: підтягує продукти і тексти з адмінки (Supabase).
   Якщо Supabase не налаштований або недоступний, лишається вбудований у сторінку вміст. */
(function(){
const C = window.SB_CONFIG || {};
if (!window.SITE) return;
const {LINKS, BOOKS, cardH, I, RM, pvOpen, pages, booksChanged, openLink} = window.SITE;
if (!C.url || !C.key) return openLink(true);
document.documentElement.classList.add('sb-on'); /* показати «Мій кабінет» */
const H = {apikey: C.key};
const get = path => fetch(C.url.replace(/\/$/, '') + '/rest/v1/' + path, {headers: H}).then(r => r.ok ? r.json() : null).catch(() => null);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const promoOn = p => !!(p.old_price && p.price && (!p.promo_until || Date.parse(p.promo_until) > Date.now()));
/* після кінця акції клієнт платить звичайну (стару) ціну */
const cur = p => (p.old_price && p.promo_until && !promoOn(p)) ? p.old_price : p.price;
const byId = id => document.getElementById(id);

Promise.all([
  get('products?published=eq.true&order=sort.asc,created_at.asc&select=*'),
  get('site_content?select=key,value')
]).then(([products, content]) => {
  try { if (Array.isArray(products) && products.length) applyProducts(products); } catch (e) { console.warn('live products', e); }
  openLink(true); /* пряме посилання на продукт, якого немає у вбудованому вмісті */
  try { if (Array.isArray(content)) applyContent(Object.fromEntries(content.map(r => [r.key, r.value]))); } catch (e) { console.warn('live content', e); }
});

function buyText(p){ return `«${p.title}» (PDF)${cur(p) ? `, ${cur(p)} грн` : ''}`; }
function priceBlock(p){
  if (!p.price) return '<b>за запитом</b>';
  if (promoOn(p)) return `<span class="pv"><s>${p.old_price} грн</s><b>${p.price} грн</b></span>${p.promo_label ? `<small class="pm">${esc(p.promo_label)}</small>` : ''}`;
  return `<b>${cur(p)} грн</b>${p.price_note ? `<small>${esc(p.price_note)}</small>` : ''}`;
}

function applyProducts(list){
  const grid = document.querySelector('#zhurnal .pgrid');
  if (!grid) return;
  list.forEach(p => {
    if (p.preview_pages > 0 && p.preview_base) {
      BOOKS[p.id] = {title: p.title, cover: p.cover_url, now: cur(p), old: promoOn(p) ? p.old_price : 0, note: promoOn(p) ? p.promo_label : '', dir: p.preview_base.replace(/\/$/, ''), n: p.preview_pages, r: +p.page_ratio || .707, pv: 1, nohd: /^https?:/.test(p.preview_base),
        t: 'Уривок: ' + p.title, buy: buyText(p), bt: cur(p) ? `Купити PDF · ${cur(p)} грн` : 'Купити PDF',
        full: `${p.pages_total ? `Повністю: ${pages(p.pages_total)} у PDF` : 'Повна версія у PDF'}.`};
    } else delete BOOKS[p.id];
  });
  grid.innerHTML = list.map(p => {
    const pv = p.preview_pages > 0 && BOOKS[p.id];
    const img = p.cover_url ? `<img src="${esc(p.cover_url)}" alt="Обкладинка «${esc(p.title)}»" loading="lazy">` : '';
    return `<article class="pcard${p.hot ? ' hot' : ''}" id="p-${esc(p.id)}">
      ${pv ? `<div class="cov" data-preview="${esc(p.id)}" role="button" tabindex="0" aria-label="Переглянути уривок: ${pages(p.preview_pages)}"><span class="pvl">Переглянути ${pages(p.preview_pages)}</span>${img}</div>` : `<div class="cov">${img}</div>`}
      ${p.badge ? `<span class="badge">${esc(p.badge)}</span>` : ''}<h3>${esc(p.title)}</h3>
      ${p.subtitle ? `<div class="sub">${esc(p.subtitle)}</div>` : ''}
      ${p.description ? `<p>${esc(p.description)}</p>` : ''}
      ${p.inside && p.inside.length ? `<details class="inside"><summary>Що всередині</summary><ul>${p.inside.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
      <div class="pfoot"><div class="pr">${priceBlock(p)}</div><button class="btn" data-buy="${esc(buyText(p))}">Купити</button></div></article>`;
  }).join('');
  grid.querySelectorAll('.cov[data-preview]').forEach(c => {
    c.addEventListener('click', () => pvOpen(c));
    c.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pvOpen(c); } });
  });
  booksChanged();
  /* журнал «Йоль» на полиці: ціна і кнопка купівлі */
  const y = list.find(p => p.id === 'yol');
  if (y && byId('yPrice')) {
    byId('yPrice').innerHTML = !y.price ? '' : promoOn(y) ? `<span class="pv"><s>${y.old_price} грн</s><b>${y.price} грн</b></span>${y.promo_label ? `<small>${esc(y.promo_label)}</small>` : ''}` : `<span class="pv"><b>${cur(y)} грн</b></span>`;
    document.querySelectorAll('#lBuy [data-buy]').forEach(b => { b.dataset.buy = buyText(y); });
  }
}

function applyContent(c){
  if (c.links) {
    Object.keys(c.links).forEach(k => { if (/^https:\/\//.test(c.links[k] || '')) LINKS[k] = c.links[k]; });
    /* кнопки вже стали посиланнями зі старими адресами: оновлюємо їх і підписи */
    document.querySelectorAll('a[data-link]').forEach(a => { if (LINKS[a.dataset.link]) a.href = LINKS[a.dataset.link]; });
    const nick = u => { const m = /^https:\/\/(?:www\.)?(?:t\.me|instagram\.com)\/([A-Za-z0-9_.]+)\/?(?:\?.*)?$/.exec(u || ''); return m && m[1]; };
    ['telegram', 'instagram'].forEach(k => { const n = nick(LINKS[k]), sp = document.querySelector(`#kontakty [data-link=${k}] span`); if (n && sp) sp.textContent = sp.textContent.replace(/^@\S+/, '@' + n); });
    const ig = nick(LINKS.instagram), gb = byId('giftBtn'); if (ig && gb) gb.href = 'https://ig.me/m/' + ig;
  }
  const cards = (arr, id, learn) => {
    const g = byId(id); if (!g || !Array.isArray(arr) || !arr.length) return;
    g.innerHTML = arr.map((s, i) => cardH({n: esc(s.n), il: I[s.il] ? s.il : 'candle', who: esc(s.who)}, i).replace('class="card rv"', `class="card${learn ? ' learn' : ''} rv in"`)).join('');
    g.querySelectorAll('.card').forEach(el => {
      el.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse' || RM) return; const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        el.style.transform = `rotateX(${(.5 - y) * 8}deg) rotateY(${(x - .5) * 10}deg) translateZ(6px)`; el.style.setProperty('--mx', x * 100 + '%'); el.style.setProperty('--my', y * 100 + '%'); });
      el.addEventListener('pointerleave', () => { el.style.transform = ''; });
    });
  };
  cards(c.services, 'grid'); cards(c.learn, 'grid2', true);
  const l2 = document.querySelector('.learn2'); if (l2 && Array.isArray(c.learn)) l2.style.display = c.learn.length ? '' : 'none';
  const a = c.about, sec = document.querySelector('#pro-mene');
  if (a && sec) {
    const roles = sec.querySelector('.roles'), p = sec.querySelector('.roles + p'), tags = sec.querySelector('.tags'), lt = sec.querySelector('.learn .tags');
    if (a.roles && roles) roles.textContent = a.roles;
    if (a.text && p) p.textContent = a.text;
    if (Array.isArray(a.tags) && a.tags.length && tags) tags.innerHTML = a.tags.map(t => `<span>${esc(t)}</span>`).join('');
    if (Array.isArray(a.learn) && lt) { lt.innerHTML = a.learn.map(t => `<span>${esc(t)}</span>`).join(''); lt.closest('.learn').style.display = a.learn.length ? '' : 'none'; }
  }
}
})();
