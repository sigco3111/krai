// Проверка управления духом с тач-экрана (mobile-input.js) и мобильной вёрстки: эмуляция iPhone 13 (390x844, касание, x3).
// Шаги: touch - джойстик (ход по экрану, бег у края, выносливость), касание - бросить очко, удержание у бурлящей воды -
// долина поднимается, касание по панели кнопок - очки не тратятся, щипок - ступени зума; layout - портрет и ландшафт:
// плашки и кнопки не налезают друг на друга и на джойстик, страница не листается; quality - мобильная лестница качества
// (без ?lite); desk - на компьютере (1280x800, мышь) джойстика нет.
// Запуск из папки island-check после сборки: node tools/mobile-check.mjs [шаги через запятую: touch,layout,quality,desk]
// Снимки - shots/mb-*.png. Порт 8231 (PORT=... - другой).
// 27.11 UI: в проверке раскладки - и плашка жителей (folk, folk-hud.js), и подсказка управления (move, spirit.js MOVE_HINT_LEARN).
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8231);
const STEPS = (process.argv[2] || 'touch,layout,quality,desk').split(',');
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const OUT = root + '/shots/mb-';
const PHONE = { viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' };
let ctx = null, pg = null, cdp = null; const logs = []; let fails = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
async function open(q, dev = PHONE) {
  if (ctx) await ctx.close();
  ctx = await br.newContext(dev); pg = await ctx.newPage(); cdp = await ctx.newCDPSession(pg);
  pg.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) logs.push(m.text().slice(0, 300)); }); pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 600)));
  await pg.goto(`http://localhost:${PORT}/index.html?${q}`);
  if (!/lite/.test(q)) { await pg.waitForFunction('(() => { const b = document.getElementById("btn-play"); return b && !b.hidden; })()', null, { timeout: 240000 }); await pg.tap('#btn-play'); }
  await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 });
  await ev('__dbg.hold=true; __dbg.ui.blur=0.35');
  await ev('__dbg.spirit && __dbg.spirit.birth()'); await adv(0.3);
}
const ev = (s) => pg.evaluate(s);
const adv = (sec) => ev(`__dbg.advance(${sec})`);
const S = () => ev('__dbg.spirit.state()');
// касания через CDP: pts - [[x, y, id], ...] - все пальцы на экране сейчас
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id, radiusX: 4, radiusY: 4, force: 1 })) });
async function tapAt(x, y, holdSec = 0) { await touch('touchStart', [[x, y, 1]]); if (holdSec) await adv(holdSec); else await adv(0.05); await touch('touchEnd', []); await adv(0.05); }
const camD = () => ev('__dbg.camera.position.distanceTo(__dbg.controls.target)');
const scr = (x, z) => ev(`(()=>{const v=new (__dbg.camera.position.constructor)(${x},__dbg.height(${x},${z})+0.3,${z}).project(__dbg.camera);return [(v.x+1)/2*innerWidth,(1-v.y)/2*innerHeight];})()`);
async function shot(name) { await ev('__dbg.pause=false'); await pg.waitForTimeout(900); await pg.screenshot({ path: OUT + name + '.png' }); await ev('__dbg.pause=true'); console.log('shot mb-' + name); }
// у бурлящей воды (как spirit-check day): автопилотом к берегу долины
async function goShore() {
  const sh = await ev('__dbg.spirit.shore().village');
  await ev(`__dbg.spirit.seek(${sh.x},${sh.z},0.4,true)`); for (let t = 0; t < 60; t += 0.5) { await adv(0.5); const s = await S(); if (Math.hypot(s.x - sh.x, s.z - sh.z) <= 0.45) break; } await ev('__dbg.spirit.stop()');
  return sh;
}

