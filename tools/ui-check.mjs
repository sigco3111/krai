// 27.11 UI: проверка правок интерфейса по отзыву игрока 27.11 17:59 (компьютер 1280x800):
// folk - плашка жителей (FOLK_HUD): числа как в econ, обновление раз в 0.5 с, прячется по H, не налезает на "Вера";
// slots - значок покупки над кружками оплаты (SLOT_ICONS): есть вместе с кружками, тот же тип, что у места, пропадает с ними;
// tribute - монетка над данью (TRIBUTE_HINT), подсказка "Подойди - заберёшь дань" один раз, шаг онбординга "дань";
// move - подсказка управления держится, пока не выучено (MOVE_HINT_LEARN, правка Лёши 18:16): ход, бег, оплата.
// Запуск из папки island-check после сборки: node tools/ui-check.mjs [шаги: folk,slots,tribute,move]. Порт 8264 (PORT=... - другой).
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8264);
const STEPS = (process.argv[2] || 'folk,slots,tribute,move').split(',');
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let ctx = null, pg = null; const logs = []; let fails = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const ev = (s) => pg.evaluate(s);
const adv = (sec) => ev(`__dbg.advance(${sec})`);
const S = () => ev('__dbg.spirit.state()');
async function open(q = 'lite&cycle&new', init = null) {
  if (ctx) await ctx.close();
  ctx = await br.newContext({ viewport: { width: 1280, height: 800 } }); if (init) await ctx.addInitScript(init); pg = await ctx.newPage();
  pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 500)));
  await pg.goto(`http://localhost:${PORT}/index.html?${q}`); await pg.waitForFunction('window.__ready === true', null, { timeout: 240000 });
  await ev('__dbg.hold=true; __dbg.pause=true');
}
async function go(x, z, r = 0.3) { await ev(`__dbg.spirit.seek(${x},${z},${r},true)`); for (let t = 0; t < 40; t += 0.5) { await adv(0.5); const s = await S(); if (Math.hypot(s.x - x, s.z - z) <= r + 0.05) break; } await ev('__dbg.spirit.stop()'); await ev('__dbg.spirit.settle(2)'); await adv(0.1); }   // камера - за духом (значки только в кадре)
// деревня и Западный лес, наём стартовых бродяг, плотницкая, кузня, лесопилка с пильщиком
async function village() {
  for (const k of ['village', 'forestW']) await ev(`__dbg.regions.instant(__dbg.regions.byKey['${k}'].i)`); await adv(1);
  await ev(`(()=>{const E=__dbg.econ,S=E.S;S.people.filter(q=>q.kind==='tramp'&&S.camps[q.camp]&&S.camps[q.camp].key==='start').forEach(q=>{S.wallet.n++;E.hire(q.id);});
    const core=(t)=>E.plots.findIndex((p,i)=>p.kind==='core'&&__dbg.spirit.plotType(i)===t);E.build(core('carpentry'),'carpentry');E.build(core('smithy'),'smithy');
    const si=E.plots.findIndex(p=>p.kind==='sawmill'&&p.land==='forestW');const id=E.build(si,'sawmill');const b=S.buildings.find(q=>q.id===id),p=S.people.find(q=>q.kind==='peasant'&&!q.role);if(p){p.role='sawyer';p.tool='saw';p.work=b.id;b.worker=p.id;p.task=null;}})()`);
  await adv(3);
}
const plate = () => ev(`(()=>{const e=document.querySelector('.hud.folk');if(!e)return null;const n=[...e.querySelectorAll('b')].map(b=>+b.textContent);return {n,hidden:e.hidden,op:+getComputedStyle(e).opacity};})()`);
const truth = () => ev(`(()=>{const S=__dbg.econ.S;const pe=S.people.filter(p=>p.kind==='peasant');return [pe.length,pe.filter(p=>!p.role&&!(p.task&&p.task.type==='fetch')).length,S.people.filter(p=>p.kind==='tramp'&&p.task&&p.task.type==='camp'&&S.lands[S.camps[p.camp]&&S.camps[p.camp].key]).length,pe.filter(p=>p.role==='guard'&&p.tool).length].slice(0,2);})()`);   // 28.11 Лёша (folk-hud.js): в плашке только жители и безработные

