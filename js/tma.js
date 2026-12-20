/* Telegram Mini App: той самий сайт, відкритий усередині бота @natalia_zhuravel_bot.
   У звичайному браузері файл нічого не робить і не вантажить SDK Telegram.
   У Telegram: кольори шапки, кнопка «Назад», посилання відкриваються через Telegram,
   PDF завантажується через вікно Telegram, а кабінет входить сам (див. js/app.js -> tmaLogin). */
(function(){
  var KEY = 'nz-tma';
  var fromHash = /[#&]tgWebAppData=/.test(location.hash);
  var on = fromHash || /[?&]tma=1/.test(location.search);
  try { if (on) sessionStorage.setItem(KEY, '1'); else on = sessionStorage.getItem(KEY) === '1'; } catch (e) {}
  window.IN_TMA = on;
  if (!on) { window.tmaReady = Promise.resolve(null); return; }
  document.documentElement.classList.add('tma');

  window.tmaReady = new Promise(function(res){
    var s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-web-app.js';
    s.onload = function(){ res(window.Telegram && window.Telegram.WebApp || null); };
    s.onerror = function(){ res(null); };
    document.head.appendChild(s);
  });

  /* поки SDK вантажиться, а також без нього: відкриття в тому ж вікні замість нових вкладок */
  var origOpen = window.open;
  window.open = function(url, target, feat){
    try {
      var u = new URL(url, location.href);
      if (u.origin === location.origin) { location.href = u.href; return window; }
      var tg = window.Telegram && Telegram.WebApp;
      if (tg && tg.initData) { go(u); return window; }
    } catch (e) {}
    return origOpen.call(window, url, target, feat);
  };
  window.close = function(){}; // інакше закриється весь міні-додаток

  function go(u){
    var tg = Telegram.WebApp;
    if (/^(www\.)?(t\.me|telegram\.me)$/.test(u.hostname)) tg.openTelegramLink(u.href);
    else tg.openLink(u.href);
  }
  function fileName(u){
    var n = u.searchParams.get('download');
    return n && n !== 'true' ? n : decodeURIComponent(u.pathname.split('/').pop() || 'file.pdf');
  }

  window.tmaReady.then(function(tg){
    if (!tg || !tg.initData) return;
    var v = function(x){ return tg.isVersionAtLeast && tg.isVersionAtLeast(x); };
    tg.ready(); tg.expand();
    if (v('7.7') && tg.disableVerticalSwipes) tg.disableVerticalSwipes(); // свайпи гортають книгу, а не закривають додаток
    if (fromHash && history.replaceState) history.replaceState(null, '', location.pathname + location.search); // SDK уже запамʼятав дані

    var color = '';
    function hex(c){ // '#rrggbb' або 'rgb(r,g,b)' -> '#rrggbb'; напівпрозоре -> ''
      c = String(c || '').trim(); if (/^#[0-9a-f]{6}$/i.test(c)) return c.toLowerCase();
      var m = c.match(/^rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,\/]+([\d.]+))?\)$/);
      if (!m || (m[4] != null && +m[4] < 1)) return '';
      return '#' + [m[1], m[2], m[3]].map(function(x){ return ('0' + Math.round(+x).toString(16)).slice(-2); }).join('');
    }
    function paint(){
      var l = document.querySelector('.modal.show'), m = document.querySelector('meta[name=theme-color]');
      var c = (l && hex(getComputedStyle(l).backgroundColor)) || hex(m && m.content) || '#0a1433';
      if (c === color || !v('6.1')) return;
      color = c; try { tg.setHeaderColor(c); tg.setBackgroundColor(c); if (v('7.10') && tg.setBottomBarColor) tg.setBottomBarColor(c); } catch (e) {}
    }

    /* посилання: t.me у Telegram, інші сайти у зовнішньому браузері, PDF через вікно завантаження */
    document.addEventListener('click', function(e){
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a || e.defaultPrevented) return;
      var u; try { u = new URL(a.getAttribute('href'), location.href); } catch (x) { return; }
      if (!/^https?:$/.test(u.protocol)) return;
      if (u.origin === location.origin) { if (a.target === '_blank') { e.preventDefault(); location.href = u.href; } return; }
      e.preventDefault();
      if (/\/storage\/v1\/object\/sign\//.test(u.pathname) && v('8.0') && tg.downloadFile) {
        tg.downloadFile({url: u.href, file_name: fileName(u)}); return;
      }
      go(u);
    }, true);

    /* кнопка «Назад» у шапці Telegram */
    var BB = tg.BackButton, home = /\/(index\.html)?$/.test(location.pathname) && !/[?&]read=1/.test(location.search);
    function layer(){ // відкрита модалка, меню чи читалка, яку закриває Escape
      return document.querySelector('.modal.show, #mnav.show') || (document.getElementById('reader') && !document.getElementById('reader').hidden);
    }
    BB.onClick(function(){
      if (layer()) { document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); return; }
      if (/[?&]read=1/.test(location.search)) { location.replace(location.pathname); return; }
      if (history.length > 1 && document.referrer && new URL(document.referrer).origin === location.origin) history.back();
      else location.href = './';
    });
    function tick(){ paint(); if (v('6.1')) (home && !layer() ? BB.hide() : BB.show()); }
    tick(); setInterval(tick, 400);
  });
})();
