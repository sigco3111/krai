// Какие файлы страница игры запрашивает по сети и сколько ждать кнопку "Играть" (настоящий режим, без ?lite).
// Запуск из папки island-check после сборки: node tools/net-check.mjs [страница=index.html] [прогонов=3]
// Внешние адреса (шрифты Google и т.п.) не пускаем, только записываем: в песочнице их нет, и время от них не зависит.
// Порт 8179. NET=4g|3g - медленная сеть, ROOT=папка - другая копия игры.
import { createRequire } from 'node:module'; import { gzipSync } from 'node:zlib'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = process.env.ROOT || join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = 8179;   // ROOT=папка - раздавать другую копию (сравнить с прежней сборкой)
const page = process.argv[2] || 'index.html', RUNS = +(process.argv[3] || 3);
// html и js отдаём сжатыми gzip (как Vercel), модели и картинки - как есть
const gz = new Map();
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]), ext = extname(p).toLowerCase(); let d = await readFile(join(root, p)); const h = { 'content-type': MIME[ext] || 'application/octet-stream' };
  if ((ext === '.html' || ext === '.js') && /gzip/.test(rq.headers['accept-encoding'] || '')) { const k = p + d.length; if (!gz.has(k)) gz.set(k, gzipSync(d, { level: 9 })); d = gz.get(k); h['content-encoding'] = 'gzip'; }
  rs.writeHead(200, h); rs.end(d); } catch (e) { rs.writeHead(404); rs.end('no'); } }).listen(PORT);
// NET=4g или NET=3g - сеть с задержкой и ограниченной скоростью (как в DevTools); без NET - без ограничений
const NETS = { '4g': { latency: 60, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8 }, '3g': { latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 0.75e6 / 8 } }, NET = NETS[process.env.NET];
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const times = [];
for (let r = 0; r < RUNS; r++) {
  const ctx = await br.newContext({ viewport: { width: 1100, height: 700 } }); const pg = await ctx.newPage();
  const reqs = [], errs = [];
  if (NET) { const cdp = await ctx.newCDPSession(pg); await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, ...NET }); }
  let tSplash = 0; pg.on('domcontentloaded', () => {});
  await pg.route('**/*', (rt) => { const u = rt.request().url(); if (u.startsWith('http://localhost:' + PORT)) return rt.continue(); reqs.push('ВНЕШНИЙ (не пущен) ' + u.slice(0, 110)); return rt.abort(); });
  pg.on('request', (q) => { const u = q.url(); if (u.startsWith('http://localhost:' + PORT)) reqs.push(q.resourceType() + ' ' + u.replace('http://localhost:' + PORT, '')); });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 300)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED|net::/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
  // долгие задачи главного потока (> 50 мс) до кнопки: рывки заставки
  await pg.addInitScript(() => { window.__lt = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch (e) { /* нет longtask */ } });
  const t0 = Date.now();
  const nav = pg.goto('http://localhost:' + PORT + '/' + page + '?new', { waitUntil: 'commit', timeout: 240000 });
  await nav; await pg.waitForSelector('#loading', { state: 'attached', timeout: 240000 }); tSplash = Date.now() - t0;
  await pg.waitForLoadState('domcontentloaded', { timeout: 240000 });
  const tDom = Date.now() - t0;
  await pg.waitForFunction(() => { const b = document.getElementById('btn-play'); return b && !b.hidden; }, null, { timeout: 240000, polling: 50 });
  const tBtn = Date.now() - t0; times.push(tBtn);
  const info = await pg.evaluate(() => ({ loadMs: performance.now() | 0, lt: window.__lt.slice().sort((a, b) => b[1] - a[1]).slice(0, 5) }));
  console.log(`прогон ${r + 1}: заставка в DOM ${tSplash} мс, страница целиком ${tDom} мс, кнопка "Играть" ${tBtn} мс (performance.now ${info.loadMs}); долгие задачи [начало, мс]: ${JSON.stringify(info.lt)}`);
  if (r === 0) { console.log('запросы:'); for (const q of [...new Set(reqs)]) console.log('  ' + q); }
  if (errs.length) console.log(errs.slice(0, 8).join('\n'));
  await ctx.close();
}
times.sort((a, b) => a - b); console.log('кнопка "Играть", мс: ' + times.join(', ') + ' (медиана ' + times[times.length >> 1] + ')');
await br.close(); srv.close();