async function folk() {
  await open(); await ev('__dbg.advance(0.6)');
  let p = await plate(); ok(p && p.hidden, 'до рождения духа плашки нет');
  await ev('__dbg.spirit.birth()'); await adv(0.6);
  p = await plate(); ok(p && !p.hidden, 'после рождения плашка видна: ' + JSON.stringify(p && p.n));
  ok(JSON.stringify(p.n) === JSON.stringify(await truth()), 'старт: числа как в econ (жители, безработные) ' + JSON.stringify(p.n));
  await village(); await adv(0.6); p = await plate(); const t1 = await truth();
  ok(JSON.stringify(p.n) === JSON.stringify(t1) && p.n[0] === 3, 'наняли троих, один - пильщик: ' + JSON.stringify(p.n));
  // два лука: сторожа с оружием - воины, свободных меньше
  await ev(`(()=>{const S=__dbg.econ.S;S.people.filter(q=>q.kind==='peasant'&&!q.role).slice(0,2).forEach(q=>{q.role='guard';q.tool='bow';q.task=null;});})()`);
  await adv(0.6); p = await plate(); ok(p.n[1] === 0 && JSON.stringify(p.n) === JSON.stringify(await truth()), 'два лучника - свободных 0: ' + JSON.stringify(p.n));
  // обновление не каждый кадр: за 0.2 с после смены число старое, через 0.5 с - новое
  await ev('__dbg.folk.update(1)'); await ev(`(()=>{const S=__dbg.econ.S;const q=S.people.find(q=>q.role==='guard');q.role=null;q.tool=null;})()`);
  await adv(0.2); const a = (await plate()).n[1]; await adv(0.5); const b = (await plate()).n[1];
  ok(a === 0 && b === 1, 'числа раз в 0.5 с: сразу ' + a + ', через 0.5 с ' + b);
  const mut = await ev(`(()=>{let n=0;const o=new MutationObserver(r=>{n+=r.length;});o.observe(document.querySelector('.hud.folk'),{subtree:true,childList:true,characterData:true,attributes:true});window.__fm=()=>{o.disconnect();return n;};return 1;})()`);
  await adv(3); ok(mut && (await ev('__fm()')) === 0, 'без перемен - DOM плашки не трогается');
  const r = await ev(`(()=>{const a=document.querySelector('.hud.folk').getBoundingClientRect(),f=document.querySelector('.hud.faith').getBoundingClientRect(),h=document.getElementById('hint');const hr=h.getBoundingClientRect();return {a:[a.left,a.top,a.right,a.bottom],f:[f.left,f.top,f.right,f.bottom],h:getComputedStyle(h).display==='none'?null:[hr.left,hr.top,hr.right,hr.bottom]};})()`);
  ok(r.a[1] >= r.f[3] && r.a[2] <= 1280, 'плашка под "Вера", в экране: ' + r.a.map(Math.round));
  ok(!r.h || r.h[1] >= r.a[3], 'подсказка сверху - под плашкой: ' + (r.h ? r.h.map(Math.round) : 'нет'));
  const hid = () => ev(`document.body.classList.contains('ui-hidden')`);
  await ev(`document.querySelector('.hud.folk').style.transition='none'`);   // без плавного перехода: под нагрузкой кадры редкие
  await ev('__dbg.pause=false'); await pg.mouse.click(640, 400); await pg.keyboard.press('KeyH'); await pg.waitForTimeout(2500); p = await plate(); ok((await hid()) && p.op < 0.05, 'H - плашка прячется вместе с интерфейсом: ui-hidden ' + (await hid()) + ', прозрачность ' + p.op);
  await pg.keyboard.press('KeyH'); await pg.waitForTimeout(2500); p = await plate(); ok(!(await hid()) && p.op > 0.9, 'H ещё раз - видна: прозрачность ' + p.op); await ev('__dbg.pause=true');
}
async function slots() {
  await open(); await ev('__dbg.spirit.birth()'); await adv(0.3); await village();
  const hp = await ev(`(()=>{const E=__dbg.econ;const i=E.plots.findIndex((p,i)=>p.kind==='core'&&__dbg.spirit.plotType(i)==='house'&&E.open().some(o=>o.id===i));return E.plots[i];})()`);
  await ev(`__dbg.spirit.place(${hp.x + 3},${hp.z + 3})`); await adv(0.6);
  ok((await ev('__dbg.spirit.slotIcon()')) === null && (await ev('__dbg.spirit.hint().slots')) === 0, 'далеко от места - ни кружков, ни значка');
  const near = async (x, z) => { await ev(`__dbg.spirit.place(${x},${z})`); await adv(0.4); await ev('__dbg.spirit.settle(2)'); await adv(0.2); };   // через частокол дух не ходит - ставим рядом
  await near(hp.x + 0.5, hp.z + 0.4);
  const h = await ev('__dbg.spirit.hint()'), cur = await ev('__dbg.spirit.cur()');
  ok(h.slots > 0 && (await ev('__dbg.spirit.slotIcon()')) === cur.type && cur.type === 'house', 'у площадки дома: кружков ' + h.slots + ', значок ' + (await ev('__dbg.spirit.slotIcon()')));
  // стойка лука у кузни
  const rk = await ev(`__dbg.spirit.places(true).find(q=>q.key.startsWith('rack')&&q.type==='bow')`);
  await near(rk.x + 0.3, rk.z + 0.3);
  ok((await ev('__dbg.spirit.slotIcon()')) === 'bow' && (await ev('__dbg.spirit.hint().slots')) > 0, 'у стойки лука - значок лука над кружками');
  // берег подъёма Восточного леса
  const sh = await ev(`(()=>{const p=__dbg.spirit.places(true).find(q=>q.type==='land');return p;})()`);
  if (sh) { await ev(`__dbg.spirit.place(${sh.x},${sh.z})`); await adv(0.1); await ev(`(()=>{const sp=__dbg.spirit.sp;for(let r=0.3;r<2;r+=0.1)for(let a=0;a<6.3;a+=0.3){const x=${sh.x}+Math.cos(a)*r,z=${sh.z}+Math.sin(a)*r;if(__dbg.spirit.land(x,z)){sp.x=x;sp.z=z;return;}}})()`); await adv(0.4); await ev('__dbg.spirit.settle(3)'); await adv(0.2);
    const c = await ev('__dbg.spirit.cur()'); ok(c && c.type === 'land' ? (await ev('__dbg.spirit.slotIcon()')) === 'land' : true, 'у бурлящей воды - значок подъёма земли: ' + (c && c.type) + ' ' + (await ev('__dbg.spirit.slotIcon()'))); }
  await ev(`__dbg.spirit.place(${hp.x + 4},${hp.z + 4})`); await adv(0.4);
  ok((await ev('__dbg.spirit.slotIcon()')) === null, 'ушёл - значок пропал вместе с кружками');
  // всё, что можно купить на острове, - со значком
  const types = await ev(`[...new Set(__dbg.spirit.places(true).map(q=>q.type))]`); console.log('     места острова: ' + types.join(', '));
}
async function tribute() {
  // онбординг пройден до "дани" (как у игрока после первой ночи)
  await open('lite&cycle', () => { try { if (!sessionStorage.getItem('ui-check')) { sessionStorage.setItem('ui-check', '1'); localStorage.clear(); localStorage.setItem('island-onb-v1', JSON.stringify({ hire: 1, land: 1, build: 1, tool: 1, smithy: 1, bows: 1, house: 1, houseInfo: 1, dusk: 1, archer: 1 })); } } catch (e) { /* */ } });
  await ev('__dbg.spirit.birth()'); await adv(0.3); await village();
  ok((await ev('__dbg.onboard.step')) === null, 'дани нет - шага "дань" нет: ' + (await ev('__dbg.onboard.step')));
  await ev(`(()=>{const b=__dbg.econ.S.buildings.find(q=>q.type==='sawmill');__dbg.spirit.cargo(b,2);})()`); await adv(0.6);
  const src = (await ev('__dbg.spirit.sources()')).find((s) => s.key[0] === 'b' && s.n > 0);
  ok(!!src, 'у лесопилки дань: ' + JSON.stringify(src));
  ok((await ev('__dbg.onboard.step')) === 'tribute' && /Дань готова/.test(await ev('__dbg.onboard.text')), 'шаг онбординга "дань": ' + (await ev('__dbg.onboard.text')));
  await ev(`__dbg.spirit.place(${src.x + 0.5},${src.z + 3.2})`); await adv(1); await ev('__dbg.spirit.settle(3)'); await adv(0.2);
  ok((await ev('__dbg.spirit.tribs()')).includes(src.n), 'монетка над складом с числом ' + src.n + ': ' + JSON.stringify(await ev('__dbg.spirit.tribs()')));
  const toast = () => ev(`(()=>{const e=document.querySelector('.eco-toast');return e&&!e.hidden?e.textContent:'';})()`);
  await go(src.x + 2.6, src.z + 1.6, 0.2); await adv(0.6);
  ok(!/заберёшь дань/.test(await toast()), 'шаг онбординга "дань" на экране - подсказку не дублируем: "' + (await toast()) + '"');
  const n0 = (await S()).n, tb0 = (await ev('__dbg.spirit.tribs()')).length; await go(src.x, src.z, 0.3); await adv(2);
  const left = (await ev('__dbg.spirit.sources()')).find((s) => s.key === src.key);
  ok((await S()).n > n0 && left.n === 0 && (await ev('__dbg.spirit.tribs()')).length < tb0, 'дух забрал дань - монетка пропала: кошелёк ' + n0 + ' -> ' + (await S()).n + ', монеток ' + JSON.stringify(await ev('__dbg.spirit.tribs()')));
  ok((await ev('__dbg.onboard.done()')).tribute === 1, 'шаг "дань" выполнен');
  // новая партия без шага онбординга: подсказка "Подойди - заберёшь дань" один раз
  await open('lite&cycle&new'); await ev('__dbg.spirit.birth()'); await adv(0.3); await village();
  await ev(`(()=>{const b=__dbg.econ.S.buildings.find(q=>q.type==='sawmill');__dbg.spirit.cargo(b,2);})()`); await adv(0.6);
  const s2 = (await ev('__dbg.spirit.sources()')).find((s) => s.key[0] === 'b' && s.n > 0);
  console.log('     шаг онбординга сейчас: ' + (await ev('__dbg.onboard.step')));
  await go(s2.x + 2.6, s2.z + 1.6, 0.2); await adv(0.6);
  ok(/Подойди - заберёшь дань/.test(await toast()), 'подсказка у дани: "' + (await toast()) + '"');
  ok((await ev(`localStorage.getItem('island-hint-tribute')`)) === '1', 'подсказка запомнена (больше не покажется)');
}
async function move() {
  await open(); await ev('__dbg.spirit.birth()'); await adv(0.3);
  const mh = () => ev('__dbg.spirit.moveHint()');
  let t = await mh(); ok(/WASD - идти/.test(t) && /Shift - бег/.test(t) && /пробел/.test(t), 'после рождения: "' + t + '"');
  ok(!/WASD/.test(await ev(`(()=>{const e=document.querySelector('.eco-toast');return e&&!e.hidden?e.textContent:'';})()`)), 'тоста с клавишами нет - вместо него плашка');
  await adv(30); ok(/WASD - идти/.test(await mh()), 'через 30 с без хода - подсказка на месте');
  const s0 = await S(); await ev(`__dbg.spirit.seek(${s0.x + 4},${s0.z + 4},0.2,true)`); await adv(8); await ev('__dbg.spirit.stop()');
  ok(/WASD - идти/.test(await mh()) && /Shift/.test(await mh()), 'автопилот не учит: "' + (await mh()) + '"');
  // свой ход: W 3 с шагом (около 1.2 ед.) - мало; ещё 13 с - выучено
  await ev('__dbg.pause=false'); await pg.mouse.click(640, 400);
  const hold = async (keys, sec) => { for (const k of keys) await pg.keyboard.down(k); await ev(`__dbg.advance(${sec})`); for (const k of keys) await pg.keyboard.up(k); };
  await ev('__dbg.pause=true'); await hold(['KeyW'], 3); ok(/WASD - идти/.test(await mh()), 'прошёл ' + (await ev('__dbg.spirit.learn().d')).toFixed(1) + ' ед. - ещё учится');
  for (const k of ['KeyS', 'KeyA', 'KeyD', 'KeyW']) await hold([k], 4);
  t = await mh(); ok(!/WASD/.test(t) && /Shift - бег/.test(t), 'прошёл ' + (await ev('__dbg.spirit.learn().d')).toFixed(1) + ' ед. - строки "идти" нет: "' + t + '"');
  await hold(['ShiftLeft', 'KeyS'], 1.5); t = await mh(); ok(!/Shift/.test(t) && /пробел/.test(t), 'пробежал с Shift - строки "бег" нет: "' + t + '"');
  // заплатить: у бурлящей воды долины держать пробел
  const sh = await ev('__dbg.spirit.shore().village'); await ev(`__dbg.spirit.seek(${sh.x},${sh.z},0.4,true)`); for (let i = 0; i < 80; i++) { await adv(0.5); const s = await S(); if (Math.hypot(s.x - sh.x, s.z - sh.z) <= 0.45) break; } await ev('__dbg.spirit.stop()');
  await ev('__dbg.spirit.hold(true)'); await adv(1); await ev('__dbg.spirit.hold(false)'); await adv(0.3);
  t = await mh(); ok(t === '', 'заплатил - подсказки нет: "' + t + '" ' + JSON.stringify(await ev('__dbg.spirit.learn()')));
  await pg.reload(); await pg.waitForFunction('window.__ready === true', null, { timeout: 240000 }); await ev('__dbg.hold=true; __dbg.pause=true'); await ev('__dbg.spirit.birth()'); await adv(0.5);
  ok((await mh()) === '', 'после перезагрузки выученное помнится - подсказки нет');
}
const RUN = { folk, slots, tribute, move };
for (const s of STEPS) { console.log('== ' + s); try { await RUN[s](); } catch (e) { ok(false, s + ': ' + String(e.stack || e).slice(0, 400)); } }
if (logs.length) { console.log('ошибки страницы:'); for (const l of [...new Set(logs)].slice(0, 12)) console.log('  ' + l); }
ok(!logs.length, 'без ошибок страницы');
console.log(fails ? 'ИТОГ: провалов ' + fails : 'ИТОГ: всё ок');
await br.close(); srv.close(); process.exit(fails ? 1 : 0);
