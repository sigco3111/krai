// Проверка этапа "сутки, логова, костёр" в браузере без экрана: правила ночи (siege-rules.js) в настоящей игре через window.__dbg.
// Запуск из папки island-check после сборки (cd game && node build.mjs):
//   node tools/night-scenario.mjs start - старт: долина, плотницкая, плотник строит ворота севера; полдень - жребий и знаки
//                                         (бурление у логов под водой); закат - вылезание; ночь 1 с воротами на севере и без
//                                         ворот на юге (пролом, кража, вор с добычей над головой); рассвет - опоздавший сгорает,
//                                         добыча падает; день 2 - дети собирают; ночь 2 - всё обнесено, костёр потушен
//   node tools/night-scenario.mjs all   - ?all: глаза в норах днём, ночь 3 без ворот и с воротами (ряды у ворот, пролом,
//                                         жители бегут прочь), замер вызовов и треугольников с 20 чудиками
//   node tools/night-scenario.mjs defense - оборона (?all): башни (кружки, меню, стройка), сторожа на постах ночью, выстрел
//                                         и попадание, гибель чудика, пролом и сторожа у костра, поход и осада логова,
//                                         разорённое логово, большое логово и экран "Остров очищен". Снимки - shots/df-*.png
//   node tools/night-scenario.mjs balance - без браузера: бот играет ночи 1-6 на настоящем острове (правила дня, ночи и
//                                         обороны), ворота на сторонах со знаками; со сторожами и без (tools/defense-balance.mjs)
// Снимки - shots/nl-*.png, в консоль - состояние правил на каждом шаге. Порт 8203 (PORT=... - другой).
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8203), MODE = process.argv[2] || 'start';
if (MODE === 'balance') { const { balance } = await import('./defense-balance.mjs'); await balance(+(process.argv[3] || 200)); process.exit(0); }
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end('no'); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await br.newPage({ viewport: { width: 1280, height: 800 } });
const logs = []; pg.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) logs.push(m.text().slice(0, 300)); }); pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 600)));
await pg.goto(`http://localhost:${PORT}/index.html?${MODE === 'all' || MODE === 'defense' ? 'all&' : ''}lite&cycle`); await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 });
const ev = (s) => pg.evaluate(s);
const OUT = root + (MODE === 'defense' ? '/shots/df-' : '/shots/nl-' + (MODE === 'all' ? 'all-' : ''));
let n = 0;
async function shot(name, js) { if (js) await ev(js); await ev('__dbg.pause=false'); await pg.waitForTimeout(700); await pg.screenshot({ path: OUT + String(++n).padStart(2, '0') + '-' + name + '.png' }); await ev('__dbg.pause=true'); console.log('shot', name); }
async function adv(sec) { const step = 2; for (let t = 0; t < sec - 1e-6; t += step) await ev(`__dbg.advance(${Math.min(step, sec - t)})`); }
const cam = (x, z, d = 9, h = 0.75) => `(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(${x},__dbg.height(${x},${z})+0.3,${z});c.position.set(${x}-${d}*0.35,t.y+${d}*${h},${z}+${d}*0.6);__dbg.controls.update();})()`;
// камера снаружи кольца: смотрит на точку (x, z) со стороны моря (от костра наружу)
const camOut = (x, z, d = 4, h = 0.7) => `(()=>{const c=__dbg.camera,t=__dbg.controls.target,l=Math.hypot(${x},${z})||1;t.set(${x},__dbg.height(${x},${z})+0.3,${z});c.position.set(${x}+${x}/l*${d}*0.75,t.y+${d}*${h},${z}+${z}/l*${d}*0.75);__dbg.controls.update();})()`;
const st = () => ev('__dbg.siege.state()'), wk = () => ev('__dbg.siege.walkers()');
const brief = (s) => JSON.stringify({ night: s.night, isNight: s.isNight, t: s.t, dawnT: s.dawnT, came: s.came, stolen: s.stolen, held: s.held, queued: s.queued, lost: s.lost, walkers: s.walkers, carrying: s.carrying, ground: s.ground, breach: s.breach, plots: s.plots.map((p) => p.state + ':' + p.dmg), raid: s.lairs.filter((l) => l.raid).map((l) => l.key), sign: s.lairs.filter((l) => l.sign).map((l) => l.key) });
// ждать события в правилах (кадрами по 1/30 с), не дольше sec
async function until(cond, sec, step = 0.5) { for (let t = 0; t < sec; t += step) { if (await ev(cond)) return t; await adv(step); } return -1; }
const perf = () => ev(`(()=>{__dbg.pause=false;return new Promise(r=>setTimeout(()=>{const R=__dbg.renderer.info.render;__dbg.pause=true;r({calls:R.calls,tris:R.triangles,ms:+(__dbg.tele && 0)||0})},1600))})()`);

