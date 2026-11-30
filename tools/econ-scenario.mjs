// Проверка этапа "люди и груз" в браузере без экрана: правила экономики (econ-rules.js) в настоящей игре через window.__dbg.
// Запуск из папки island-check после сборки (cd game && node build.mjs):
//   node tools/econ-scenario.mjs start  - старт без ?all: палатка, лодка, 2 жителя -> плотницкая (строят жители) -> молот
//                                         (житель становится плотником) -> дом (строит плотник) -> лес -> найм бродяги ->
//                                         лесопилка -> пила -> тачка у костра и прирост веры -> палатка -> колокол -> ночь
//   node tools/econ-scenario.mjs all    - ?all: цвета ролей рядом, развитая деревня (и замер вызовов отрисовки), охота,
//                                         поле, рыбаки, кузня, урожай, колокол, ночь, рассвет
// Снимки - shots/pc-*.png и shots/pc-all-*.png, в консоль - состояние правил на каждом шаге. Порт 8202 (PORT=... - другой).
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8202), MODE = process.argv[2] || 'start';
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end('no'); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await br.newPage({ viewport: { width: 1280, height: 800 } });
const logs = []; pg.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 300)); }); pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 600)));
await pg.goto(`http://localhost:${PORT}/index.html?${MODE === 'all' ? 'all&' : ''}lite&cycle`); await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 });
const ev = (s) => pg.evaluate(s);
const OUT = root + '/shots/' + (MODE === 'all' ? 'pc-all-' : 'pc-');
let n = 0;
// снимок: время игры стоит (__dbg.pause), на снимок отпускаем его на 0.7 с, чтобы кадр нарисовался
async function shot(name, js) { if (js) await ev(js); await ev('__dbg.pause=false'); await pg.waitForTimeout(700); await pg.screenshot({ path: OUT + String(++n).padStart(2, '0') + '-' + name + '.png' }); await ev('__dbg.pause=true'); console.log('shot', name); }
// промотать игру на sec секунд шагами 1/30 (main.js __dbg.advance)
async function adv(sec) { const step = 5; for (let t = 0; t < sec; t += step) await ev(`__dbg.advance(${Math.min(step, sec - t)})`); }
const cam = (x, z, d = 9, h = 0.75) => `(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(${x},__dbg.height(${x},${z})+0.3,${z});c.position.set(${x}-${d}*0.35,t.y+${d}*${h},${z}+${d}*0.6);__dbg.controls.update();})()`;
const st = () => ev('__dbg.econ.state()'), ppl = () => ev('__dbg.econ.people()');
async function start() {
  await ev('__dbg.pause=true; __dbg.hold=true; __dbg.setTime(3,true); __dbg.ui.blur=0.3');
  console.log(JSON.stringify(await st()));
  await adv(4); await shot('start', `(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(0.3,__dbg.height(0.3,-9.2)+0.3,-9.2);c.position.set(-2.2,t.y+10.5,-1.0);__dbg.controls.update();})()`);
  // поднять долину: как нажатие на бурлящую воду (1 вера)
  await ev(`(()=>{const r=__dbg.regions.byKey.village; __dbg.life.spend(r); __dbg.regions.raise(r.i);})()`);
  await adv(14); await ev('__dbg.setTime(8,true)');
  console.log('valley', JSON.stringify((await st()).faith), JSON.stringify(await ev('__dbg.econ.open().slice(0,8)')));
  // плотницкая на площадке 0 через меню
  const P0 = await ev('__dbg.econ.plots[0]');
  console.log('tap', await ev(`__dbg.econ.tapAt(${P0.x},${P0.z})`), JSON.stringify(await ev('__dbg.econ.menu()')));
  await shot('menu', cam(P0.x * 0.5, P0.z * 0.5 - 1, 11));
  console.log('pick', await ev(`__dbg.econ.menuPick('carpentry')`));
  await adv(14); console.log(JSON.stringify((await st()).queue), JSON.stringify(await ppl()));
  await shot('carpentry-build', cam(P0.x - 1, P0.z + 1, 7));
  await adv(30); console.log(JSON.stringify((await st()).buildings));
  // молот: нажатие на стойку
  const carp = await ev(`__dbg.econ.S.buildings.find(b=>b.type==='carpentry').rackPos`);
  // нажатие на стойку открывает меню "Купить: молот" (пункт 3 теста руками) - выбрать в нём
  console.log('buy', await ev(`__dbg.econ.tapAt(${carp.x},${carp.z})`), await ev(`__dbg.econ.menuPick('hammer')`), JSON.stringify((await st()).buildings.find(b => b.type === 'carpentry')));
  await adv(20); console.log(JSON.stringify(await ppl()));
  await shot('carpenter', cam(carp.x, carp.z, 5));
  // дом на площадке 1
  const P1 = await ev('__dbg.econ.plots[1]');
  await ev(`__dbg.econ.tapAt(${P1.x},${P1.z})`); console.log('house', await ev(`__dbg.econ.menuPick('house')`));
  await adv(12); await shot('house-build', cam(P1.x, P1.z, 6));
  await adv(30); console.log(JSON.stringify(await st()));
  await ev('__dbg.setTime(5,true)');
  // поднять Восточный лес: лагерь бродяг
  await ev(`(()=>{const r=__dbg.regions.byKey.forestE; __dbg.life.spend(r); __dbg.regions.raise(r.i);})()`);
  await adv(14); const cp = await ev('__dbg.econ.S.camps[0]'); console.log('camp', JSON.stringify(cp));
  await shot('camp', cam(cp.x, cp.z, 5));
  const tr = (await ppl()).find((p) => p.kind === 'tramp');
  console.log('hire', await ev(`__dbg.econ.tapAt(${tr.x},${tr.z})`), await ev(`__dbg.econ.menuPick('hire')`)); await adv(1.2);
  await shot('hire', cam(tr.x, tr.z, 4));
  // лесопилка на опушке Западного леса (поправка 3.6: в Восточном лесу лесопилки нет - там Глухой лагерь)
  await ev(`(()=>{const r=__dbg.regions.byKey.forestW; __dbg.life.spend(r); __dbg.regions.raise(r.i);})()`); await adv(14);
  const sw = await ev(`__dbg.econ.plots.findIndex(p=>p.kind==='sawmill'&&p.land==='forestW')`), SP = await ev(`__dbg.econ.plots[${sw}]`);
  // нажатие считается с экрана: камеру сначала к площадке (от лагеря бродяг она за краем кадра и луч уходит мимо)
  await ev(cam(SP.x, SP.z, 9)); await ev(`__dbg.econ.tapAt(${SP.x},${SP.z})`); console.log('menu saw', JSON.stringify(await ev('__dbg.econ.menu()')), await ev(`__dbg.econ.menuPick('sawmill')`));
  await adv(25); await shot('sawmill-build', cam(SP.x, SP.z, 6));
  await adv(25); console.log(JSON.stringify(await st()));
  const sr = await ev(`__dbg.econ.S.buildings.find(b=>b.type==='sawmill').rackPos`);
  await ev(cam(sr.x, sr.z, 6)); console.log('buy saw', await ev(`__dbg.econ.tapAt(${sr.x},${sr.z})`), await ev(`__dbg.econ.menuPick('saw')`));
  await ev('__dbg.setTime(5,true)');
  await adv(30); await shot('sawyer', cam(SP.x, SP.z, 5));
  const f0 = (await st()).faith; let waited = 0;
  while (waited < 200) { await adv(10); waited += 10; const s = await st(); const sb = s.buildings.find((b) => b.type === 'sawmill'); if (sb.cart && sb.cart.state === 'moving' && sb.cart.n > 0) break; }
  console.log('cart out after', waited, JSON.stringify((await st()).buildings.find((b) => b.type === 'sawmill')));
  const wk = (await ppl()).find((p) => p.role === 'sawyer'); await shot('cart-road', cam(wk.x, wk.z, 5));
  waited = 0; while (waited < 80 && (await st()).faith <= f0) { await adv(1); waited += 1; }
  console.log('faith', f0, '->', (await st()).faith, 'after', waited);
  await adv(0.4); await shot('cart-fire', cam(0, 0, 6));
  // палатка: меню улучшения
  const T = await ev('__dbg.econ.S.buildings.find(b=>b.type===\'tent\')'); await ev(cam(T.x, T.z, 6)); console.log('tent tap', await ev(`__dbg.econ.tapAt(${T.x},${T.z})`), JSON.stringify(await ev('__dbg.econ.menu()')));
  await shot('tent-menu', cam(T.x, T.z, 6)); console.log('upgrade', await ev(`__dbg.econ.menuPick('upgrade')`));
  // колокол
  await ev('__dbg.setTime(148,true)'); await adv(3.5); await shot('bell', cam(0, -1, 13));
  console.log(JSON.stringify(await ppl()));
  await adv(20); await shot('night', cam(0, 0, 8));
  console.log(JSON.stringify(await st()));
}
async function all() {
  await ev('__dbg.pause=true; __dbg.hold=true; __dbg.setTime(3,true); __dbg.ui.blur=0.3');
  await adv(3);
  {
    // ряд: бродяга, безработный, работник, кузнец (декор), женщина, ребёнок
    await ev(`(()=>{const L=__dbg.life, xs=[-1.2,-0.7,-0.2,0.3,0.8,1.25]; const o=[{look:'tramp'},{look:'idle'},{look:'worker'},{look:'decor'},{look:'decor',woman:true},{look:'decor',kid:true}];
      window.__line=o.map((op,i)=>{const v=L.ecoAdd(op, xs[i]*1.0, -3.0); v.face=0; v.ry=0; v.ecoClip='idle'; return v;});})()`);
    await adv(1.5);
    await shot('looks', `(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(0,__dbg.height(0,-3)+0.25,-3);c.position.set(0,t.y+1.0,-3+2.9);__dbg.controls.update();})()`);
    await ev('window.__line.forEach(v=>__dbg.life.ecoHide(v))');
  }
  {
    const E = '__dbg.econ';
    // площадки у стен снаружи (поле) открываются, когда стоят все 4 участка частокола (решение 21:17); в Восточном лесу
    // лесопилки нет - там Глухой лагерь (поправка 3.6). Проверка 26.11: без этого сценарий падал на снимке поля
    await ev('for (let i = 0; i < 4; i++) __dbg.siege.build(i, true)'); await adv(1.5);
    const ids = await ev(`(()=>{const e=${E}, P=e.plots, f=(k,l)=>P.findIndex(p=>p.kind===k&&(!l||p.land===l));
      const out={carp:e.build(0,'carpentry'), smithy:e.build(5,'smithy'), h1:e.build(1,'house'), h2:e.build(2,'house'), h3:e.build(3,'house'),
        sawW:e.build(f('sawmill','forestW'),'sawmill'), fish:e.build(f('fishery'),'fishery'), field:e.build(f('field'),'field')};
      e.S.wallet.n += 30; return out;})()`);
    console.log('built', JSON.stringify(ids));
    await adv(2);
    // нанять всех бродяг (мест: палатка 2 + 3 дома по 4 = 14)
    for (let i = 0; i < 7; i++) console.log('hire', await ev(`${E}.hire()`));
    for (const t of ['carpentry', 'smithy', 'smithy', 'sawmill', 'fishery', 'field']) console.log('buy', t, await ev(`${E}.buy('${t}')`));
    await adv(40);
    console.log(JSON.stringify(await st()));
    await shot('village', `(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(0,0.7,-0.6);c.position.set(-10,33,39);__dbg.controls.update();})()`);
    const m = await ev(`(()=>{__dbg.pause=false;return new Promise(r=>setTimeout(()=>{const R=__dbg.renderer.info.render;__dbg.pause=true;r({calls:R.calls,tris:R.triangles,folk:__dbg.life.folk.filter(v=>v.alive).length})},1500))})()`);
    console.log('perf village', JSON.stringify(m));
    await shot('core', cam(0, 0, 10));
    const ppl0 = await ppl(); console.log(JSON.stringify(ppl0.map(p => [p.kind, p.decor || p.role || '', p.task, p.clip, p.look])));
    // охота
    const g = ppl0.find((p) => p.role === 'guard'); if (g) await shot('guard', cam(g.x, g.z, 6));
    await adv(20); const g2 = (await ppl()).find((p) => p.role === 'guard'); if (g2) await shot('hunt', cam(g2.x, g2.z, 5));
    const fieldB = await ev(`${E}.S.buildings.find(b=>b.type==='field')`); await shot('field', cam(fieldB.x, fieldB.z, 6));
    const fishB = await ev(`${E}.S.buildings.find(b=>b.type==='fishery')`); await shot('fishery', cam(fishB.x, fishB.z, 7));
    const smB = await ev(`${E}.S.buildings.find(b=>b.type==='smithy')`); await shot('smithy', cam(smB.x, smB.z, 5));
    await ev('__dbg.setTime(149,true)'); await adv(4); await shot('bell', cam(0, 0, 16));
    console.log(JSON.stringify((await ppl()).map(p => [p.kind, p.role || p.decor || '', p.task, p.state])));
    await adv(25); await shot('night', cam(0, 0, 9));
    await ev('__dbg.setTime(0.5,true)'); await adv(15); await shot('dawn', cam(0, 0, 14));
    // второй день: жнец пришёл на поле с утра - на 95-й секунде 6 мешков, тачка к костру
    await adv(83); const fl = await ev(`__dbg.econ.S.buildings.find(b=>b.type==='field')`); console.log('field day 2', JSON.stringify({ store: fl.store, cart: fl.cart, harvested: fl.harvested, dawnOk: fl.dawnOk }));
    await shot('harvest', cam(fieldB.x, fieldB.z, 6));
    console.log(JSON.stringify(await st()));
  }
}
try { if (MODE === 'all') await all(); else await start(); } catch (e) { console.log('ERR', e.message); }
console.log(logs.length ? logs.slice(0, 15).join('\n') : 'ошибок страницы нет');
await br.close(); srv.close();
