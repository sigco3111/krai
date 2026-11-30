// Проверка статистики Krai и кнопки с жуком (stats.js, krai-watch.js, bugreport.js, privacy.js).
// Запуск из папки island-check после сборки: node tools/stats-check.mjs
// Что проверяет: строку о статистике на заставке и окно "Подробнее"; первую строку сессии (режим, ?new, источник);
// что события уходят пачкой на /api/collect своего же домена (сервер проверки отвечает 200 и записывает тело) и что
// при 404 журнал тихо выключается; кнопку "Статистика" в меню настроек; форму баг-репорта: открывается, игра на паузе,
// пробел/WASD/стрелки пишутся в поле и не двигают духа и не тратят очки, отправка доходит (200) или даёт "Скопировать отчёт" (404).
// Снимки - shots/st-*.png (компьютер 1280x800 и телефон 390x844). Порт 8233.
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium, devices } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8233);
let collectOk = true; const got = [];
const srv = http.createServer(async (rq, rs) => {
  const p = decodeURIComponent(rq.url.split('?')[0]);
  if (p === '/api/collect' && rq.method === 'POST') { let b = ''; rq.on('data', (c) => { b += c; }); rq.on('end', () => { if (collectOk) { try { got.push(JSON.parse(b)); } catch (e) { /* мусор */ } rs.writeHead(200, { 'content-type': 'application/json' }); rs.end('{"ok":true}'); } else { rs.writeHead(404); rs.end('no'); } }); return; }
  try { const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end('no'); }
}).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const OUT = root + '/shots/st-';

