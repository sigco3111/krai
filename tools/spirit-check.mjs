// Проверка и снимки направления "Дух" (spirit.js, spirit-rules.js): дух днём крупно и с высоты игры, оплата слотами у кружка,
// дань у здания (очки летят), переполнение - очки на земле, ночь - удар по духу и очки падают, экран "Дух уничтожен",
// зум аут на весь остров. Плюс клавиши по-настоящему (WASD, пробел, Shift, +/-) и сохранение/рестарт/?new.
// Запуск из папки island-check после сборки: node tools/spirit-check.mjs [шаги через запятую: keys,day,pay,tribute,night,lose,zoom,save,deer,deersave,biglair,overlap]
// biglair - знак похода большого логова на берегу у устья; overlap - два знака рядом, платит тот, в чьём круге дух (довод 26.11)
// deer, deersave - олень Древа (sacred.js)
// Снимки - shots/sp-*.png. Порт 8212 (PORT=... - другой).
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
// 27.11 ревью 7: ожидания - от правил игры (цена и выносливость оленя, таран, цена похода), а не своими числами
import { SACRED } from '../game/src/sacred-rules.js'; import { RULES as DRR } from '../game/src/defense-rules.js';
const DC = SACRED.cost, DST = SACRED.stamina, RC = DRR.raid.cost;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8212);
const STEPS = (process.argv[2] || 'birth,keys,day,pay,tribute,night,lose,zoom,save,deer,deersave,biglair,overlap').split(',');
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const OUT = root + '/shots/sp-';
let pg = null; const logs = []; let fails = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
async function open(q) {
  if (pg) await pg.close();
  pg = await br.newPage({ viewport: { width: 1280, height: 800 } });
  pg.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) logs.push(m.text().slice(0, 300)); }); pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 600)));
  await pg.goto(`http://localhost:${PORT}/index.html?${q}`);
  if (!/lite/.test(q)) await play();
  await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 });
  await ev('__dbg.hold=true; __dbg.ui.blur=0.35');
  if (!/birth/.test(q)) { await ev('__dbg.spirit && __dbg.spirit.birth()'); await adv(0.2); }
}
const ev = (s) => pg.evaluate(s);
// без ?lite игра ждёт кнопку "Играть"
async function play() { await pg.waitForFunction('(() => { const b = document.getElementById("btn-play"); return b && !b.hidden; })()', null, { timeout: 240000 }); await pg.click('#btn-play'); }
async function shot(name, js) { if (js) await ev(js); await ev('__dbg.pause=false'); await pg.waitForTimeout(700); await pg.screenshot({ path: OUT + name + '.png' }); await ev('__dbg.pause=true'); console.log('shot sp-' + name); }
const adv = (sec) => ev(`__dbg.advance(${sec})`);
// дойти автопилотом до точки (по прямой, бегом - если run), не дольше max секунд игры
async function go(x, z, r = 0.3, run = false, max = 60) { await ev(`__dbg.spirit.seek(${x},${z},${r},${run})`); for (let t = 0; t < max; t += 0.5) { await adv(0.5); const s = await ev('__dbg.spirit.state()'); if (Math.hypot(s.x - x, s.z - z) <= r + 0.05) break; } await ev('__dbg.spirit.stop()'); return ev('__dbg.spirit.state()'); }
// камера: d - расстояние, h - высота (доля), от духа
const camAt = (d = 6, h = 0.55) => `(()=>{const s=__dbg.spirit.sp,c=__dbg.camera,t=__dbg.controls.target;t.set(s.x,__dbg.height(s.x,s.z)+0.5,s.z);c.position.set(s.x-${d}*0.42,t.y+${d}*${h},s.z+${d}*0.72);__dbg.controls.update();})()`;
const raise = (k) => `__dbg.regions.instant(__dbg.regions.byKey['${k}'].i)`;
const S = () => ev('__dbg.spirit.state()');