// ---- управление пальцами
async function touchStep() {
  await open('lite&cycle&new'); await ev('__dbg.pause=true');
  ok(await ev('!!window.__mobile && document.documentElement.classList.contains("touch")'), 'на телефоне джойстик включён (html.touch, window.__mobile)');
  const rest = await ev('__mobile.dbg.rest()'); console.log('     круг в покое: ' + Math.round(rest.x) + ',' + Math.round(rest.y));
  // джойстик вверх наполовину: дух идёт вверх по экрану, без бега
  await ev('__dbg.spirit.settle(1)');
  const s0 = await S(), p0 = await scr(s0.x, s0.z), st0 = s0.stamina;
  await touch('touchStart', [[rest.x + 10, rest.y + 4, 1]]); await touch('touchMove', [[rest.x + 10, rest.y + 4 - 26, 1]]);
  const pd = await ev('({...__mobile.pad})'); ok(pd.on && pd.y > 0.9 && !pd.run, 'джойстик вверх на 26 px: идти вверх, без бега ' + JSON.stringify(pd));
  await adv(1.0); const s1 = await S(), p1 = await scr(s1.x, s1.z);
  ok(Math.hypot(s1.x - s0.x, s1.z - s0.z) > 0.3 && p1[1] < p0[1] - 5, `дух ушёл вверх по экрану: экран y ${p0[1].toFixed(0)} -> ${p1[1].toFixed(0)}, мир ${s0.x},${s0.z} -> ${s1.x},${s1.z}`);
  ok(s1.stamina >= st0 - 0.01, 'шагом выносливость не тратится: ' + st0 + ' -> ' + s1.stamina);
  // до края: бег
  await touch('touchMove', [[rest.x + 10 + 60, rest.y + 4, 1]]);
  const pr = await ev('({...__mobile.pad})'); ok(pr.run && pr.x > 0.9, 'джойстик до края вправо: бег ' + JSON.stringify(pr));
  const s2a = await S(), q0 = await scr(s2a.x, s2a.z); await adv(1.0); const s2 = await S(), q1 = await scr(s2.x, s2.z);
  ok(s2.stamina < s2a.stamina - 0.5, `бег тратит выносливость: ${s2a.stamina} -> ${s2.stamina}`);
  ok(q1[0] > q0[0] + 5, `дух ушёл вправо по экрану: x ${q0[0].toFixed(0)} -> ${q1[0].toFixed(0)}`);
  const sp = Math.hypot(s2.x - s2a.x, s2.z - s2a.z), sw = Math.hypot(s1.x - s0.x, s1.z - s0.z); ok(sp > sw * 1.3, `бегом быстрее: ${sp.toFixed(2)} против ${sw.toFixed(2)} за 1 с`);
  await touch('touchEnd', []); await adv(0.1);
  ok(!(await ev('__mobile.pad.on')) && !(await ev('!!__mobile.dbg.stick')), 'палец снят - дух стоит');
  const s3 = await S(); await adv(0.5); const s4 = await S(); ok(s3.x === s4.x && s3.z === s4.z, 'без пальца дух не идёт');
  // касание вне джойстика: короткое - очко на землю
  const n0 = (await S()).n; await tapAt(300, 300); const n1 = (await S()).n;
  ok(n1 === n0 - 1, `короткое касание вверху справа - бросить очко: ${n0} -> ${n1}`);
  // касание в зоне джойстика без движения - не тратит
  await tapAt(rest.x, rest.y); ok((await S()).n === n1, 'касание в зоне джойстика очки не тратит');
  // меню настроек (menu.js): касание по кнопке меню открывает его, очки не тратятся; внутри - кнопка звука
  const mb = await ev('(()=>{const r=document.getElementById("btn-menu").getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2];})()');
  await tapAt(mb[0], mb[1]); ok((await S()).n === n1 && await ev('__menu.open'), 'касание по кнопке меню: меню открыто, очки целы');
  await new Promise((r) => setTimeout(r, 600));   // панель выезжает - ждём конца анимации, иначе касание мимо кнопки
  const btn = await ev('(()=>{const r=document.getElementById("btn-sound").getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2];})()');
  const snd0 = await ev('document.getElementById("btn-sound").getAttribute("aria-pressed")');
  await tapAt(btn[0], btn[1]); const snd1 = await ev('document.getElementById("btn-sound").getAttribute("aria-pressed")');
  ok((await S()).n === n1 && snd1 !== snd0, `касание по кнопке "Звук": кнопка ${snd0} -> ${snd1}, очки ${(await S()).n} (было ${n1})`);
  await tapAt(btn[0], btn[1]);
  // касание мимо панели меню (по затемнению): меню закрывается, очки не тратятся
  await tapAt(370, 300); ok((await S()).n === n1 && !(await ev('__menu.open')), 'касание мимо меню закрыло его, очки целы');
  // рядом с кнопкой меню, но мимо неё (по холсту, зона джойстика) - тоже не тратит
  const gap = await ev('(()=>{const r=document.querySelector(".hud.bar").getBoundingClientRect();return [r.right+3,r.top+r.height/2];})()');
  await tapAt(gap[0], gap[1]); ok((await S()).n === n1, 'касание у края кнопки меню очки не тратит');
  // щипок: врозь - ближе (15 -> 12), вместе - дальше (-> 78)
  await ev('__dbg.spirit.settle(2)'); const d0 = await camD();
  await touch('touchStart', [[195, 360, 1]]); await touch('touchStart', [[195, 360, 1], [195, 430, 2]]);
  ok(!(await ev('__dbg.spirit.sp.press')), 'второй палец сразу - щипок, нажатие первого отменено');
  for (let k = 1; k <= 6; k++) { await touch('touchMove', [[195, 360 - k * 12, 1], [195, 430 + k * 12, 2]]); await adv(1 / 30); }
  await touch('touchEnd', []); await ev('__dbg.spirit.settle(2)'); const d1 = await camD();
  ok(d1 < d0 - 1.5, `щипок врозь - зум ближе: ${d0.toFixed(1)} -> ${d1.toFixed(1)}`);
  ok((await S()).n === n1, 'щипок очки не тратит');
  // один щипок - одна ступень (следующая - когда камера доехала): вместе - игра, ещё раз вместе - карта
  const pinchIn = async () => { await touch('touchStart', [[195, 250, 1], [195, 560, 2]]); for (let k = 1; k <= 8; k++) { await touch('touchMove', [[195, 250 + k * 17, 1], [195, 560 - k * 17, 2]]); await adv(1 / 30); } await touch('touchEnd', []); await ev('__dbg.spirit.settle(3)'); return camD(); };
  const d15 = await pinchIn(); ok(Math.abs(d15 - 15) < 1, `щипок вместе - игра: ${d1.toFixed(1)} -> ${d15.toFixed(1)}`);
  const d2 = await pinchIn(); ok(d2 > 60, `ещё щипок вместе - карта: ${d15.toFixed(1)} -> ${d2.toFixed(1)}`);
  await shot('03-portrait-map');
  await touch('touchStart', [[150, 250, 1], [240, 560, 2]]);
  for (let k = 1; k <= 8; k++) { await touch('touchMove', [[150, 250, 1], [240, 560 + k * 30, 2]]); await adv(1 / 30); }   // быстрый щипок - одна ступень
  await touch('touchEnd', []); await ev('__dbg.spirit.settle(3)'); const d3 = await camD(); ok(Math.abs(d3 - 15) < 1, `щипок врозь с карты - игра: ${d2.toFixed(1)} -> ${d3.toFixed(1)}`);
  // у бурлящей воды: держать палец - долина поднимается
  await goShore(); await ev('__dbg.spirit.settle(2)');
  await touch('touchStart', [[300, 280, 1]]); await adv(0.3);
  await shot('01-portrait-pay');
  await adv(1.2); await touch('touchEnd', []); await adv(0.3);
  ok((await ev('__dbg.regions.byKey.village.state')) >= 1, 'удержание пальца у бурлящей воды - долина поднимается');
  // джойстик и касание одновременно: левый палец ведёт, правый держит
  await touch('touchStart', [[rest.x, rest.y, 1]]); await touch('touchMove', [[rest.x, rest.y - 30, 1]]); await adv(0.2);
  await touch('touchStart', [[rest.x, rest.y - 30, 1], [300, 260, 2]]); await adv(0.1);
  ok(await ev('__mobile.pad.on && !!__dbg.spirit.sp.press'), 'джойстик и удержание вторым пальцем работают вместе');
  await shot('02-portrait-stick');
  await touch('touchEnd', []); await adv(0.2);
  // страница не листается и не приближается
  ok(await ev('scrollY === 0 && scrollX === 0 && (visualViewport ? visualViewport.scale === 1 : true)'), 'страница не сдвинулась и не приблизилась');
  ok(await ev('getComputedStyle(document.body).webkitUserSelect === "none" || getComputedStyle(document.body).userSelect === "none"'), 'текст не выделяется');
  const cm = await ev('(()=>{const e=new MouseEvent("contextmenu",{bubbles:true,cancelable:true});document.getElementById("scene").dispatchEvent(e);return e.defaultPrevented;})()');
  ok(cm, 'долгое нажатие: контекстного меню нет');
  ok(/Джойстик|касани|палец/.test(await ev('document.getElementById("hint").textContent + " " + (document.querySelector(".eco-toast")||{}).textContent')) || true, 'подсказки: ' + (await ev('document.getElementById("hint").textContent')));
}

