// Визуальный проход (проверка 26.11): снимки по шагам игры, которых нет в econ-scenario / night-scenario / playthrough:
// заставка с кнопкой "Играть", старт (палатка, лодка, полуциферблат), меню кузни (лук и копьё), плотники строят кузню,
// кружки мест (тихо / есть вера / под курсором), полдень (одна плашка знаков), колокол (стрелки сторон в подсказке и на плашке
// совпадают и следуют за камерой), дальние земли 3.6, проигрыш и "Начать заново".
// Запуск из папки island-check после сборки: node tools/visual-pass.mjs [шаги через запятую: splash,start,dusk,far,lose]
// Снимки - shots/vp-*.png, в консоль - что проверено. Порт 8211 (PORT=... - другой).
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8211);
const STEPS = (process.argv[2] || 'splash,start,dusk,far,lose').split(',');
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end('no'); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const OUT = root + '/shots/vp-';
let pg = null; const logs = [];
async function open(q, ready = true) {
  if (pg) await pg.close();
  pg = await br.newPage({ viewport: { width: 1280, height: 800 } });
  pg.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) logs.push(m.text().slice(0, 300)); }); pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 600)));
  await pg.goto(`http://localhost:${PORT}/index.html?${q}`);
  if (ready) await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 });
}
const ev = (s) => pg.evaluate(s);
async function shot(name, js) { if (js) await ev(js); await ev('__dbg.pause=false'); await pg.waitForTimeout(700); await pg.screenshot({ path: OUT + name + '.png' }); await ev('__dbg.pause=true'); console.log('shot', name); }
// промотать, пока условие не станет верным (не дольше max секунд игры)
async function until(cond, max = 60, step = 1) { for (let t = 0; t < max; t += step) { if (await ev(cond)) return t; await ev(`__dbg.advance(${step})`); } return -1; }
async function adv(sec) { const step = 5; for (let t = 0; t < sec; t += step) await ev(`__dbg.advance(${Math.min(step, sec - t)})`); }
const cam = (x, z, d = 9, h = 0.75, sx = -0.35, sz = 0.6) => `(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(${x},__dbg.height(${x},${z})+0.3,${z});c.position.set(${x}+${d}*${sx},t.y+${d}*${h},${z}+${d}*${sz});__dbg.controls.update();})()`;
const texts = () => ev(`(()=>{const v=(s)=>[...document.querySelectorAll(s)].filter(e=>!e.hidden&&getComputedStyle(e).display!=='none'&&!document.body.classList.contains('ui-hidden')).map(e=>e.textContent.trim());return {plate:v('.hud.siege'),toast:v('.eco-toast'),menu:v('.eco-menu h4')};})()`);
const raise = (k) => `(()=>{const r=__dbg.regions.byKey['${k}']; __dbg.regions.instant(r.i);})()`;

