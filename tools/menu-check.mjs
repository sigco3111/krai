// Проверка меню настроек (menu.js, задача Лёши 26.11 14:27): нижняя панель кнопок спрятана в одну кнопку,
// по ней выезжает боковая панель со всеми настройками.
// Что проверяет: кнопка меню видна и не налезает на полуциферблат, веру, жука, джойстик и плашку "Витрина";
// меню открывается и закрывается (кнопка, Esc, клик мимо); пока открыто - игра на паузе, пробел/WASD/стрелки не двигают
// духа и не тратят очки; T, M, H работают; кнопки Размытие, Звук, Статистика, Подробнее, Начать заново (с подтверждением)
// внутри меню; в ?showcase нет "Начать заново", в ?dev есть "Вечер".
// Запуск из папки island-check после сборки: node tools/menu-check.mjs [шаги: desk,phone,showcase,dev] [префикс снимков]
// Снимки - shots/menu/<префикс>-*.png (по умолчанию after). Порт 8241 (PORT=... - другой).
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8241);
const STEPS = (process.argv[2] || 'desk,phone,showcase,dev').split(','), PRE = process.argv[3] || 'after';
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const OUT = root + '/shots/menu/' + PRE + '-';
const DESK = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' };
let ctx = null, pg = null; const logs = []; let fails = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const ev = (s) => pg.evaluate(s);
const adv = (sec) => ev(`__dbg.advance(${sec})`);
const S = () => ev('__dbg.spirit.state()');
async function open(q, dev) {
  if (ctx) await ctx.close();
  ctx = await br.newContext(dev); pg = await ctx.newPage();
  pg.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) logs.push(m.text().slice(0, 300)); }); pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 600)));
  await pg.goto(`http://localhost:${PORT}/index.html?${q}`);
  await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 });
  await ev('__dbg.hold=true');
  await ev('__dbg.spirit && __dbg.spirit.birth()'); await adv(0.4);
}
async function shot(name) { await pg.waitForTimeout(600); await pg.screenshot({ path: OUT + name + '.png' }); console.log('shot menu/' + PRE + '-' + name); }
const has = () => ev('!!window.__menu');
const vis = (sel) => pg.isVisible(sel);
// прямоугольники видимых плашек: кнопка меню ни на что не налезает
const RECTS = `(()=>{const out=[];const add=(n,el)=>{if(!el)return;const cs=getComputedStyle(el);if(el.hidden||cs.display==='none'||cs.visibility==='hidden'||+cs.opacity<0.05)return;const r=el.getBoundingClientRect();if(r.width<2||r.height<2)return;out.push({n,l:r.left,t:r.top,r:r.right,b:r.bottom});};
add('menu',document.getElementById('btn-menu'));add('dial',document.querySelector('.hud.dial'));add('faith',document.querySelector('.hud.faith'));add('bug',document.getElementById('krai-bug'));
add('stick',document.querySelector('.mi-stick'));add('tag',document.querySelector('.showcase-tag'));add('hint',document.getElementById('hint'));
const hit=[];for(const b of out){if(b.n==='menu')continue;const a=out.find(r=>r.n==='menu');if(a&&a.l<b.r-1&&b.l<a.r-1&&a.t<b.b-1&&b.t<a.b-1)hit.push(b.n);}
const m=out.find(r=>r.n==='menu');return {out:out.map(r=>r.n+':'+[r.l,r.t,r.r,r.b].map(Math.round).join(',')),hit,inScreen:!!m&&m.l>=0&&m.t>=0&&m.r<=innerWidth&&m.b<=innerHeight};})()`;
async function layout(name) {
  const r = await ev(RECTS); console.log('     ' + r.out.join(' | '));
  ok(r.inScreen && !r.hit.length, name + ': кнопка меню в экране и ни на что не налезает' + (r.hit.length ? ' - ' + r.hit.join(', ') : ''));
  ok(await ev('(()=>{const b=document.querySelector(".hud.bar").getBoundingClientRect();return b.width<70&&b.height<70;})()'), name + ': нижней панели нет, на её месте одна кнопка');
}
// общая часть: открыть, ввод игры не проходит, пауза, закрыть
async function common(name, tap) {
  const click = (sel) => (tap ? pg.tap(sel) : pg.click(sel));
  await layout(name + ', меню закрыто'); await shot(name + '-closed');
  await click('#btn-menu'); await pg.waitForTimeout(350);
  ok(await ev('__menu.open') && await vis('#krai-menu'), name + ': меню открылось');
  ok(await ev('__dbg.pause === true'), name + ': игра на паузе');
  for (const id of ['btn-tilt', 'blur', 'btn-sound', 'btn-stats', 'menu-about', 'btn-again']) ok(await vis('#' + id), name + ': в меню есть #' + id);
  ok(!(await vis('#btn-evening')), name + ': "Вечер" без ?dev не видна');
  ok(await vis('#btn-hide'), name + ': в меню есть "Скрыть интерфейс" (#btn-hide)');
  await shot(name + '-open');
  // ввод игры: пробел, WASD, стрелки, +/-
  const s0 = await S(), f0 = await ev('__dbg.frames');
  for (const k of ['Space', 'KeyW', 'ArrowLeft', 'KeyD', 'Equal', 'Space']) await pg.keyboard.press(k);
  await pg.keyboard.down('KeyW'); await pg.keyboard.down('ShiftLeft'); await pg.waitForTimeout(400); await pg.keyboard.up('ShiftLeft'); await pg.keyboard.up('KeyW');
  const s1 = await S(), f1 = await ev('__dbg.frames'), held = await ev('__dbg.held.size');
  ok(s1.x === s0.x && s1.z === s0.z && s1.n === s0.n && held === 0, name + ': пробел и WASD в меню не двигают духа и не тратят очки (' + [s0.x, s0.z, s0.n] + ' -> ' + [s1.x, s1.z, s1.n] + ')');
  ok(f1 - f0 <= 1, name + ': кадры игры стоят (' + f0 + ' -> ' + f1 + ')');
  ok(await ev('__menu.open'), name + ': пробел по кнопке меню не закрыл');
  // T и M работают в меню
  const b0 = await ev('__dbg.ui.blur'); await pg.keyboard.press('KeyT'); const b1 = await ev('__dbg.ui.blur'); await pg.keyboard.press('KeyT'); const b2 = await ev('__dbg.ui.blur');
  ok(b0 > 0.02 && b1 === 0 && Math.abs(b2 - b0) < 1e-6, name + ': T выключает и возвращает размытие (' + b0 + ' -> ' + b1 + ' -> ' + b2 + ')');
  const m0 = await ev('__dbg.ui.sound'); await pg.keyboard.press('KeyM'); const m1 = await ev('__dbg.ui.sound'); await pg.keyboard.press('KeyM');
  ok(m0 !== m1 && await ev('__dbg.ui.sound') === m0, name + ': M переключает звук');
  // кнопка "Размытие": выкл / вкл, ползунок
  await click('#btn-tilt'); const t1 = await ev('[__dbg.ui.tilt, document.getElementById("btn-tilt").getAttribute("aria-pressed")]');
  await click('#btn-tilt'); const t2 = await ev('[__dbg.ui.tilt, document.getElementById("btn-tilt").getAttribute("aria-pressed"), __dbg.ui.blur]');
  ok(!t1[0] && t1[1] === 'false' && t2[0] && t2[1] === 'true' && Math.abs(t2[2] - b0) < 1e-6, name + ': кнопка "Размытие" выключает и включает: ' + JSON.stringify([t1, t2]));
  ok(await vis('#blur'), name + ': ползунок силы размытия на месте после переключений');
  await ev('(()=>{const i=document.getElementById("blur");i.value="40";i.dispatchEvent(new Event("input"));i.dispatchEvent(new Event("change"));})()');
  ok(Math.abs(await ev('__dbg.ui.blur') - 0.4) < 1e-6, name + ': ползунок меняет силу (0.4)');
  await ev(`(()=>{const i=document.getElementById("blur");i.value="${Math.round(b0 * 100)}";i.dispatchEvent(new Event("input"));})()`);
  // звук кнопкой
  const sn0 = await ev('__dbg.ui.sound'); await click('#btn-sound'); const sn1 = await ev('__dbg.ui.sound'); await click('#btn-sound');
  ok(sn0 !== sn1 && await ev('__dbg.ui.sound') === sn0, name + ': кнопка "Звук" переключает');
  // статистика: выкл / вкл, подробнее
  await click('#btn-stats'); const st1 = await ev('__dbg.stats.off'); await click('#btn-stats'); const st2 = await ev('__dbg.stats.off');
  ok(st1 && !st2, name + ': "Статистика" выключает и включает');
  await click('#menu-about'); await pg.waitForTimeout(200);
  ok(await vis('#krai-pvd'), name + ': "Подробнее" открыло окно о статистике');
  await shot(name + '-about');
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(150);
  ok(!(await vis('#krai-pvd')) && await ev('__menu.open'), name + ': Esc закрыл окно о статистике, меню осталось');
  // начать заново: первый клик спрашивает
  await click('#btn-again'); const ag = await ev('document.getElementById("btn-again").textContent');
  ok(/Точно/.test(ag), name + ': "Начать заново" спрашивает подтверждение: ' + ag);
  await shot(name + '-again');
  // Esc закрывает, пауза снимается
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(350);
  ok(!(await ev('__menu.open')) && await ev('__dbg.pause === false'), name + ': Esc закрыл меню, пауза снята');
  // клик мимо закрывает и не тратит очки
  await click('#btn-menu'); await pg.waitForTimeout(300); const n0 = (await S()).n;
  const vw = await ev('innerWidth'), side = await ev('(()=>{const r=document.querySelector("#krai-menu .km-panel").getBoundingClientRect();return [r.left,r.right];})()');
  const x = side[0] > vw / 2 ? 20 : vw - 20;
  if (tap) await pg.touchscreen.tap(x, 300); else await pg.mouse.click(x, 300);
  await pg.waitForTimeout(350);
  ok(!(await ev('__menu.open')) && (await S()).n === n0, name + ': клик мимо панели закрыл меню, очки целы');
  // H: прячет весь интерфейс вместе с кнопкой меню и возвращает
  if (!tap) {
    await pg.keyboard.press('KeyH'); await pg.waitForTimeout(400); const h1 = await ev('document.body.classList.contains("ui-hidden")'), mv = await ev('+getComputedStyle(document.querySelector(".hud.bar")).opacity > 0.05');
    await pg.keyboard.press('KeyH'); const h2 = await ev('document.body.classList.contains("ui-hidden")');
    ok(h1 && !mv && !h2, name + ': H прячет интерфейс (и кнопку меню) и возвращает');
  }
  // кнопка "Скрыть интерфейс" в меню
  await click('#btn-menu'); await pg.waitForTimeout(300); await click('#btn-hide'); await pg.waitForTimeout(300);
  ok(await ev('document.body.classList.contains("ui-hidden")') && !(await ev('__menu.open')), name + ': кнопка "Скрыть интерфейс" прячет всё и закрывает меню');
  await ev('document.body.classList.remove("ui-hidden")');
}
async function deskStep() {
  await open('lite&new', DESK); ok(await has(), 'меню создано');
  await common('desk', false);
  // пробел в закрытом меню снова бросает очко: ввод вернулся
  await ev('__dbg.pause=true'); const n0 = (await S()).n; await pg.keyboard.down('Space'); await adv(0.05); await pg.keyboard.up('Space'); await adv(0.1);
  ok((await S()).n === n0 - 1, 'desk: после закрытия пробел снова бросает очко (' + n0 + ' -> ' + (await S()).n + ')');
  await ev('__dbg.pause=false');
}
async function phoneStep() {
  await open('lite&new', PHONE); ok(await has() && await ev('document.documentElement.classList.contains("touch")'), 'телефон: меню создано, html.touch');
  await common('phone', true);
  await pg.tap('#btn-menu'); await pg.waitForTimeout(350);
  const p = await ev('(()=>{const r=document.querySelector("#krai-menu .km-panel").getBoundingClientRect();let small=0;for(const b of document.querySelectorAll("#krai-menu .km-panel button")){const q=b.getBoundingClientRect();if(q.width&&q.height<44)small++;}return {h:r.height,H:innerHeight,small};})()');
  ok(p.h >= p.H - 1 && p.small === 0, 'телефон: панель на всю высоту, кнопки не ниже 44 px: ' + JSON.stringify(p));
  await pg.tap('#btn-menu-x'); await pg.waitForTimeout(300);
  ok(!(await ev('__menu.open')), 'телефон: кнопка "Закрыть" закрыла меню');
  // ландшафт
  await pg.setViewportSize({ width: 844, height: 390 }); await pg.waitForTimeout(500);
  await layout('телефон, ландшафт 844x390'); await shot('phone-landscape-closed');
  await pg.tap('#btn-menu'); await pg.waitForTimeout(350); await shot('phone-landscape-open');
  ok(await ev('(()=>{const r=document.querySelector("#krai-menu .km-body").getBoundingClientRect();return r.height<=innerHeight+1;})()'), 'ландшафт: меню в экране (листается внутри)');
}
async function showcaseStep() {
  await open('showcase&lite', DESK);
  await layout('витрина'); await shot('showcase-closed');
  await pg.click('#btn-menu'); await pg.waitForTimeout(300);
  ok(!(await vis('#btn-again')), 'витрина: "Начать заново" в меню нет');
  await shot('showcase-open');
}
async function devStep() {
  await open('lite&new&dev', DESK); await pg.click('#btn-menu'); await pg.waitForTimeout(300);
  ok(await vis('#btn-evening'), '?dev: "Вечер" в меню есть');
  const ph0 = await ev('__dbg.ui.phase'); await pg.click('#btn-evening'); const ph1 = await ev('__dbg.ui.phase');
  ok(ph0 !== ph1, '?dev: "Вечер" переключает ' + ph0 + ' -> ' + ph1);
}
const RUN = { desk: deskStep, phone: phoneStep, showcase: showcaseStep, dev: devStep };
// снимки "до": только картинки, без проверок
if (PRE === 'before') {
  for (const [n, q, d] of [['desk', 'lite&new', DESK], ['phone', 'lite&new', PHONE]]) { await open(q, d); await shot(n); }
} else for (const s of STEPS) { console.log('== ' + s); try { await RUN[s](); } catch (e) { ok(false, s + ': ' + String(e.stack || e).slice(0, 500)); } }
if (logs.length) { console.log('ошибки страницы:'); for (const l of [...new Set(logs)].slice(0, 12)) console.log('  ' + l); }
ok(!logs.some((l) => /pageerror/.test(l)), 'без ошибок страницы');
console.log(fails ? 'ИТОГ: провалов ' + fails : 'ИТОГ: всё ок');
await br.close(); srv.close(); process.exit(fails ? 1 : 0);