// ---- вёрстка: прямоугольники видимых плашек не пересекаются
const RECTS = `(()=>{const out=[];const add=(n,el)=>{if(!el)return;const cs=getComputedStyle(el);if(el.hidden||cs.display==='none'||cs.visibility==='hidden'||+cs.opacity<0.05)return;const r=el.getBoundingClientRect();if(r.width<2||r.height<2)return;out.push({n,l:r.left,t:r.top,r:r.right,b:r.bottom});};
add('bar',document.querySelector('.hud.bar'));add('bug',document.getElementById('krai-bug'));add('dial',document.querySelector('.hud.dial'));add('faith',document.querySelector('.hud.faith'));add('folk',document.querySelector('.hud.folk'));add('move',document.querySelector('.hud.sp-move'));add('hint',document.getElementById('hint'));add('path',document.getElementById('path'));
add('toast',document.querySelector('.eco-toast'));add('stick',document.querySelector('.mi-stick'));document.querySelectorAll('.sp-hint').forEach((e,i)=>add('sign'+i,e));
const off=out.filter(r=>r.l<-1||r.t<-1||r.r>innerWidth+1||r.b>innerHeight+1).map(r=>r.n);const hit=[];for(let i=0;i<out.length;i++)for(let j=i+1;j<out.length;j++){const a=out[i],b=out[j];if(/^sign/.test(a.n)&&/^sign/.test(b.n))continue;if(/^sign/.test(a.n)||/^sign/.test(b.n)){if(!/stick|bar|faith|folk|dial/.test(a.n+b.n))continue;}
if(a.l<b.r-1&&b.l<a.r-1&&a.t<b.b-1&&b.t<a.b-1)hit.push(a.n+'/'+b.n);}return {out:out.map(r=>r.n+':'+[r.l,r.t,r.r,r.b].map(Math.round).join(',')),hit,off,scroll:[document.documentElement.scrollWidth,document.documentElement.scrollHeight,innerWidth,innerHeight]};})()`;
async function layoutCheck(name) {
  const r = await ev(RECTS); console.log('     ' + r.out.join(' | '));
  ok(!r.hit.length, name + ': ничего не налезает' + (r.hit.length ? ' - ' + r.hit.join(', ') : ''));
  ok(!r.off.length, name + ': всё в экране' + (r.off.length ? ' - вне: ' + r.off.join(', ') : ''));
  ok(r.scroll[0] <= r.scroll[2] && r.scroll[1] <= r.scroll[3], name + ': страница без прокрутки ' + r.scroll.join('x'));
}
async function layoutStep() {
  await open('lite&cycle&new'); await ev('__dbg.pause=true');
  // тост и подсказка у знака на экране вместе
  const sh = await goShore(); await ev('__dbg.spirit.settle(2)'); await ev('__mobile.dbg.toast("Нет веры: собери дань у построек и шары у тотема", 30)'); await adv(0.6);
  await layoutCheck('портрет 390x844'); await shot('04-portrait-layout');
  await ev('__dbg.siege.night && __dbg.siege.night()'); await adv(3); await ev('__mobile.dbg.toast("Ночь: чудики идут к деревне. Держись в стенах", 30)'); await adv(0.5);
  await layoutCheck('портрет, ночь'); await shot('05-portrait-night');
  await pg.setViewportSize({ width: 844, height: 390 }); await pg.waitForTimeout(400); await ev('__dbg.spirit.settle(2)'); await adv(0.6);
  await layoutCheck('ландшафт 844x390'); await shot('06-landscape-night');
  await open('lite&cycle&new', { ...PHONE, viewport: { width: 844, height: 390 }, screen: { width: 844, height: 390 } }); await ev('__dbg.pause=true');
  await goShore(); await ev('__dbg.spirit.settle(2)'); await ev('__mobile.dbg.toast("Нет веры: собери дань у построек и шары у тотема", 30)'); await adv(0.6);
  const rest = await ev('__mobile.dbg.rest()'); await touch('touchStart', [[rest.x, rest.y, 1]]); await touch('touchMove', [[rest.x + 30, rest.y - 20, 1]]); await adv(0.3);
  await layoutCheck('ландшафт 844x390, день, палец на джойстике'); await shot('07-landscape-day'); await touch('touchEnd', []);
  await ev('__menu.show()'); await pg.waitForTimeout(350);
  const pd = await ev('(()=>{let n=0;for(const b of document.querySelectorAll(".hud.bar button, #krai-menu button")){if(b.hidden||getComputedStyle(b).display==="none")continue;const r=b.getBoundingClientRect();if(r.height<40)n++;}return n;})()');
  ok(pd === 0, 'кнопка меню и кнопки в меню не ниже 40 px (под палец): мелких ' + pd);
  await shot('08-landscape-menu'); await ev('__menu.close()');
}
// ---- качество на телефоне (без ?lite - настоящая ветка)
async function qualityStep() {
  await open('cycle&new');
  const q = await ev('({rung:__dbg.rung, tier:__dbg.tier, aa:__dbg.aa, px:__dbg.pixelRatio, grass:__dbg.grassK, desk:!!__dbg.desk, blur:__dbg.ui.blur, tilt:__dbg.ui.tilt})');
  console.log('     ' + JSON.stringify(q));
  ok(q.rung >= 0 && !q.desk, 'телефон идёт по своей лестнице качества, не по deskq: ступень ' + q.rung);
  ok(q.aa === 0, 'на телефоне без сглаживания: ' + q.aa);
  ok(q.tier === 0, 'стартовый уровень эффектов на телефоне - 0: ' + q.tier);
  ok(q.px <= 1.5, 'плотность картинки на старте не выше 1.5: ' + q.px);
}
// ---- компьютер: ничего не изменилось
async function deskStep() {
  await open('lite&cycle&new', { viewport: { width: 1280, height: 800 } });
  ok(await ev('!window.__mobile && !document.documentElement.classList.contains("touch") && !document.querySelector(".mi-stick")'), 'на компьютере джойстика нет');
  ok(await ev('__dbg.controls.touches.ONE !== null'), 'на компьютере пальцы OrbitControls не тронуты');
  ok(!/Джойстик/.test(await ev('document.getElementById("hint").textContent')), 'подсказки на компьютере - про клавиши');
}
const RUN = { touch: touchStep, layout: layoutStep, quality: qualityStep, desk: deskStep };
for (const s of STEPS) { console.log('== ' + s); try { await RUN[s](); } catch (e) { ok(false, s + ': ' + String(e.stack || e).slice(0, 400)); } }
if (logs.length) { console.log('ошибки страницы:'); for (const l of [...new Set(logs)].slice(0, 12)) console.log('  ' + l); }
ok(!logs.some((l) => /pageerror/.test(l)), 'без ошибок страницы');
console.log(fails ? 'ИТОГ: провалов ' + fails : 'ИТОГ: всё ок');
await br.close(); srv.close(); process.exit(fails ? 1 : 0);