// ---- клавиши по-настоящему: W и стрелка двигают духа по экрану, пробел коротко - очко на землю, Shift - бег, +/- - зум
async function keys() {
  await open('lite&cycle&new'); await ev('__dbg.pause=false');
  const s0 = await S(); await pg.keyboard.down('KeyW'); await pg.waitForTimeout(900); await pg.keyboard.up('KeyW'); const s1 = await S();
  ok(Math.hypot(s1.x - s0.x, s1.z - s0.z) > 0.05, `W двигает духа: ${s0.x},${s0.z} -> ${s1.x},${s1.z}`);
  const n0 = (await S()).n; await pg.keyboard.press('Space'); await pg.waitForTimeout(500); const n1 = (await S()).n;
  ok(n1 === n0 - 1, `короткий пробел - очко на землю: ${n0} -> ${n1}`);
  await pg.waitForTimeout(2200); await ev('__dbg.advance(0.1)');
  const d0 = await ev('__dbg.camera.position.distanceTo(__dbg.controls.target)'); await pg.keyboard.down('Minus'); await pg.waitForTimeout(800); await pg.keyboard.up('Minus');
  const d1 = await ev('__dbg.camera.position.distanceTo(__dbg.controls.target)'); ok(d1 > d0 * 1.3, `минус - зум аут: ${d0.toFixed(1)} -> ${d1.toFixed(1)}`);
  await pg.keyboard.down('ShiftLeft'); await pg.keyboard.down('KeyS'); await pg.waitForTimeout(700); const s2 = await S(); await pg.keyboard.up('KeyS'); await pg.keyboard.up('ShiftLeft');
  ok(s2.stamina < 12, 'Shift - бег тратит выносливость: ' + s2.stamina + ' из 12');   // выносливость 12 с прогона баланса 26.11 (было < 10 при 10): меньше полной
  // клик мышью по месту ничего не покупает (на старте - бурлящая вода долины)
  const sh = await ev('__dbg.spirit.shore().village'), scr = await ev(`(()=>{const v=new (__dbg.camera.position.constructor)(${sh.x},0.3,${sh.z}+2.5).project(__dbg.camera);return [(v.x+1)/2*innerWidth,(1-v.y)/2*innerHeight];})()`);
  await pg.mouse.click(scr[0], scr[1]); await pg.waitForTimeout(400); ok((await ev('__dbg.regions.byKey.village.state')) === 0 && !(await ev('!!document.querySelector(".eco-menu:not([hidden])")')), 'клик мышью по бурлящей воде ничего не покупает');
  await ev('__dbg.pause=true');
}
// ---- первый день: дух у палатки крупно и с высоты игры; к бурлящей воде, пробел держать - долина поднимается
async function day() {
  await open('lite&cycle&new');
  console.log('     треугольников у духа: ' + (await ev('__dbg.spirit.tris')));
  await shot('01-spirit-close', camAt(2.6, 0.45));
  await shot('02-spirit-game', camAt(15, 0.62));
  const sh = await ev('__dbg.spirit.shore()'); ok(!!sh.village, 'берег долины: ' + JSON.stringify(sh.village));
  await go(sh.village.x, sh.village.z, 0.4, true);
  const pl = await ev('__dbg.spirit.places()'); ok(pl.some((p) => p.key === 'landvillage'), 'у воды место "поднять землю": ' + JSON.stringify(pl.map((p) => p.key + ':' + p.type + ':' + p.why)));
  await ev('__dbg.spirit.hold(true)'); await adv(0.3); await shot('03-land-hint', camAt(9, 0.6));
  await adv(1); await ev('__dbg.spirit.hold(false)');
  ok((await ev('__dbg.regions.byKey.village.state')) >= 1, 'долина поднимается после оплаты пробелом');
}
// ---- оплата слотами у кружка: плотницкая (1) и лесопилка (3) - очки по одному в слоты, отпустил - остались, доплатил - стройка
async function pay() {
  await open('lite&cycle&new'); await ev(raise('village')); await ev(raise('forestW')); await adv(1);
  const core = await ev('__dbg.econ.open().find(p=>__dbg.spirit.plotType(p.id)==="carpentry")');
  await go(core.x, core.z, 0.3, true);
  const p0 = await ev('__dbg.spirit.places()'); ok(p0[0] && p0[0].type === 'carpentry', 'у кружка деревни по умолчанию плотницкая: ' + JSON.stringify(p0));
  await ev('__dbg.spirit.hold(true)'); await adv(0.6); await ev('__dbg.spirit.hold(false)'); await adv(0.5);
  ok(await ev('__dbg.econ.S.buildings.some(b=>b.type==="carpentry")'), 'плотницкая заказана пробелом');
  const saw = await ev('(()=>{const i=__dbg.econ.plots.findIndex(p=>p.kind==="sawmill"&&p.land==="forestW");return __dbg.econ.plots[i];})()');
  await go(saw.x, saw.z, 0.3, true);
  await ev('__dbg.spirit.hold(true)'); await adv(0.75); await ev('__dbg.spirit.hold(false)');
  const pp = await ev('__dbg.spirit.places()'); ok(pp[0] && pp[0].paid === 2, 'отпустил после 2 очков - в слотах 2: ' + JSON.stringify(pp[0]));
  await shot('04-slots-sawmill', camAt(7, 0.62));
  await ev('__dbg.spirit.hold(true)'); await adv(0.6); await ev('__dbg.spirit.hold(false)'); await adv(0.3);
  ok(await ev('__dbg.econ.S.buildings.some(b=>b.type==="sawmill")'), 'лесопилка заказана после доплаты');
}
// ---- дань у здания: лесопилка с пильщиком копит очки; дух подходит - очки летят; переполнение - очки на земле
async function tribute() {
  await open('lite&cycle&new'); await ev(raise('village')); await ev(raise('forestW')); await adv(1);
  const id = await ev('(()=>{const i=__dbg.econ.plots.findIndex(p=>p.kind==="sawmill"&&p.land==="forestW");return __dbg.econ.build(i,"sawmill");})()');
  await ev(`(()=>{__dbg.econ.S.people.filter(q=>q.kind==='tramp'&&__dbg.econ.S.camps[q.camp]&&__dbg.econ.S.camps[q.camp].key==='start').forEach(q=>{__dbg.econ.S.wallet.n++;__dbg.econ.hire(q.id);});const S=__dbg.econ.S,b=S.buildings.find(q=>q.id===${id}),p=S.people.find(q=>q.kind==="peasant");p.role="sawyer";p.tool="saw";p.work=b.id;b.worker=p.id;p.task=null;})()`);
  await adv(70);
  let src = (await ev('__dbg.spirit.sources()')).find((s) => s.key === 'b' + id); ok(src && src.n > 0, 'лесопилка копит дань: ' + JSON.stringify(src));
  await ev(`(()=>{const b=__dbg.econ.S.buildings.find(q=>q.id===${id}); __dbg.spirit.cargo(b, 4);})()`);   // дать дани сверх предела
  await adv(0.6);
  src = (await ev('__dbg.spirit.sources()')).find((s) => s.key === 'b' + id);
  const gr = await ev('__dbg.siege.S.ground.filter(g=>g.coin).length');
  ok(src.n === src.max && gr > 0, `переполнение: в здании ${src.n}/${src.max}, на земле ${gr}`);
  await ev('__dbg.spirit.freeCam = true');
  await shot('05-overflow', `(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(${src.x},__dbg.height(${src.x},${src.z})+0.3,${src.z});c.position.set(${src.x}-2.2,t.y+3.6,${src.z}+3.6);__dbg.controls.update();})()`);
  const n0 = (await S()).n;
  await ev(`__dbg.spirit.place(${src.x}+2.2,${src.z}+0.4)`); await ev(`__dbg.spirit.seek(${src.x},${src.z},0.3,false)`); await adv(2.2);
  await shot('06-tribute-fly', `(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(${src.x},__dbg.height(${src.x},${src.z})+0.3,${src.z});c.position.set(${src.x}-2.6,t.y+4,${src.z}+4);__dbg.controls.update();})()`);
  await adv(3); const n1 = (await S()).n; ok(n1 > n0, `дух забрал дань: ${n0} -> ${n1}`); await ev('__dbg.spirit.freeCam = false');
}
// ---- ночь: чудик гонится за духом за стенами, удар выбивает очко, оно падает, чудик его хватает
async function night() {
  await open('lite&cycle&new'); await ev(raise('village')); await ev(raise('forestW')); await adv(1);
  await ev('__dbg.siege.night()'); await adv(6);
  const sp = await ev('__dbg.spirit.sp'), n0 = (await S()).n;
  await ev('__dbg.spirit.place(-7.2,-5.2)'); await adv(0.2);
  const ids = await ev('__dbg.siege.crowd(3)'); ok(ids.length > 0, 'чудики вышли: ' + ids.length);
  let hit = false; for (let t = 0; t < 40 && !hit; t += 0.5) { await adv(0.5); hit = (await ev('__dbg.spirit.hits')) > 0; }
  ok(hit, 'чудик догнал духа и ударил');
  await adv(0.15); await shot('07-night-hit', camAt(5, 0.6));
  const n1 = (await S()).n; ok(n1 < n0, `очко выбито: ${n0} -> ${n1}`);
  const ch = await ev('__dbg.siege.walkers().filter(w=>w.state!=="gone").map(w=>w.state+(w.loot?":"+w.loot:"")).join(",")'); console.log('     чудики: ' + ch);
}
// ---- проигрыш: пустой кошелёк, удар - "Дух уничтожен"
async function lose() {
  // первая ночь: удар по пустому кошельку гасит до рассвета (Д28)
  await open('lite&cycle&new'); await ev(raise('village')); await adv(1);
  await ev('__dbg.siege.night()'); await adv(5); await ev('__dbg.spirit.place(-6.8,-5.8); __dbg.econ.S.wallet.n=0'); await ev('__dbg.siege.crowd(8)');
  let out = false; for (let t = 0; t < 40 && !out; t += 0.5) { await adv(0.5); out = (await S()).out; }
  ok(out && (await S()).alive, 'первая ночь: пустой кошелёк - дух погас, не уничтожен'); await shot('08a-out-night1');
  await ev('__dbg.siege.day()'); await adv(1); const so = await S(); ok(!so.out && so.n === 0, 'рассвет: дух снова горит с 0 очков у тотема ' + JSON.stringify(so));
  // третья ночь - гибель (пощада - 2 ночи, перенос Kingdom: S.night = 2, ночь() - третья)
  await open('lite&cycle&new'); await ev(raise('village')); await adv(1); await ev('__dbg.siege.S.night = 2');
  await ev('__dbg.siege.night()'); await adv(5); await ev('__dbg.spirit.place(-6.8,-5.8); __dbg.econ.S.wallet.n=0');
  await ev('__dbg.siege.crowd(8)');
  let dead = false; for (let t = 0; t < 40 && !dead; t += 0.5) { await adv(0.5); dead = !(await S()).alive; }
  ok(dead, 'удар при пустом кошельке - дух уничтожен'); await adv(2);
  const t = await ev('(()=>{const e=document.querySelector(".sp-lose");return e&&!e.hidden?e.textContent:"";})()'); ok(/Дух уничтожен/.test(t), 'экран: ' + t.slice(0, 60));
  ok(await ev('!document.querySelector(".siege-lose")||document.querySelector(".siege-lose").hidden'), 'экрана "Костёр потушен" нет');
  await shot('08-lose');
}
// ---- зум аут на весь остров (поднято всё)
async function zoom() {
  await open('lite&cycle&new'); for (const k of ['village', 'forestE', 'forestW', 'pond', 'beach', 'east']) await ev(raise(k)); await adv(1);
  await ev('__dbg.spirit.place(0.5,-3.5)'); await adv(0.5);
  await shot('09-zoom-out', `(()=>{const c=__dbg.camera,t=__dbg.controls.target;const o=c.position.clone().sub(t).setLength(84);c.position.copy(t).add(o);__dbg.controls.update();})()`);
}
// ---- сохранение: вера сохраняется, рестарт и ?new чистят
async function save() {
  await open('cycle&new&q=0&aa=0'); await adv(0.5); await ev(raise('village')); await ev('__dbg.econ.S.wallet.n = 23'); await ev('__dbg.advance(3)');
  await pg.waitForTimeout(500); await pg.reload(); await play(); await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 }).catch(() => {});
  const n = await ev('__dbg.econ.S.wallet.n').catch(() => -1); ok(n === 23, 'вера в кошельке духа сохранилась: ' + n);
  ok(await ev('!!__dbg.spirit && __dbg.spirit.state().alive'), 'дух есть после перезагрузки');
  await pg.goto(`http://localhost:${PORT}/index.html?lite&new`); await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 });
  ok((await ev('__dbg.econ.S.wallet.n')) === 0 && !(await ev('__dbg.spirit.born')), '?new - духа ещё нет, кошелёк 0 (вера первой молитвы)');
  await ev('__dbg.spirit.birth()'); await adv(0.3); ok((await ev('__dbg.econ.S.wallet.n')) === 18 && (await ev('__dbg.spirit.born')), '?new - дух родился с 18');   // тест руками 6, П1: стартовая вера 18 (spirit.js ONB_FAITH)
}
// ---- рождение (решение 05:04): двое молятся у истукана, через 4 с материя вытекает и за 1.8 с собирается в духа (бриф 26.11 08:14)
async function birth() {
  await open('lite&cycle&new&birth');
  ok(!(await ev('__dbg.spirit.born')) && (await S()).n === 0, 'на старте духа нет, кошелёк 0');
  await ev('__dbg.spirit.freeCam = true');
  await adv(4.9); await shot('00a-birth', `(()=>{const T=${JSON.stringify({ x: -1.55, z: -6.25 })},c=__dbg.camera,t=__dbg.controls.target;t.set(T.x,__dbg.height(T.x,T.z)+0.8,T.z);c.position.set(T.x-2.4,t.y+2.6,T.z+4.2);__dbg.controls.update();})()`);
  await adv(3); ok(await ev('__dbg.spirit.born'), 'дух родился'); ok((await S()).n === 18, 'в кошельке вера первой молитвы: ' + (await S()).n);   // тест руками 6, П1: 18
  await shot('00b-born'); await ev('__dbg.spirit.freeCam = false');
}
// ---- олень Древа (sacred.js): Мыс Древа, Древо днём и ночью, знак вселения со слотами, дух в олене, таран ночью,
// смертельный удар (дух выходит), олень снова у Древа после рассвета, карта, сохранение. Снимки shots/sp-deer-*.png
const camOn = (x, z, dx, h, dz, y0 = 0.6) => `(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(${x},__dbg.height(${x},${z})+${y0},${z});c.position.set(${x}+${dx},t.y+${h},${z}+${dz});__dbg.controls.update();})()`;
const SD = () => ev('__dbg.spirit.sacred.state');
async function possessAt() {
  const T = await ev('__dbg.spirit.sacred.spot'); await ev(`__dbg.spirit.place(${T.sign.x},${T.sign.z})`); await adv(0.6);
  await ev(`__dbg.econ.S.wallet.n = ${DC + 6}`); await ev('__dbg.spirit.hold(true)'); await adv(0.25 + 0.35 * DC + 0.75); await ev('__dbg.spirit.hold(false)'); await adv(1.2);
}
async function deer() {
  await open('lite&cycle&new'); for (const k of ['village', 'pond', 'sacred']) await ev(raise(k)); await adv(1);
  const T = await ev('__dbg.spirit.sacred.spot');
  ok((await SD()) === 'wild', 'олень пасётся у Древа: ' + (await SD()));
  // путь пешком: от костра до знака автопилотом по суше (бегом и шагом), сколько секунд
  await ev('__dbg.spirit.place(0.3,0.3)'); await ev(`__dbg.econ.S.wallet.n = ${DC + 6}`);
  const pl0 = await ev('__dbg.spirit.places()');
  ok(!pl0.some((p) => p.type === 'possess'), 'у костра знака вселения нет');
  // Древо днём: крупно и с высоты игры
  await ev('__dbg.spirit.place(-16.4,12.4)'); await adv(0.5); await ev('__dbg.spirit.freeCam = true');
  await shot('deer-01-tree-day', camOn(T.tree.x, T.tree.z, 4.5, 3.4, 7.5, 1.6));
  await shot('deer-01b-tree-game', camOn(T.tree.x + 1.5, T.tree.z - 1, -6.3, 12, 10.4, 0.5));
  await ev('__dbg.spirit.freeCam = false');
  // знак: "Пробел: Вселиться в оленя - DC", DC кружков (sacred-rules.js SACRED.cost); отпустил после части - кружки полны частью
  await go(T.sign.x, T.sign.z, 0.25, true, 30);
  const pl = await ev('__dbg.spirit.places()'), sg = pl.find((p) => p.type === 'possess');
  ok(sg && sg.cost === DC && sg.why === 'ok', 'у Древа знак вселения за ' + DC + ': ' + JSON.stringify(sg));
  await ev('__dbg.spirit.hold(true)'); await adv(0.25 + 0.35 * 8); await ev('__dbg.spirit.hold(false)'); await adv(0.1);
  const p1 = (await ev('__dbg.spirit.places()')).find((p) => p.type === 'possess');
  ok(p1.paid >= 7 && p1.paid < DC, 'отпустил - в кружках ' + p1.paid + ' из ' + DC);
  await ev('__dbg.spirit.freeCam = true'); await shot('deer-02-sign-slots', camOn(T.sign.x, T.sign.z, -1.2, 3.4, 5.2, 0.4)); await ev('__dbg.spirit.freeCam = false');
  // надписи над местом нет (правка Лёши 12:11, п. 2): только DC кружков; название - в отладке
  const hint = await ev('__dbg.spirit.hint()'); ok(new RegExp('Вселиться в оленя - ' + DC + '$').test(hint.text) && hint.slots === DC && !(await ev('document.querySelector(".sp-hint").textContent')), 'знак: ' + DC + ' кружков без надписи (' + hint.text + ')');
  await ev('__dbg.spirit.hold(true)'); await adv(0.25 + 0.35 * (DC - p1.paid - 0.3)); await ev('__dbg.spirit.hold(false)');
  await adv(0.7);   // тест руками 3, п. 18: покупка - после того, как последнее очко долетело в кружок, и паузы 0.3 с
  ok((await SD()) === 'merge', 'доплатил - дух вселяется: ' + (await SD()));
  await adv(0.3); await ev('__dbg.spirit.freeCam = true'); await shot('deer-03a-merge', camOn(T.sign.x, T.sign.z, 3.6, 1.5, 2.6, 0.6)); await ev('__dbg.spirit.freeCam = false');
  await adv(1); ok((await SD()) === 'ridden', 'дух в олене'); ok((await S()).n === 6, 'кошелёк ' + (DC + 6) + ' - ' + DC + ' = ' + (await S()).n);
  // ход: шаг и бег быстрее духа, выносливость SACRED.stamina
  const a = await S(); await ev(`__dbg.spirit.seek(${a.x}+20,${a.z}-6,0.1,false)`); await adv(1); const b = await S(); await ev('__dbg.spirit.stop()');
  const vw = Math.hypot(b.x - a.x, b.z - a.z); ok(vw > 0.5 && vw < 0.7, 'шаг оленя ' + vw.toFixed(2) + ' ед./с (дух 0.40)');
  await ev(`__dbg.spirit.seek(${b.x}+20,${b.z}-6,0.1,true)`); await adv(1); const c = await S(); await ev('__dbg.spirit.stop()');
  const vr = Math.hypot(c.x - b.x, c.z - b.z); ok(vr > 1.6 && vr < 1.95, 'бег оленя ' + vr.toFixed(2) + ' ед./с (олень 1.8, дух 1.5 - прогон баланса 26.11)'); ok(c.stamina <= DST && c.stamina > DST - 2, 'выносливость оленя ' + c.stamina + ' из ' + DST);
  await adv(8);
  await shot('deer-04-ridden-close', camAt(2.8, 0.45)); await shot('deer-04b-ridden-game', camAt(15, 0.62));
  // ночь: чудики гонятся за оленем; олень бегом таранит - чудик отлетает (SACRED.ram.hits: 0 - без урона, 27.11), таран ест выносливость (ram.stam)
  await ev('__dbg.siege.night()'); await adv(6);
  await ev('__dbg.spirit.place(-12.4,5.6)'); await adv(0.3);
  const ids = await ev('__dbg.siege.crowd(3)');
  await ev(`(()=>{const s=__dbg.spirit.sp,W=__dbg.siege.S.walkers;${JSON.stringify(ids)}.forEach((id,i)=>{const w=W.find(q=>q.id===id);w.free=true;w.backD=w.d;w.passed=false;w.x=s.x+2.6+i*0.5;w.z=s.z+0.5-i*0.5;});})()`);
  await adv(1.0);
  const ch = await ev(`__dbg.siege.S.walkers.filter(w=>${JSON.stringify(ids)}.includes(w.id)&&w.chasing).length`); ok(ch > 0, 'ночью чудики гонятся за оленем: ' + ch);
  let rams = 0; for (let t = 0; t < 6 && !rams; t += 0.1) { const w = await ev(`(()=>{const s=__dbg.spirit.sp;let b=null,bd=9;for(const w of __dbg.siege.S.walkers){if(!${JSON.stringify(ids)}.includes(w.id)||['dead','gone'].includes(w.state))continue;const d=Math.hypot(w.x-s.x,w.z-s.z);if(d<bd){bd=d;b=w;}}return b&&{x:b.x,z:b.z};})()`); if (!w) break; await ev(`__dbg.spirit.seek(${w.x},${w.z},0.05,true)`); await adv(0.1); rams = (await ev('__dbg.spirit.sacred.rams.length')); }
  ok(rams > 0, 'таран: ' + JSON.stringify(await ev('__dbg.spirit.sacred.rams')));
  if (!SACRED.ram.hits) { const rr = await ev('__dbg.spirit.sacred.rams'), hs = await ev(`__dbg.siege.S.walkers.filter(w=>${JSON.stringify(ids)}.includes(w.id)).map(w=>w.hits)`); ok(rr.every((r) => r[3] === 'push') && hs.every((h) => h === 0), 'таран без урона (ram.hits 0): ' + JSON.stringify(rr) + ', попаданий ' + JSON.stringify(hs)); }
  await ev('__dbg.spirit.stop()'); await adv(0.05);
  await ev('__dbg.spirit.freeCam = true'); { const s = await S(); await shot('deer-05-ram-night', camOn(s.x + 0.6, s.z, -1.2, 3.2, 5.2, 0.4)); } await ev('__dbg.spirit.freeCam = false');
  console.log('     чудики после тарана: ' + (await ev(`__dbg.siege.S.walkers.filter(w=>${JSON.stringify(ids)}.includes(w.id)).map(w=>w.state+':'+w.hits).join(',')`)));
  // смертельный удар: ночь 2, кошелёк пуст, олень стоит - чудик бьёт, олень падает и растворяется, дух выходит живым
  await ev('__dbg.siege.day()'); await adv(1); await ev('__dbg.siege.S.night = 2'); await ev('__dbg.siege.night()'); await adv(6);
  await ev('__dbg.spirit.place(-12.4,5.6); __dbg.econ.S.wallet.n = 0'); await adv(0.2);
  const ids2 = await ev('__dbg.siege.crowd(2)');
  await ev(`(()=>{const s=__dbg.spirit.sp,W=__dbg.siege.S.walkers;${JSON.stringify(ids2)}.forEach((id,i)=>{const w=W.find(q=>q.id===id);w.free=true;w.backD=w.d;w.passed=false;w.x=s.x+1.6+i*0.4;w.z=s.z-0.6;});})()`);
  let died = false; for (let t = 0; t < 20 && !died; t += 0.25) { await adv(0.25); died = (await SD()) === 'dying'; }
  ok(died, 'смертельный удар забрал олень: ' + (await SD())); ok((await S()).alive && !(await S()).out, 'дух жив');
  await adv(0.05); await ev('__dbg.spirit.freeCam = true'); { const s = await S(); await shot('deer-06-lethal', camOn(s.x, s.z, -2.2, 3.0, 4.0, 0.4)); } await ev('__dbg.spirit.freeCam = false');
  const near = await ev(`(()=>{const s=__dbg.spirit.sp;return Math.min(...__dbg.siege.S.walkers.filter(w=>${JSON.stringify(ids2)}.includes(w.id)).map(w=>Math.hypot(w.x-s.x,w.z-s.z)));})()`);
  ok(near > 1.2, 'вспышка отбросила чудиков: ближний в ' + near.toFixed(2));
  { const s = await S(); await ev(`__dbg.spirit.seek(${s.x}-8,${s.z}-3,0.1,true)`); } await adv(2); await ev('__dbg.spirit.stop()');
  ok((await S()).alive && !(await S()).out, 'дух убежал с пустым кошельком: ' + JSON.stringify(await S()));
  await ev('__dbg.siege.S.walkers.forEach(w=>{w.state="gone";})');
  ok((await SD()) === 'gone', 'олень растворился: ' + (await SD()));
  const sg2 = (await ev('__dbg.spirit.places()')).find((p) => p.type === 'possess'); ok(!sg2, 'вдали от Древа знака нет');
  await ev(`__dbg.spirit.place(${T.sign.x},${T.sign.z})`); await adv(0.6);
  const sg3 = (await ev('__dbg.spirit.places()')).find((p) => p.type === 'possess'); ok(sg3 && sg3.why !== 'ok', 'у Древа: ' + (sg3 && sg3.why));
  await ev('__dbg.siege.day()'); await adv(1.5); ok((await SD()) === 'wild', 'рассвет - олень снова у Древа: ' + (await SD()));
  // Древо ночью и карта с местом Древа
  await ev('__dbg.siege.night()'); await adv(8); await ev('__dbg.spirit.freeCam = true');
  await shot('deer-07-tree-night', camOn(T.tree.x, T.tree.z, 4.5, 3.4, 7.5, 1.6));
  await ev('__dbg.siege.day()'); await adv(2);
  for (const k of ['forestE', 'forestW', 'beach', 'east']) await ev(raise(k)); await adv(1);
  await shot('deer-08-map', camOn(0, 0.5, 0, 62, 34, 0));
  await ev('__dbg.spirit.freeCam = false');
}
// ---- олень и сохранение: дух в олене после перезагрузки - снова в олене; ?new и рестарт - олень у Древа, мыс в море
async function deersave() {
  await open('cycle&new&q=0&aa=0'); await adv(0.5); for (const k of ['village', 'pond', 'sacred']) await ev(raise(k)); await adv(1);
  await possessAt(); ok((await SD()) === 'ridden', 'дух в олене');
  await adv(3); await pg.waitForTimeout(500); await pg.reload(); await play(); await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 }).catch(() => {});
  await ev('__dbg.hold=true'); await ev('__dbg.advance(0.5)');
  ok((await SD()) === 'ridden', 'после перезагрузки дух снова в олене: ' + (await SD()));
  await ev("localStorage.setItem('island-restart', String(Date.now()))"); await pg.reload(); await play(); await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 }).catch(() => {});
  ok(!(await ev("localStorage.getItem('island-sacred-v1')")) || (await ev("JSON.parse(localStorage.getItem('island-sacred-v1')).ridden")) === false, 'рестарт стирает оленя');
  await pg.goto(`http://localhost:${PORT}/index.html?lite&new`); await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 });
  await ev('__dbg.spirit.birth()'); await ev('__dbg.advance(0.5)');
  ok((await SD()) === 'wild' && (await ev('__dbg.regions.byKey.sacred.state')) === 0, '?new - мыс в море, олень не занят');
}
// ---- большое логово (довод 26.11): знак похода на берегу у устья, дух доходит по суше и платит пробелом - отряд идёт
async function biglair() {
  await open('lite&cycle&new');
  await ev('for (const r of __dbg.regions.regs) __dbg.regions.instant(r.i)'); await adv(2);
  await ev(`(()=>{const S=__dbg.siege.S, ES=__dbg.econ.S; for (const l of S.lairs) if (!l.big) l.cleared = true;
    ES.people.filter((q) => q.kind === 'tramp' && ES.camps[q.camp] && ES.camps[q.camp].key === 'start').forEach((q) => { ES.wallet.n++; __dbg.econ.hire(q.id); });   // старт духа - двое бродяг (тест руками 2, п. 12): нанять
    const P = ES.people.filter((p) => p.kind === 'peasant').slice(0, 2); for (const p of P) { p.role = 'guard'; p.tool = 'sling'; p.work = null; } ES.wallet.n = ${RC + 4}; })()`);
  await adv(0.5);
  const L = await ev("__dbg.siege.lairsAt().find((q) => q.key === 'main')"), sg = await ev("__dbg.spirit.lairSign('main')");
  ok(!!sg && (await ev(`__dbg.spirit.land(${sg.x},${sg.z})`)), 'знак большого логова на суше: ' + JSON.stringify(sg) + ', омут ' + L.x + ',' + L.z);
  const m = (await ev("__dbg.siege.defense.mouth('main')")).at;
  ok(sg && Math.hypot(sg.x - m.x, sg.z - m.z) < 1.5, 'знак у устья (где встаёт отряд): до устья ' + (sg ? Math.hypot(sg.x - m.x, sg.z - m.z).toFixed(2) : '-'));
  const s = await go(sg.x, sg.z, 0.4, true, 120);
  const pl = (await ev('__dbg.spirit.places()')).find((q) => q.key === 'lairmain');
  ok(pl && pl.d <= pl.r, 'дух дошёл по суше до знака: дух ' + s.x + ',' + s.z + ', место ' + JSON.stringify(pl));
  const n0 = (await S()).n; await ev('__dbg.spirit.hold(true)'); await adv(0.25 + 0.35 * RC + 0.4); await ev('__dbg.spirit.hold(false)'); await adv(0.3);
  const raid = await ev('__dbg.siege.defense.D.raid && __dbg.siege.defense.D.raid.key');
  ok(raid === 'main' && (await S()).n === n0 - RC, 'пробел у знака - поход на большое логово за ' + RC + ' очков (defense-rules.js raid.cost): поход ' + raid + ', кошелёк ' + n0 + ' -> ' + (await S()).n);
  await shot('12-biglair-sign', camAt(7, 0.6));
}
// ---- два знака рядом (довод 26.11): у Водопоя дух в круге логова (1.49 из 1.7), а место башни ближе (1.31), но его круг 0.9 -
// пробел должен идти в логово (раньше уходил в место башни и не платил никуда)
async function overlap() {
  await open('lite&cycle&new');
  await ev('for (const r of __dbg.regions.regs) __dbg.regions.instant(r.i)'); await adv(2);
  await ev(`(()=>{const S=__dbg.siege.S, ES=__dbg.econ.S; for (const p of S.plots) { p.state = 'built'; p.level = 1; p.dmg = 0; }
    const l = S.lairs.find((q) => q.key === 'pond'); l.land = true; l.shown = true;
    ES.people.filter((q) => q.kind === 'tramp' && ES.camps[q.camp] && ES.camps[q.camp].key === 'start').forEach((q) => { ES.wallet.n++; __dbg.econ.hire(q.id); });   // старт духа - двое бродяг (тест руками 2, п. 12): нанять
    const P = ES.people.filter((p) => p.kind === 'peasant'); for (const p of P) { p.role = 'guard'; p.tool = 'sling'; p.work = null; } ES.wallet.n = ${RC + 6}; })()`);   // все нанятые - воины: у построенных ворот остаются по raid.keepGate (raid.allIn, тест руками 7)
  await adv(0.5); await ev('__dbg.spirit.place(-7.1, 9.2)'); await adv(0.3);
  const pl = await ev('__dbg.spirit.places()'), cur = await ev('__dbg.spirit.cur()');
  console.log('     места: ' + JSON.stringify(pl.map((q) => [q.key, q.d, q.r, q.why])));
  ok(cur && cur.key === 'lairpond', 'в круге логова и рядом с другим знаком - текущее место логово: ' + JSON.stringify(cur));
  const n0 = (await S()).n; await ev('__dbg.spirit.hold(true)'); await adv(0.25 + 0.35 * RC + 0.4); await ev('__dbg.spirit.hold(false)'); await adv(0.3);
  const raid = await ev('__dbg.siege.defense.D.raid && __dbg.siege.defense.D.raid.key');
  ok(raid === 'pond', 'пробел - поход на Водопой: ' + raid + ', кошелёк ' + n0 + ' -> ' + (await S()).n);
}
const ALL = { birth, keys, day, pay, tribute, night, lose, zoom, save, deer, deersave, biglair, overlap };
for (const s of STEPS) { try { await ALL[s](); } catch (e) { fails++; console.log('FAIL ' + s + ': ' + String(e.stack || e).slice(0, 500)); } }
console.log(logs.length ? 'ошибки страницы:\n  ' + [...new Set(logs)].slice(0, 12).join('\n  ') : 'ошибок страницы нет');
console.log(fails ? 'провалов: ' + fails : 'всё прошло');
await br.close(); srv.close();
