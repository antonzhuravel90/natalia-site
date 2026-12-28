#!/usr/bin/env node
// Швидка перевірка статичного сайту в браузері.
// node .claude/scripts/check.cjs [тека сайту] [--shots тека] [--pages index.html,bryf.html]
// Код виходу 1, якщо є помилки. Сайт не змінює; зовнішні адреси не відкриває, тож дані з Supabase тут не завантажуються.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const opt = n => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; };
const shots = opt('--shots'), only = opt('--pages');
const root = path.resolve(args[0] || '.');
const WIDTHS = [[360, 740], [768, 1024], [1280, 800], [1920, 1080]];
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg',
  ico: 'image/x-icon', woff2: 'font/woff2', json: 'application/json', webmanifest: 'application/manifest+json', pdf: 'application/pdf' };

// Як на GitHub Pages: /yol/ -> yol/index.html, /admin -> admin.html
function find(url) {
  const p = path.join(root, decodeURIComponent(url));
  if (p !== root && !p.startsWith(root + path.sep)) return null;
  return [p, path.join(p, 'index.html'), p + '.html'].find(f => fs.existsSync(f) && fs.statSync(f).isFile()) || null;
}
const server = http.createServer((q, r) => {
  let f = null;
  try { f = find(new URL(q.url, 'http://x').pathname); } catch {}
  if (!f) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f).slice(1)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
});

function pages() {
  if (only) return only.split(',');
  const list = [];
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (e.isFile() && /\.html$/.test(e.name) && !/^google[0-9a-f]+\.html$/.test(e.name)) list.push(e.name);
    if (e.isDirectory() && !e.name.startsWith('.') && fs.existsSync(path.join(root, e.name, 'index.html'))) list.push(e.name + '/');
  }
  return list;
}

(async () => {
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const bad = new Set(), notes = new Set();
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const jobs = pages().flatMap(name => WIDTHS.map(size => [name, size]));
  const worker = async () => { for (let job; (job = jobs.shift());) await check(...job); };
  async function check(name, [width, height]) {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: width < 700, hasTouch: width < 1000 });
    await ctx.route(u => !u.href.startsWith(base), r => r.abort());
    const page = await ctx.newPage();
    page.on('pageerror', e => bad.add(`${name}: помилка JS: ${e.message}`));
    page.on('console', m => {
      if (m.type() !== 'error' || /ERR_FAILED|Failed to load resource/.test(m.text())) return;
      bad.add(`${name}: консоль: ${m.text()}`);
    });
    page.on('response', r => { if (r.status() === 404) bad.add(`${name}: немає файлу ${new URL(r.url()).pathname}`); });
    try {
      await page.goto(base + name, { waitUntil: 'load', timeout: 30000 });
      await page.waitForTimeout(600);
      const at = page.url();
      if (!at.startsWith(base + name)) notes.add(`${name}: переадресація на ${at.replace(base, '/')}`);
      const r = await page.evaluate(() => ({
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        h1: document.querySelectorAll('h1').length,
        alt: [...document.images].filter(i => !i.hasAttribute('alt')).map(i => i.getAttribute('src')),
        links: [...document.querySelectorAll('a[href]')].map(a => a.href),
        ids: [...document.querySelectorAll('[id]')].map(e => e.id)
      }));
      if (r.over > 1) bad.add(`${name}: на ${width}px сторінка ширша за екран на ${r.over}px`);
      if (r.h1 !== 1) notes.add(`${name}: заголовків h1: ${r.h1} (без вмісту, який малюють сторонні скрипти)`);
      r.alt.forEach(s => notes.add(`${name}: зображення без alt: ${s}`));
      for (const l of new Set(r.links)) {
        if (!l.startsWith(base)) continue;
        const u = new URL(l);
        if (!find(u.pathname)) bad.add(`${name}: бите посилання ${u.pathname}`);
        else if (u.hash.length > 1 && u.pathname === new URL(at).pathname && !r.ids.includes(decodeURIComponent(u.hash.slice(1))))
          notes.add(`${name}: немає якоря ${u.hash}`);
      }
      if (shots) await page.screenshot({ path: path.join(shots, `${name.replace(/\W+/g, '-').replace(/-$/, '')}-${width}.png`) });
    } catch (e) { bad.add(`${name}: ${width}px: ${e.message.split('\n')[0]}`); }
    await ctx.close();
  }
  await Promise.all([worker(), worker(), worker()]);
  await browser.close(); server.close();
  notes.forEach(n => console.log('увага   ' + n));
  bad.forEach(b => console.log('ПОМИЛКА ' + b));
  console.log(`Сторінок: ${pages().length}, ширин: ${WIDTHS.length}, помилок: ${bad.size}, зауважень: ${notes.size}`);
  process.exitCode = bad.size ? 1 : 0;
})();