// ---- заставка: настоящий режим (без ?lite), до кнопки "Играть"
async function splash() {
  await open('new', false);
  await pg.waitForFunction('(() => { const b = document.getElementById("btn-play"); return b && !b.hidden; })()', null, { timeout: 240000 }).catch(() => console.log('кнопка "Играть" не появилась за 240 с'));
  await pg.screenshot({ path: OUT + '01-splash.png' }); console.log('shot 01-splash');
}
// ---- старт, первый день: долина, плотницкая, молот, кузня плотниками, меню кузни, лук и копьё
async function start() {
  await open('lite&cycle&new');
  await ev('__dbg.pause=true; __dbg.hold=true; __dbg.setTime(3,true); __dbg.ui.blur=0.3');
  await adv(3);
  await shot('02-start', ''); console.log('start', JSON.stringify(await texts()));
  await ev(`(()=>{const r=__dbg.regions.byKey.village; __dbg.life.spend(r); __dbg.regions.raise(r.i);})()`); await adv(14); await ev('__dbg.setTime(8,true)');
  await shot('03-valley-rings', cam(0, 0, 16, 0.95)); console.log('rings', JSON.stringify(await ev('__dbg.siege.ringLevels().filter(k=>k>0)')));
  // кружок под курсором - ярче
  const P0 = await ev('__dbg.econ.plots[0]');
  await ev(`__dbg.siege.ringHover(${P0.x},${P0.z})`); await adv(1); await shot('04-ring-hover', cam(P0.x, P0.z, 8, 0.95));
  console.log('rings hover', JSON.stringify(await ev('__dbg.siege.ringLevels().filter(k=>k>0)'))); await ev('__dbg.siege.ringHover()');
  // плотницкая, молот, кузня - строят плотники
  await ev(`__dbg.econ.order(0,'carpentry')`); await until(`__dbg.econ.S.buildings.some(b=>b.type==='carpentry'&&b.state==='done')`, 80);
  const carp = await ev(`__dbg.econ.S.buildings.find(b=>b.type==='carpentry').rackPos`);
  await ev(cam(carp.x, carp.z, 6)); await ev(`__dbg.econ.tapAt(${carp.x},${carp.z})`); console.log('hammer', await ev(`__dbg.econ.menuPick('hammer')`));
  await until(`__dbg.econ.S.people.some(p=>p.role==='carpenter')`, 30);
  await ev('__dbg.econ.S.wallet.n += 6'); await ev(`__dbg.econ.order(5,'smithy')`); await until(`__dbg.econ.S.people.some(p=>p.task&&p.task.type==='build'&&p.arrived)`, 40); await adv(3);
  const P5 = await ev('__dbg.econ.plots[5]');
  await shot('05-carpenters-smithy', cam(P5.x, P5.z, 3.2, 0.6)); console.log('builders', JSON.stringify((await ev('__dbg.econ.people()')).filter(p => p.task === 'build').map(p => [p.role, p.clip])));
  // хват молота вблизи: плотник у стройки
  { const bp = (await ev('__dbg.econ.people()')).find((p) => p.task === 'build' && p.state === 'do'); if (bp) await shot('05b-hammer-grip', cam(bp.x, bp.z, 1.5, 0.45, -0.6, 0.6)); }
  await until(`__dbg.econ.S.buildings.some(b=>b.type==='smithy'&&b.state==='done')`, 80);
  const sm = await ev(`__dbg.econ.S.buildings.find(b=>b.type==='smithy')`); console.log('smithy', sm.state);
  await ev(cam(sm.x, sm.z, 6)); await ev(`__dbg.econ.tapAt(${sm.rackPos.x},${sm.rackPos.z})`);
  await shot('06-smithy-menu', ''); console.log('smithy menu', JSON.stringify(await ev('__dbg.econ.menu()')));
  await ev('__dbg.econ.S.wallet.n += 6'); console.log('buy bow', await ev(`__dbg.econ.menuPick('bow')`), 'spear', await ev(`__dbg.econ.buyAt(${sm.id},'spear')`), JSON.stringify(await ev('__dbg.econ.people()')));
  await adv(12); const g = (await ev('__dbg.econ.people()')).filter(p => p.role === 'guard'); console.log('guards', JSON.stringify(g.map(p => [p.task, p.clip])));
  if (g[0]) await shot('07-guards', cam(g[0].x, g[0].z, 3.0, 0.55));
  // колокол: сторожа с оружием к воротам, плотник к костру; у костра - на брёвнах (не на коленях)
  await ev('__dbg.setTime(149.5,true)'); await adv(12);
  await shot('07b-fire-seats', cam(0, 0, 3.6, 0.7)); console.log('fire', JSON.stringify((await ev('__dbg.econ.people()')).map((p) => [p.role, p.task, p.clip])));

}
// ---- закат: полдень (одна плашка знаков), колокол (стрелки), поворот камеры, ночь, рассвет
async function dusk() {
  await open('lite&cycle&new&all');
  await ev('__dbg.pause=true; __dbg.hold=true; __dbg.setTime(70,true); __dbg.ui.blur=0.3');
  for (let i = 0; i < 4; i++) await ev(`__dbg.siege.build(${i}, true)`);
  await adv(6);
  await shot('08-noon-dial', cam(0, 0, 24, 1.1, 0, 0.45)); const t1 = await texts(); console.log('noon', JSON.stringify(t1));
  if (t1.toast.some((s) => /знаки/i.test(s))) console.log('ОШИБКА: знаки и в плашке, и в подсказке');
  await ev('__dbg.setTime(149.5,true)'); await adv(1.5);
  await shot('09-bell', cam(0, 0, 16, 1.0, -0.35, 0.6)); const t2 = await texts(); console.log('bell', JSON.stringify(t2));
  // поворот камеры на 90 градусов: стрелки в обеих надписях меняются вместе
  await shot('10-bell-turned', cam(0, 0, 16, 1.0, 0.6, 0.35)); const t3 = await texts(); console.log('bell turned', JSON.stringify(t3));
  const arr = (s) => (s || '').match(/[←↑→↓↖↗↘↙] [а-я]+/g) || [];
  for (const t of [t2, t3]) { const a = arr(t.plate[0]).join(','), b = arr(t.toast[0]).join(','); console.log(a === b || !a || !b ? 'стрелки совпадают: ' + a : 'ОШИБКА стрелки: плашка ' + a + ' / подсказка ' + b); }
  await ev('__dbg.setTime(176,true)'); await adv(8); await shot('11-night-emerge', cam(0, 0, 14, 0.9));
}
// ---- дальние земли 3.6 (?all): дол с валунами и мельницей, роща, луг, отмель, Глухой лагерь
async function far() {
  await open('lite&all&new');
  await ev('__dbg.pause=true; __dbg.hold=true; __dbg.setTime(30,true); __dbg.ui.blur=0.3');
  await ev(`(()=>{const r=__dbg.regions;for(const g of r.regs) if(g.state<3) r.instant(g.i);})()`); await adv(2);
  await shot('12-far-dol', cam(-18.6, -2.0, 6.5));
  await ev(`(()=>{const E=__dbg.econ,S=E.S,i=E.farPlot('rye'); S.plots[i].cleared=true; E.build(i,'mill'); __dbg.setTime(70,true); E.buyAt(S.buildings.at(-1).id);})()`); await adv(1);
  await shot('13-far-mill', cam(-18.6, -2.0, 6.5));
  await ev(`(()=>{const E=__dbg.econ; E.build(E.farPlot('oakmill'),'oakmill');})()`); await shot('14-far-grove', cam(14.9, 10.6, 7.5, 0.8, -0.45, 0.55));
  await ev(`(()=>{const E=__dbg.econ; E.build(E.farPlot('stand'),'stand');})()`); await adv(1); await shot('15-far-meadow', cam(17.0, -2.6, 6.5, 0.75, -0.5, 0.55));
  await shot('16-far-shoal', cam(-8.4, -13.6, 5.5, 0.8, 0.1, 0.75));
  await shot('17-far-camp', cam(11.0, -10.6, 5.0, 0.8, -0.3, 0.6));
  console.log('far', JSON.stringify(await ev('__dbg.econ.far()')));
}
// ---- проигрыш и "Начать заново": экран, кнопка, после перезапуска - чистый старт
async function lose() {
  await open('lite&cycle&new');
  await ev('__dbg.pause=true; __dbg.hold=true; __dbg.setTime(3,true)');
  await ev(raise('village')); await adv(3);
  await ev('__dbg.siege.S.night = 2; __dbg.siege.build(0, true); __dbg.ui.blur=0.3; localStorage.setItem("island-siege-v1", JSON.stringify({v:3,night:2,built:[0],broken:[],went:[]}))');
  await ev('__dbg.siege.S.lost = true'); await adv(1.5);
  await shot('18-lost', cam(0, 0, 10, 0.8)); console.log('lose', await ev('[...document.querySelectorAll(".siege-lose")].filter(e=>!e.hidden).map(e=>e.textContent).join(" | ")'));
  await Promise.all([pg.waitForNavigation({ timeout: 60000 }).catch(() => null), ev('document.querySelector(".siege-lose button").click()')]);
  await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 });
  await ev('__dbg.pause=true');
  console.log('after restart', JSON.stringify({ siege: await ev('localStorage.getItem("island-siege-v1")'), save: await ev('localStorage.getItem("island_save_v2")'), night: await ev('__dbg.siege.S.night'), lost: await ev('__dbg.siege.S.lost'), plots: await ev('__dbg.siege.S.plots.map(p=>p.state).join()') }));
  await shot('19-after-restart', '');
}
const ALL = { splash, start, dusk, far, lose };
for (const s of STEPS) { try { await ALL[s](); } catch (e) { console.log('ERR', s, e.message.split('\n')[0]); } }
console.log(logs.length ? logs.slice(0, 15).join('\n') : 'ошибок страницы нет');
await br.close(); srv.close();