async function start() {
  await ev('__dbg.pause=true; __dbg.hold=true; __dbg.setTime(3,true); __dbg.ui.blur=0.3');
  await ev(`(()=>{const r=__dbg.regions.byKey.village; __dbg.life.spend(r); __dbg.regions.raise(r.i);})()`);
  await adv(14); console.log('после подъёма долины: dayT', (await ev('__dbg.dayT')).toFixed(1), '(правило 2: день 1 с подъёма)');
  // плотницкая сразу, молот - житель станет плотником
  await ev(`__dbg.econ.build(0,'carpentry')`); console.log('молот', await ev(`__dbg.econ.buy('carpentry')`)); await adv(25);
  console.log('плотник', JSON.stringify((await ev('__dbg.econ.people()')).map((p) => p.role || p.kind)));
  // ворота севера: нажатие (1 вера), плотник идёт и строит 10 с
  const f0 = await ev('__dbg.econ.S.wallet.n');
  console.log('ворота N', await ev('__dbg.siege.tap(0)'), 'вера', f0, '->', await ev('__dbg.econ.S.wallet.n'), JSON.stringify((await ev('__dbg.econ.state()')).queue));
  await adv(8); await shot('gate-build', cam(0.2, -4.2, 6));
  const tb = await until(`__dbg.siege.S.plots[0].state==='built'`, 40); console.log('ворота N построены через', tb, 'с после снимка', JSON.stringify((await st()).plots));
  // полдень: жребий. Чтобы снимок был показательным: идут большое (из моря на севере) и берег (юг, ворот нет); знак ещё у Водопоя (ложный)
  await ev('__dbg.setTime(74,true)'); await adv(1.5);
  console.log('жребий игры', brief(await st()));
  console.log('жребий руками', JSON.stringify(await ev(`__dbg.siege.draw(['main','beach'],['main','beach','pond'])`)));
  const lanes = await ev('__dbg.siege.lanes()'); const ex = (i) => lanes[i].sea.exit;
  await adv(2); await shot('signs-south', cam((ex(4)[0] + ex(3)[0]) / 2, (ex(4)[1] + ex(3)[1]) / 2 - 1, 11, 0.8));
  await shot('signs-north', cam(ex(0)[0], ex(0)[1] + 1, 9, 0.8));
  // закат: колокол, все в укрытие; за 3.83 с до ночи вылезают первые
  await ev('__dbg.setTime(152,true)'); await adv(6); console.log('колокол', JSON.stringify((await ev('__dbg.econ.people()')).map((p) => p.task)));
  await ev('__dbg.setTime(166,true)'); await adv(0.2);
  const first = await until(`__dbg.siege.walkers().some(w=>w.state==='emerge')`, 60, 0.25);
  const em = (await wk()).find((w) => w.state === 'emerge'); console.log('первый вылезает через', first, JSON.stringify(em));
  await adv(1.6); await shot('emerge', cam(em.x, em.z, 3.2, 0.55));
  // ночь 1: на севере ворота, на юге нет - пролом, чудик идёт к костру за верой
  await until(`__dbg.siege.S.walkers.some(w=>w.loot)`, 90); console.log('ночь 1, кража', brief(await st()));
  const thief = (await wk()).find((w) => w.loot); await adv(1.5);
  const th2 = (await wk()).find((w) => w.id === thief.id) || thief; await shot('thief', cam(th2.x, th2.z, 4, 0.6));
  const banger = (await wk()).find((w) => w.state === 'bang'); if (banger) await shot('bang-north', camOut(banger.x, banger.z, 3.6, 0.65)); else console.log('у ворот севера никого');
  await shot('night1-wide', cam(0, 1, 16, 0.85));
  // рассвет: опоздавший (вор ещё внутри) не успевает к воде за 12 с - горит, добыча падает
  // опоздавший: чудик большого логова (до воды 10.5 ед. за воротами) у костра с верой - за 12 с бега ему не успеть
  console.log('опоздавший', await ev(`(()=>{const S=__dbg.siege.S; const w=S.walkers.find(w=>w.state!=='gone'&&w.route.ring>8)||S.walkers.find(w=>w.state!=='gone'); if(!w) return 'нет'; w.state='out'; w.passed=true; w.free=true; w.x=0.4; w.z=-1.7; w.backD=w.route.ring; w.loot=w.loot||{kind:'faith'}; w.tgt=null; return w.id+' '+w.lair;})()`));
  await ev('__dbg.setTime(269.8,true)'); await adv(0.4); console.log('рассвет', brief(await st()));
  await until(`__dbg.siege.S.walkers.some(w=>w.state==='burn')`, 20, 0.25);
  const burner = (await wk()).find((w) => w.state === 'burn'); console.log('горит', JSON.stringify(burner), brief(await st()));
  if (burner) { await adv(0.6); await shot('dawn-burn', cam(burner.x, burner.z, 3.5, 0.6)); }
  await adv(6); console.log('упало', JSON.stringify(await ev('__dbg.siege.S.ground')));
  const gr = await ev('__dbg.siege.S.ground[0]'); if (gr) await shot('ground-loot', cam(gr.x, gr.z, 3, 0.6));
  // день 2: дом (женщина и ребёнок); ребёнок бежит за добычей и несёт к костру
  await ev(`__dbg.econ.build(1,'house')`); const fk = await ev('__dbg.econ.S.wallet.n');
  const tk = await until(`__dbg.econ.people().some(p=>p.task==='bring')`, 60); const kid = (await ev('__dbg.econ.people()')).find((p) => p.task === 'bring');
  console.log('ребёнок взял через', tk, JSON.stringify(kid)); if (kid) await shot('kid-carry', cam(kid.x, kid.z, 3.5, 0.6));
  await until(`__dbg.siege.S.ground.length===0 && !__dbg.econ.people().some(p=>p.task==='bring'||p.task==='gather')`, 60);
  console.log('вера', fk, '->', await ev('__dbg.econ.S.wallet.n'), 'на земле', await ev('__dbg.siege.S.ground.length'));
  // ночь 2: всё обнесено - веры нет, шаров нет, молот выбит заранее; юг открыт - чудик тушит костёр
  await ev(`(()=>{const E=__dbg.econ.S; E.wallet.n=0; E.wallet.ripe=0; for(const p of E.people){p.tool=null;p.role=null;} for(const b of E.buildings) if(b.rack) b.rack.n=0; __dbg.ui; })()`);
  await ev('__dbg.setTime(74,true)'); await adv(1); await ev(`__dbg.siege.draw(['beach'])`);
  await ev('__dbg.setTime(150,true)'); await adv(1); await ev(`(()=>{const E=__dbg.econ.S; E.wallet.n=0; E.wallet.ripe=0;})()`);
  await ev('__dbg.setTime(166,true)');
  const tl = await until(`__dbg.siege.S.lost`, 100); console.log('костёр потушен через', tl, brief(await st()));
  await adv(1.5); await shot('lost', cam(0, 0, 10, 0.8));
}
async function all() {
  await ev('__dbg.pause=true; __dbg.hold=true; __dbg.setTime(80,true); __dbg.ui.blur=0.3');
  await adv(2); await ev(`__dbg.siege.draw(['main','forestE','east'],['main','forestE','east','pond'])`);
  const L = await ev('__dbg.siege.S.lairs.map(l=>l.key)'); console.log('логова', JSON.stringify(L));
  await adv(1); const LE = (await ev('__dbg.siege.lairsAt()')).find((q) => q.key === 'east');
  await shot('lair-eyes-day', `(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(${LE.x},__dbg.height(${LE.x},${LE.z})+0.25,${LE.z});c.position.set(${LE.x}+Math.sin(${LE.rot})*2.6,t.y+1.5,${LE.z}+Math.cos(${LE.rot})*2.6);__dbg.controls.update();})()`);
  // дома с жителями: найм и стойки - для бегства при проломе
  await ev(`(()=>{const e=__dbg.econ; e.build(0,'carpentry'); e.build(1,'house'); e.build(2,'house'); e.S.wallet.n+=10; for(let i=0;i<5;i++) e.hire(); e.buy('carpentry');})()`);
  await adv(20);
  // ночь 3 без ворот: большое, Восточный лес, мыс - все стороны пробиты
  await ev('__dbg.siege.S.night=2; __dbg.setTime(160,true)'); await adv(1); await ev(`__dbg.siege.draw(['main','forestE','east','pond','forestW','beach'])`);
  await ev('__dbg.setTime(166,true)'); await adv(30);
  console.log('ночь 3 без ворот, 30 с', brief(await st()));
  await shot('n3-nogates-eyes', cam(0, 0, 14, 0.85));
  await adv(20); console.log('ночь 3 без ворот, 50 с', brief(await st()));
  console.log('жители', JSON.stringify((await ev('__dbg.econ.people()')).filter((p) => p.kind === 'peasant').map((p) => [p.task, p.x, p.z, p.state])));
  console.log('чудики внутри', JSON.stringify((await wk()).filter((w) => w.passed).map((w) => [w.state, w.x, w.z])));
  await shot('n3-breach-village', cam(0, 0.5, 8, 0.7));
  const tr = (await wk()).find((w) => w.loot); if (tr) await shot('n3-carry', cam(tr.x, tr.z, 3.6, 0.55));
  // замер: 20+ чудиков на экране
  await ev(`__dbg.siege.crowd(Math.max(0, 22 - __dbg.siege.walkers().length))`); await adv(0.5);
  await ev(cam(0, 0, 18, 0.9));
  const pc = await perf(); const mc = await ev('__dbg.siege.meshes()'); await shot('n3-crowd', '');
  await ev('__dbg.siege.show(false)'); const pn = await perf(); await ev('__dbg.siege.show(true)');
  console.log('замер ночь, вид на деревню с 18: чудиков', (await wk()).length, 'с ними', JSON.stringify(pc), 'без них (тот же кадр)', JSON.stringify(pn), JSON.stringify(mc));
  await ev(cam(0, 0, 40, 0.9)); const pf = await perf(); await ev('__dbg.siege.show(false)'); const pf0 = await perf(); await ev('__dbg.siege.show(true)');
  console.log('замер ночь, весь остров с 40: с чудиками', JSON.stringify(pf), 'без', JSON.stringify(pf0));
  await ev('__dbg.setTime(1,true)'); await adv(14); console.log('рассвет ночь 3', brief(await st()));
  await shot('n3-dawn', cam(0, 0, 16, 0.85));
  // ночь 3 с воротами на всех сторонах: ряды у ворот, большое логово ломает север
  await ev('[0,1,2,3].forEach(i=>__dbg.siege.build(i,true))'); await ev('__dbg.siege.S.night=2'); await ev('__dbg.setTime(74,true)'); await adv(1);
  await ev(`__dbg.siege.draw(['main','forestE','east','pond'])`); await ev('__dbg.setTime(166,true)');
  await adv(45); console.log('ночь 3 с воротами, 40 с', brief(await st()));
  const bg = (await wk()).filter((w) => w.state === 'bang'); if (bg.length) await shot('n3-gates-rows', camOut(bg[0].x, bg[0].z, 4.2, 0.7));
  await adv(40); console.log('ночь 3 с воротами, 80 с', brief(await st()));
  await shot('n3-gates-wide', cam(0, 0, 15, 0.85));
}
// снимок без хода времени: кадры рисуются, игра стоит (камешек в полёте, падающий чудик)
async function still(name, js) { if (js) await ev(js); await ev('__dbg.freeze=true; __dbg.pause=false'); await pg.waitForTimeout(900); await pg.screenshot({ path: OUT + String(++n).padStart(2, '0') + '-' + name + '.png' }); await ev('__dbg.pause=true; __dbg.freeze=false'); console.log('still', name); }
const dst = () => ev('__dbg.siege.defense.state()');
const dbrief = async () => { const d = await dst(); return JSON.stringify({ posts: d.posts.map((p) => p.kind + p.side).join(' '), aims: d.aims, shots: d.shots, raid: d.raid, cleared: d.cleared, won: d.won, towers: d.towers.filter((t) => t.state !== 'none').map((t) => t.id + ':' + t.state).join(' ') }); };
async function defense() {
  await ev('__dbg.pause=true; __dbg.hold=true; __dbg.setTime(20,true); __dbg.ui.blur=0.3'); await adv(2);
  // деревня: плотницкая, кузня, два дома; найм; молот и 4 рогатки - плотник и 4 сторожа
  await ev(`(()=>{const e=__dbg.econ; e.build(0,'carpentry'); e.build(1,'smithy'); e.build(2,'house'); e.build(3,'house'); e.S.wallet.n+=40; for(let i=0;i<7;i++) e.hire(); e.buy('carpentry'); for(let i=0;i<4;i++) e.buy('smithy');})()`);
  await adv(30); console.log('роли', JSON.stringify((await ev('__dbg.econ.state()')).roles));
  // ворота на всех сторонах; башни: у ворот севера и востока готовые, на второй земле севера - строится
  await ev('[0,1,2,3].forEach(i=>__dbg.siege.build(i,true))');
  console.log('башни', await ev(`[__dbg.siege.defense.tower(0,true), __dbg.siege.defense.tower(1,true), __dbg.siege.defense.tower(4,false)].join(' ')`));
  await adv(12); console.log(await dbrief());
  const T = await ev('__dbg.siege.defense.D.towers.map(t=>({x:t.x,z:t.z,state:t.state}))');
  console.log('кружки', JSON.stringify(await ev('__dbg.siege.rings().shown')));
  await shot('towers-day', cam(T[0].x + 1.2, T[0].z + 0.8, 7, 0.75));
  await ev('__dbg.siege.defense.tapTower(2)'); console.log('меню', JSON.stringify(await ev('__dbg.econ.menu()')));
  await shot('tower-menu', cam(T[2].x, T[2].z, 6, 0.8)); await ev('__dbg.econ.dbg ? 0 : 0; document.querySelector(".eco-menu").hidden=true');
  await shot('tower-far-build', cam(T[4].x, T[4].z, 5, 0.7));
  // полдень: идут большое и Восточный лес (север), мыс (восток); ложный знак у Водопоя (юг)
  await ev('__dbg.setTime(74,true)'); await adv(1.5);
  await ev(`__dbg.siege.draw(['main','forestE','east'],['main','forestE','east','pond'])`); await adv(1);
  console.log('посты днём', await dbrief());
  await ev('__dbg.setTime(148,true)'); await adv(10); console.log('колокол', await dbrief(), JSON.stringify((await ev('__dbg.econ.people()')).filter((p) => p.role === 'guard').map((p) => [p.task, p.x, p.z, p.clip])));
  await adv(14);   // закат целиком: сторожа успевают на посты до закрытия ворот
  console.log('ночь', await dbrief(), JSON.stringify((await ev('__dbg.econ.people()')).filter((p) => p.role === 'guard').map((p) => [p.task, p.x, p.z, p.clip])));
  // ночь: сторож на башне севера, у ворот колотят
  const t1 = await until(`__dbg.siege.walkers().filter(w=>w.state==='bang').length>=2`, 60); console.log('у ворот через', t1, brief(await st()), await dbrief());
  await shot('night-tower-guard', cam(T[0].x + 0.3, T[0].z - 0.6, 4.6, 0.95));
  // выстрел: камешек в полёте ближе к цели
  const t2 = await until(`__dbg.siege.defense.D.shots.some(s=>s.t/s.T>0.45)`, 30, 0.05); const sh = await ev(`(()=>{const s=__dbg.siege.defense.D.shots.find(s=>s.t/s.T>0.45);return s&&{x:(s.from.x+s.to.x)/2,z:(s.from.z+s.to.z)/2,p:s.p}})()`);
  console.log('камешек через', t2, JSON.stringify(sh)); if (sh) await still('shot', cam(sh.x, sh.z, 3.4, 0.9));
  // попадание: камешек долетел, чудик вздрогнул (рывок 0.2 с), искры
  await until(`__dbg.siege.defense.D.shots.some(s=>s.target.walker&&s.t/s.T>0.7)`, 30, 0.05); await adv(0.12);
  const hitW = await ev(`(()=>{const w=__dbg.siege.S.walkers.filter(w=>w.hits>0&&w.state!=='gone').sort((a,b)=>b.hits-a.hits)[0];return w&&{id:w.id,x:w.x,z:w.z,hits:w.hits,state:w.state}})()`); console.log('попадание', JSON.stringify(hitW));
  if (hitW) await still('hit', camOut(hitW.x, hitW.z, 2.8, 0.6));
  // гибель: третье попадание - падает и тает
  const t3 = await until(`__dbg.siege.S.walkers.some(w=>w.state==='dead'&&w.t>0.9&&w.t<1.6)`, 40, 0.1);
  const dw = await ev(`(()=>{const w=__dbg.siege.S.walkers.find(w=>w.state==='dead'&&w.t>0.9);return w&&{x:w.x,z:w.z,t:w.t}})()`); console.log('гибель через', t3, JSON.stringify(dw), brief(await st()));
  if (dw) await still('death', camOut(dw.x, dw.z, 2.6, 0.55));
  // пролом востока: ворота сломаны - сторож тихих ворот юга бежит к костру и стреляет внутри
  console.log('ломаем восток', JSON.stringify(await ev(`__dbg.siege.breakGate(1, 3)`))); await adv(1.5); console.log('пролом', brief(await st()), await dbrief());
  await adv(7); console.log('через 7 с', await dbrief(), JSON.stringify((await ev('__dbg.econ.people()')).filter((p) => p.role === 'guard').map((p) => [p.task, p.x, p.z, p.clip])));
  await until(`__dbg.siege.S.walkers.some(w=>w.passed&&w.state==='in'&&Math.hypot(w.x,w.z)<3.5)`, 30, 0.25);
  await shot('breach-fire', cam(1.2, 0.6, 8, 0.95));
  await adv(20); console.log('ночь, итог', brief(await st()), await dbrief());
  // рассвет, день 2: поход на Восточный лес
  await ev('__dbg.setTime(268,true)'); await adv(16); await ev('__dbg.setTime(6,true)'); await adv(2);
  await ev(`(()=>{const e=__dbg.econ; e.S.wallet.n+=10; const n=e.S.people.filter(p=>p.role==='guard').length; for(let i=n;i<4;i++) e.buy('smithy');})()`); await adv(20);
  console.log('день 2', JSON.stringify((await ev('__dbg.econ.state()')).roles), JSON.stringify((await st()).lairs));
  const M = await ev(`__dbg.siege.defense.mouth('forestE')`); console.log('устье', JSON.stringify(M));
  await ev(`__dbg.siege.defense.tapLair('forestE')`); console.log('меню логова', JSON.stringify(await ev('__dbg.econ.menu()')));
  await shot('raid-menu', cam(M.at.x - 1, M.at.z + 1.5, 8, 0.8));
  console.log('поход', await ev(`__dbg.econ.menuPick('raid')`), await dbrief());
  await adv(12); const sq = (await ev('__dbg.econ.people()')).filter((p) => p.task === 'raid'); console.log('отряд', JSON.stringify(sq.map((p) => [p.x, p.z])));
  if (sq.length) await shot('raid-go', cam(sq[0].x, sq[0].z, 7, 1.0));
  await until(`(__dbg.siege.defense.D.raid||{}).state==='siege' && __dbg.siege.walkers().some(w=>w.state==='defend')`, 60, 0.25); console.log('осада', await dbrief());
  await until(`__dbg.siege.defense.D.shots.length>0`, 8, 0.05);
  await still('raid-siege', cam((M.at.x + M.toward.x) / 2, (M.at.z + M.toward.z) / 2, 5, 1.25));
  const tc = await until(`!__dbg.siege.defense.D.raid`, 120, 0.5); console.log('поход кончился через', tc, await dbrief(), JSON.stringify((await st()).lairs.find((l) => l.key === 'forestE')));
  await adv(3); await shot('lair-ruined', cam(M.at.x, M.at.z, 5.5, 1.3));
  // победа: остальные малые разорены (руками), отряд идёт на большое логово с утра
  await ev(`(()=>{for(const l of __dbg.siege.S.lairs) if(!l.big) l.cleared=true; const e=__dbg.econ; e.S.wallet.n+=10; const n=e.S.people.filter(p=>p.role==='guard').length; for(let i=n;i<4;i++) e.buy('smithy');})()`);
  await ev('__dbg.setTime(268,true)'); await adv(8); await ev('__dbg.setTime(3,true)'); await adv(20);
  console.log('на большое', await ev(`__dbg.siege.defense.raid('main')`), await dbrief());
  const MB = await ev(`__dbg.siege.defense.mouth('main')`);
  await until(`(__dbg.siege.defense.D.raid||{}).state==='siege'`, 60, 0.5); await adv(10); await shot('big-siege', cam(MB.toward.x, MB.toward.z, 6, 1.0));
  const tw = await until(`__dbg.siege.defense.D.won`, 140, 0.5); console.log('победа через', tw, await dbrief());
  await adv(2); await shot('win', cam(0, 0, 14, 0.85));
}
try { if (MODE === 'all') await all(); else if (MODE === 'defense') await defense(); else await start(); } catch (e) { console.log('ERR', e.stack || e.message); }
console.log(logs.length ? logs.slice(0, 15).join('\n') : 'ошибок страницы нет');
await br.close(); srv.close();