async function session(name, ctxOpt, { okServer }) {
  collectOk = okServer; got.length = 0;
  const ctx = await br.newContext(ctxOpt), pg = await ctx.newPage(), errs = [], ext = [];
  pg.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
  pg.on('request', (q) => { const u = q.url(); if (/^https?:/.test(u) && !u.startsWith('http://localhost:' + PORT)) ext.push(u.slice(0, 100)); });
  await pg.goto(`http://localhost:${PORT}/index.html?new`);
  await pg.waitForFunction(() => { const b = document.getElementById('btn-play'); return b && !b.hidden; }, null, { timeout: 240000 });
  ok(await pg.isVisible('#krai-pv'), name + ': строка о статистике на заставке');
  await pg.screenshot({ path: OUT + name + '-splash.png' });
  await pg.click('#krai-pv [data-k=more]'); await pg.waitForTimeout(200);
  ok(await pg.isVisible('#krai-pvd'), name + ': окно "Подробнее" открылось');
  await pg.screenshot({ path: OUT + name + '-about.png' });
  await pg.click('#krai-pvd [data-k=ok]');
  await pg.click('#btn-play');
  await pg.waitForFunction('window.__ready === true && document.body.classList.contains("ready")', null, { timeout: 180000 });
  await pg.evaluate('__dbg.hold = true; __dbg.spirit && __dbg.spirit.birth()');
  await pg.waitForTimeout(2500);
  const first = await pg.evaluate('__dbg.stats.peek()[0]');
  ok(first && first.ev === 'session.started' && first.p.mode === 'spirit' && first.p.is_new === true && first.p.src === 'web' && 'wallet' in first.p, name + ': session.started с mode/is_new/src/снимком: ' + JSON.stringify(first && { mode: first.p.mode, is_new: first.p.is_new, src: first.p.src, device: first.p.device, wallet: first.p.wallet, day: first.p.day }));
  await pg.evaluate('__dbg.stats.flush(true)'); await pg.waitForTimeout(1500);
  if (okServer) ok(got.length > 0 && got[0].pid && got[0].v === 'krai-1126' && got.flatMap((b) => b.events.map((e) => e.ev)).includes('session.started'), name + ': пачка дошла на /api/collect: ' + got.length + ' пачек, события ' + [...new Set(got.flatMap((b) => b.events.map((e) => e.ev)))].join(','));
  else ok(!(await pg.evaluate('__dbg.stats.on')), name + ': 404 на /api/collect - журнал тихо выключился');
  await pg.waitForTimeout(1200);
  await pg.screenshot({ path: OUT + name + '-game.png' });
  ok(await pg.isVisible('#krai-bug'), name + ': кнопка с жуком видна');
  // кнопка "Статистика" живёт в меню настроек (menu.js): открыть меню, проверить, закрыть
  await pg.click('#btn-menu'); await pg.waitForTimeout(350);
  ok(await pg.isVisible('#btn-stats'), name + ': кнопка "Статистика" в меню');
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(350);
  // форма: открыть, напечатать с пробелами, WASD и стрелками
  const before = await pg.evaluate('({ s: __dbg.spirit.state(), f: __dbg.frames })');
  await pg.click('#krai-bug'); await pg.waitForTimeout(300);
  ok(await pg.isVisible('#krai-bugf') && await pg.evaluate('__dbg.pause === true'), name + ': форма открыта, игра на паузе');
  const f0 = await pg.evaluate('__dbg.frames');
  await pg.keyboard.type('Дух застрял wasd WASD у ворот');
  for (const k of ['Space', 'ArrowUp', 'ArrowLeft', 'KeyW', 'KeyD', 'Space']) await pg.keyboard.press(k);
  await pg.keyboard.down('KeyW'); await pg.waitForTimeout(400); await pg.keyboard.up('KeyW');
  const typed = await pg.inputValue('#krai-bug-t');
  // клик по фону формы и пробел: фокус остаётся в поле
  await pg.mouse.click(5, 5).catch(() => {}); await pg.waitForTimeout(100);
  const mid = await pg.evaluate('({ s: __dbg.spirit.state(), f: __dbg.frames, held: __dbg.held.size })');
  ok(typed.includes('Дух застрял wasd WASD у ворот'), name + ': текст пишется в поле: "' + typed + '"');
  ok(mid.s.x === before.s.x && mid.s.z === before.s.z && mid.s.n === before.s.n && mid.held === 0, name + ': дух не сдвинулся и очки целы (' + before.s.x + ',' + before.s.z + ' кошелёк ' + before.s.n + ' -> ' + mid.s.x + ',' + mid.s.z + ' кошелёк ' + mid.s.n + ')');
  ok(mid.f - f0 <= 1, name + ': кадры игры стоят (' + f0 + ' -> ' + mid.f + ')');
  if (!(await pg.isVisible('#krai-bugf'))) { await pg.click('#krai-bug'); await pg.fill('#krai-bug-t', typed); }
  await pg.screenshot({ path: OUT + name + '-form.png' });
  got.length = 0;
  await pg.click('#krai-bug-go'); await pg.waitForTimeout(1200);
  const st = await pg.textContent('#krai-bug-s');
  if (okServer) { const fb = got.flatMap((b) => b.events).find((e) => e.ev === 'feedback.sent'); ok(/Спасибо/.test(st) && fb && fb.p.text && fb.p.browser && fb.p.screen && 'wallet' in fb.p, name + ': баг-репорт дошёл: ' + JSON.stringify(fb && fb.p).slice(0, 300)); }
  else { ok(await pg.isVisible('#krai-bug-copy'), name + ': не дошло - есть "Скопировать отчёт" (' + st + ')'); await pg.screenshot({ path: OUT + name + '-form-fail.png' }); }
  await pg.waitForTimeout(1000);
  if (await pg.isVisible('#krai-bugf')) await pg.click('#krai-bug-x');
  ok(await pg.evaluate('__dbg.pause === false'), name + ': после закрытия пауза снята');
  // переключатель статистики
  await pg.click('#btn-menu'); await pg.waitForTimeout(350);
  await pg.click('#btn-stats');
  const offNow = await pg.evaluate('({ off: __dbg.stats.off, ls: localStorage.getItem("krai-stats"), q: __dbg.stats.queue.length })');
  await pg.click('#btn-stats');
  const onNow = await pg.evaluate('({ off: __dbg.stats.off, ls: localStorage.getItem("krai-stats") })');
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(350);
  ok(offNow.off && offNow.ls === 'off' && offNow.q === 0 && !onNow.off && onNow.ls === 'on', name + ': кнопка "Статистика" выключает и включает: ' + JSON.stringify([offNow, onNow]));
  ok(ext.filter((u) => !/fonts\.(googleapis|gstatic)/.test(u)).length === 0 || console.log(ext), name + ': новых внешних запросов нет' + (ext.length ? ' (шрифты Google из index.html, были и раньше: ' + ext.length + ')' : ''));
  ok(errs.length === 0, name + ': ошибок страницы нет ' + errs.join(' | '));
  await ctx.close();
}

await session('desk', { viewport: { width: 1280, height: 800 } }, { okServer: true });
await session('phone', { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }, { okServer: false });
console.log(fails ? 'ПРОВАЛОВ: ' + fails : 'всё ок');
await br.close(); srv.close();
