// Проверка и снимки брифа 26.11 08:14 (направление "Дух"): ступени зума (близко 12 - предел колеса, игра 15, карта 78 - весь
// остров), подсветка мест (тусклые; дух в круге оплаты - ярче; платит - ещё ярче; ночью), появление духа (4 + 1.8 с) с музыкой.
// Правки Лёши 12:11 (шаги ui, sound): кружки без надписей, значки кузни и стоек, плашка без знаков, размытие по высоте, нет круга
// на карте; звон дани, звуки духа и функции звуков для других модулей, музыка слышна вблизи.
// Запуск из папки island-check после сборки: node tools/spirit-ui-check.mjs [шаги через запятую: zoom,focus,night,own,birth,ui,sound]
// Снимки - shots/su-*.png. Порт 8213 (PORT=... - другой).
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8213);
const STEPS = (process.argv[2] || 'zoom,focus,night,own,birth,ui,sound').split(',');
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const OUT = root + '/shots/su-';
let pg = null; const logs = []; let fails = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
async function open(q, born = true) {
  if (pg) await pg.close();
  pg = await br.newPage({ viewport: { width: 1280, height: 800 } });
  pg.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) logs.push(m.text().slice(0, 300)); }); pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 600)));
  await pg.goto(`http://localhost:${PORT}/index.html?${q}`);
  await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 });
  await ev('__dbg.hold=true; __dbg.ui.blur=0.35');
  if (born) { await ev('__dbg.spirit.birth()'); await adv(0.2); }
}
const ev = (s) => pg.evaluate(s);
const adv = (sec) => ev(`__dbg.advance(${sec})`);
async function shot(name, js) { if (js) await ev(js); await ev('__dbg.pause=false'); await pg.waitForTimeout(700); await pg.screenshot({ path: OUT + name + '.png' }); await ev('__dbg.pause=true'); console.log('shot su-' + name); }
const S = () => ev('__dbg.spirit.state()');
const camD = () => ev('__dbg.camera.position.distanceTo(__dbg.controls.target)');
const raise = (k) => `__dbg.regions.instant(__dbg.regions.byKey['${k}'].i)`;
// дойти автопилотом до точки
async function go(x, z, r = 0.3, run = false, max = 60) { await ev(`__dbg.spirit.seek(${x},${z},${r},${run})`); for (let t = 0; t < max; t += 0.5) { await adv(0.5); const s = await S(); if (Math.hypot(s.x - x, s.z - z) <= r + 0.05) break; } await ev('__dbg.spirit.stop()'); return S(); }
// камера своим ходом (follow): несколько секунд кадров
const settle = (sec = 2) => ev(`__dbg.spirit.settle(${sec})`);
// чудики в 5 ед. от духа - вправо, вверх и вниз по экрану (угроза на расстоянии погони)
async function threats() {
  const ids = await ev('__dbg.siege.crowd(3)');
  await ev(`(()=>{const s=__dbg.spirit.sp,c=__dbg.camera,t=__dbg.controls.target,W=__dbg.siege.S.walkers;let fx=t.x-c.position.x,fz=t.z-c.position.z;const l=Math.hypot(fx,fz);fx/=l;fz/=l;
    const dirs=[[-fz,fx],[fx,fz],[-fx,-fz]];${JSON.stringify(ids)}.forEach((id,i)=>{const w=W.find(q=>q.id===id);if(!w)return;w.free=true;w.backD=w.d;w.passed=false;w.x=s.x+dirs[i][0]*5;w.z=s.z+dirs[i][1]*5;});})()`);
  return ids;
}
// какая доля точек в 6 ед. от духа (16 направлений) в кадре, без полос интерфейса сверху (60) и снизу (90)
const inFrame = (R = 6) => ev(`(()=>{const s=__dbg.spirit.sp,V=__dbg.camera.position.constructor,y=Math.max(__dbg.height(s.x,s.z),0)+0.3;let n=0;const out=[];for(let i=0;i<16;i++){const a=i/16*Math.PI*2,v=new V(s.x+Math.cos(a)*${R},y,s.z+Math.sin(a)*${R}).project(__dbg.camera),px=(v.x+1)/2*innerWidth,py=(1-v.y)/2*innerHeight;if(px>=0&&px<=innerWidth&&py>=60&&py<=innerHeight-90)n++;}return n/16;})()`);

// ---- зум: три ступени клавишами, колесо не ближе 12; снимки днём и ночью
async function zoom() {
  await open('lite&cycle&new'); for (const k of ['village', 'forestW', 'forestE', 'pond', 'beach', 'east']) await ev(raise(k)); await adv(1);
  await ev('__dbg.spirit.place(-7.2,-5.2)'); await settle(3);
  const d0 = await camD(); ok(Math.abs(d0 - 15) < 0.3, 'по умолчанию ступень "игра": ' + d0.toFixed(1));
  await ev('__dbg.pause=false');
  await pg.keyboard.press('Equal'); await settle(2); const d1 = await camD(); ok(Math.abs(d1 - 12) < 0.3, 'плюс - ступень "близко": ' + d1.toFixed(1));
  await pg.mouse.move(640, 400); for (let i = 0; i < 12; i++) { await pg.mouse.wheel(0, -400); await settle(0.1); } await settle(1);
  const d2 = await camD(); ok(d2 >= 11.9, 'колесо ближе 12 не пускает: ' + d2.toFixed(2));
  await pg.keyboard.press('Equal'); await settle(1); ok((await camD()) >= 11.9, 'плюс на "близко" - стоит: ' + (await camD()).toFixed(2));
  await ev('__dbg.pause=true');
  const polar = () => ev('(()=>{const o=__dbg.camera.position.clone().sub(__dbg.controls.target);return Math.acos(o.y/o.length());})()');
  console.log('     близко: угол от вертикали ' + (await polar()).toFixed(2) + ', в кадре точек в 6 ед.: ' + (await inFrame(6)).toFixed(2) + ', в 4 ед.: ' + (await inFrame(4)).toFixed(2));
  await shot('zoom-1-near-day');
  await pg.keyboard.press('Minus'); await settle(2); await ev('__dbg.pause=true');
  ok(Math.abs((await camD()) - 15) < 0.3, 'минус - снова "игра": ' + (await camD()).toFixed(1));
  console.log('     игра: угол ' + (await polar()).toFixed(2) + ', в кадре точек в 6 ед.: ' + (await inFrame(6)).toFixed(2) + ', в 4 ед.: ' + (await inFrame(4)).toFixed(2));
  await shot('zoom-2-game-day');
  await ev('__dbg.pause=false'); await pg.keyboard.press('Minus'); await settle(4); await ev('__dbg.pause=true');
  const d3 = await camD(), t = await ev('__dbg.controls.target'); ok(Math.abs(d3 - 78) < 0.5, 'минус - "карта": ' + d3.toFixed(1));
  ok(Math.hypot(t.x, t.z - 2.2) < 1.5, 'на карте точка обзора - середина острова: ' + t.x.toFixed(1) + ',' + t.z.toFixed(1));
  const edges = await ev(`(()=>{const V=__dbg.camera.position.constructor;const P=[[-22.6,-0.2],[22.6,-0.2],[0,-15.4],[0,15.0],[-18.2,13.2],[17.7,-3]];return P.map(([x,z])=>{const v=new V(x,0.3,z).project(__dbg.camera);return [(v.x+1)/2*innerWidth,(1-v.y)/2*innerHeight].map(Math.round);});})()`);
  ok(edges.every(([x, y]) => x > 0 && x < 1280 && y > 50 && y < 800 - 70), 'края суши в кадре карты: ' + JSON.stringify(edges));
  await shot('zoom-3-map-day');
  // ночь: те же ступени, чудики в 6 ед.
  await ev('__dbg.siege.night()'); await adv(6); await ev('__dbg.spirit.place(-7.2,-5.2)');
  await ev('__dbg.spirit.zoom(-1)'); await settle(3); await ev('__dbg.spirit.zoom(-1)'); await settle(3);
  ok(Math.abs((await camD()) - 12) < 0.3, 'ночь, "близко": ' + (await camD()).toFixed(1));
  await threats(); await adv(0.05); await shot('zoom-4-near-night');
  await ev('__dbg.spirit.zoom(1)'); await settle(2); await shot('zoom-5-game-night');
  await ev('__dbg.spirit.zoom(1)'); await settle(3); await shot('zoom-6-map-night');
}
// ---- подсветка: кружок лесопилки (3 очка) - дух далеко, в круге оплаты, платит; уровни кружков и свет
async function focus() {
  await open('lite&cycle&new'); await ev(raise('village')); await ev(raise('forestW')); await adv(1);
  const saw = await ev('(()=>{const i=__dbg.econ.plots.findIndex(p=>p.kind==="sawmill"&&p.land==="forestW");return __dbg.econ.plots[i];})()');
  const ri = await ev(`__dbg.siege.rings().list.findIndex(p=>Math.hypot(p.x-(${saw.x}),p.z-(${saw.z}))<0.6)`);
  await go(saw.x + 2.6, saw.z + 0.8, 0.2, true); await settle(1.5);
  const lv0 = await ev('__dbg.siege.ringLevels()'), f0 = await ev('__dbg.spirit.focus()');
  ok(!f0.key && lv0[ri] > 0 && lv0[ri] <= 0.23, 'дух далеко: кружок лесопилки тусклый ' + lv0[ri] + ', текущего места нет');
  ok(Math.max(...lv0) <= 0.23, 'все кружки тусклые: наибольший ' + Math.max(...lv0));
  await ev('__dbg.spirit.zoom(-1)'); await settle(2); await shot('focus-1-far');
  await go(saw.x + 0.3, saw.z + 0.2, 0.2, false); await settle(0.6);
  const lv1 = await ev('__dbg.siege.ringLevels()'), f1 = await ev('__dbg.spirit.focus()');
  ok(f1.key && f1.key.startsWith('plot') && f1.lvl === 1 && lv1[ri] >= 0.7, 'дух в круге оплаты: кружок ' + lv1[ri] + ', свет ' + f1.glow + ', ' + JSON.stringify(f1.key));
  ok(lv1.filter((v, i) => i !== ri).every((v) => v <= 0.23), 'остальные кружки тусклые');
  await shot('focus-2-near');
  await ev('__dbg.spirit.hold(true)'); await adv(0.5);
  const lv2 = await ev('__dbg.siege.ringLevels()'), f2 = await ev('__dbg.spirit.focus()');
  ok(f2.lvl === 2 && lv2[ri] >= 0.99 && f2.glow > f1.glow, 'платит: кружок ' + lv2[ri] + ', свет ' + f2.glow + ' > ' + f1.glow);
  await shot('focus-3-pay');
  await adv(0.6); await ev('__dbg.spirit.hold(false)'); await adv(0.3);
  ok(await ev('__dbg.econ.S.buildings.some(b=>b.type==="sawmill")'), 'лесопилка заказана - оплата не сломана');
  // два места рядом: подсвечено одно - ближнее
  const f3 = await ev('__dbg.spirit.focus()'); console.log('     после покупки: ' + JSON.stringify(f3));
}
// ---- ночью: тусклые тише, текущее заметно (знак Древа - свой свет; вселение ночью можно)
async function night() {
  await open('lite&cycle&new'); for (const k of ['village', 'pond', 'sacred', 'forestW']) await ev(raise(k)); await adv(1);
  await ev('__dbg.siege.night()'); await adv(8);
  const T = await ev('__dbg.spirit.sacred.spot');
  await ev(`__dbg.spirit.place(${T.sign.x}+2.6,${T.sign.z}+1)`); await adv(0.3); await settle(1.5); await shot('night-1-far');
  await ev(`__dbg.spirit.place(${T.sign.x}+0.2,${T.sign.z}+0.1)`); await adv(0.3); await settle(0.8);
  const f = await ev('__dbg.spirit.focus()'); ok(f.key === 'sacredPossess' && f.lvl === 1, 'ночью у знака Древа - текущее место: ' + JSON.stringify(f));
  await shot('night-2-near');
  await ev('__dbg.econ.S.wallet.n = 26'); await ev('__dbg.spirit.hold(true)'); await adv(1.2); ok((await ev('__dbg.spirit.focus()')).lvl === 2, 'ночью платит'); await shot('night-3-pay'); await ev('__dbg.spirit.hold(false)');
  // кружок деревни ночью: тусклый 0.14
  const lv = await ev('__dbg.siege.ringLevels()'); ok(Math.max(...lv) <= 0.15, 'ночью кружки тише: наибольший ' + Math.max(...lv));
}
// ---- свои тусклые знаки (берег подъёма, стойки, логова): видны, текущий - ярче
async function own() {
  await open('lite&cycle&new'); await ev(raise('village')); await ev(raise('forestW')); await adv(1.5); await ev('__dbg.econ.S.wallet.n = 30');
  const sh = await ev('__dbg.spirit.shore().shoal');   // дальняя земля: 4 очка - оплата идёт заметное время
  { const l = Math.hypot(sh.x, sh.z); await ev(`__dbg.spirit.place(${sh.x - sh.x / l * 2.6},${sh.z - sh.z / l * 2.6})`); }   // на 2.6 к середине острова - по суше await adv(0.6); await settle(1.5);
  const f0 = await ev('__dbg.spirit.focus()'); ok(f0.own.includes('landshoal'), 'тусклый знак у берега Отмели: ' + JSON.stringify(f0.own));
  await shot('own-1-land-far');
  await ev(`__dbg.spirit.place(${sh.x},${sh.z})`); await adv(0.3); await settle(0.8);
  const f1 = await ev('__dbg.spirit.focus()'); ok(f1.key === 'landshoal' && f1.lvl === 1, 'у берега - текущее место: ' + JSON.stringify(f1)); await shot('own-2-land-near');
  await ev('__dbg.spirit.hold(true)'); await adv(0.5); ok((await ev('__dbg.spirit.focus()')).lvl === 2, 'платит у берега'); await shot('own-3-land-pay'); await adv(1); await ev('__dbg.spirit.hold(false)');
}
// ---- появление: 4 с молитвы + 1.8 с сборки; музыка рождения один раз; без звука - молчит
async function birth() {
  for (const snd of [true, false]) {
    await open('lite&cycle&new&birth', false); await ev('__dbg.pause=true');
    await ev(`__dbg.life.audio.setOn(${snd})`);
    const p0 = await ev('__dbg.spirit.prayT');   // страница шла своим ходом, пока грузилась: молитва уже идёт p0 с
    let tPray = -1, tBorn = -1, live = 0;
    for (let t = 0; t < 10; t += 0.1) { await adv(0.1); if (tPray < 0 && (await ev('__dbg.spirit.music'))) { tPray = p0 + t; live = await ev('__dbg.life.audio._dbg.live'); } if (await ev('__dbg.spirit.born')) { tBorn = p0 + t; break; } }
    const m = await ev('__dbg.spirit.music');
    if (snd) { ok(Math.abs(tPray - 4) < 0.2 && Math.abs(tBorn - 5.8) < 0.2, `появление: материя с ${tPray.toFixed(1)} с молитвы, дух с ${tBorn.toFixed(1)} с (ждали 4 и 5.8)`); ok(m === 1 && live > 20, 'музыка рождения звучит: голосов ' + live); await shot('birth-2-born'); }
    else ok(m === -1 && live === 0, 'звук выключен - музыки нет: флаг ' + m + ', голосов ' + live);
  }
  // сборка крупно: материя летит от истукана (0.9 с из 1.8)
  await open('lite&cycle&new&birth', false); await ev('__dbg.pause=true'); await ev('__dbg.spirit.freeCam = true');
  for (let t = 0; t < 10 && !(await ev('__dbg.spirit.music')); t += 0.1) await adv(0.1);
  await adv(0.9); await shot('birth-1-forming', `(()=>{const s=__dbg.spirit.sp,c=__dbg.camera,t=__dbg.controls.target;t.set(s.x-0.3,__dbg.height(s.x,s.z)+0.8,s.z-0.4);c.position.set(t.x-2.6,t.y+3.0,t.z+4.6);__dbg.controls.update();})()`);
}
// ---- правки 12:11: кружки без надписей, значки, плашка знаков, размытие, круг на карте
async function ui() {
  await open('lite&cycle&new'); await ev(raise('village')); await adv(1);
  // кузня с двумя стойками (лук, копьё) и плотницкая - готовы
  const ids = await ev(`(()=>{const P=__dbg.econ.plots,i=P.findIndex((p,k)=>__dbg.spirit.plotType(k)==='smithy'),j=P.findIndex((p,k)=>__dbg.spirit.plotType(k)==='carpentry');return [__dbg.econ.build(i,'smithy'),__dbg.econ.build(j,'carpentry')];})()`);
  await adv(1); await ev('__dbg.econ.S.wallet.n = 30');
  const rk = await ev(`(()=>{const b=__dbg.econ.S.buildings.find(q=>q.id===${ids[0]});return b&&b.rackPos&&{x:b.rackPos.x,z:b.rackPos.z,rot:b.rot||0,tools:__dbg.econ.rackTools?__dbg.econ.rackTools(b):null};})()`);
  ok(!!rk, 'у кузни есть стойка: ' + JSON.stringify(rk));
  await ev(`__dbg.spirit.place(${rk.x}+3,${rk.z}+2)`); await adv(0.8); await settle(1.5);
  const h0 = await ev('__dbg.spirit.hint()'); ok(!h0.icons.some((q) => q.startsWith('bow*') || q.startsWith('spear*')) && h0.icons.includes('anvil') && h0.icons.includes('bow') && h0.icons.includes('spear'), 'вдали от стоек: значки наковальни, лука, копья тусклые ' + JSON.stringify(h0));
  await shot('ui-1-icons-far');
  const racks = (await ev('__dbg.spirit.places(true)')).filter((q) => q.key.startsWith('rack' + ids[0]));
  console.log('     стойки кузни: ' + JSON.stringify(racks.map((q) => [q.key, q.x, q.z, q.why, q.cost])));
  const r0 = racks.find((q) => q.why === 'ok') || racks[0];
  if (r0) { await ev(`__dbg.spirit.place(${r0.x},${r0.z}+0.15)`); await adv(0.6); await settle(0.8);
    const h1 = await ev('__dbg.spirit.hint()'), t1 = await ev('document.querySelector(".sp-hint").textContent');
    ok(h1.slots === r0.cost && !t1 && h1.icons.some((q) => q.endsWith('*')), `у стойки: ${h1.slots} пустых кружков, текста нет, значок ярче: ` + JSON.stringify(h1));
    await shot('ui-2-rack-near'); }
  // плашка знаков под полуциферблатом скрыта
  await ev('__dbg.siege.S.drawn = __dbg.siege.S.night + 1; for (const l of __dbg.siege.S.lairs) l.sign = true'); await adv(0.5);
  const pt = await ev('(()=>{const e=document.querySelector(".hud.siege");return {hidden:e.hidden,text:e.textContent};})()');
  ok(!/^(Знаки|Месть):/.test(pt.text) || pt.hidden, 'плашка знаков скрыта: ' + JSON.stringify(pt));
  // размытие: близко 20%, игра, карта 100%
  const bl = []; for (const d of [-1, 1, 1]) { await ev(`__dbg.spirit.zoom(${d})`); await settle(4); bl.push([+(await camD()).toFixed(1), +(await ev('__dbg.blurK')).toFixed(2)]); }
  ok(bl[0][1] === 0.2 && bl[2][1] === 1 && bl[1][1] > 0.2 && bl[1][1] < 0.3, 'размытие по высоте [расстояние, сила]: ' + JSON.stringify(bl));
  const ring = await ev('(()=>{let n=0;__dbg.scene.traverse(o=>{if(o.isMesh&&o.geometry&&o.geometry.type==="RingGeometry"&&o.visible&&o.scale.x>1.5)n++;});return n;})()');
  ok(ring === 0, 'на карте круга вокруг духа нет: видимых больших колец ' + ring);
  await shot('ui-3-map');
}
// ---- звуки: звон дани, удар, потеря очков, гибель, вселение; функции для других модулей; эмбиент слышен вблизи
async function sound() {
  await open('lite&cycle&new'); await ev(raise('village')); await ev(raise('forestW')); await adv(1);
  await ev('__dbg.pause=false; __dbg.life.audio.setOn(true)'); await pg.waitForTimeout(4000);   // пространственным звукам нужен кадр со слушателем (frame)
  const A = '__dbg.life.audio';
  const names = ['coin', 'spiritHit', 'coinsLost', 'spiritOut', 'spiritDeath', 'possess', 'chudikGrowl', 'chudikAttack', 'chudikHurt', 'chudikDeath', 'construct', 'forge', 'bowShot', 'spearThrust'];
  // голоса до и после - в одном вызове (иначе за время между вызовами старые голоса кончаются); пространственные - у духа в кадре
  const res = []; for (const n of names) res.push(n + ':' + (await ev(`(()=>{const s=__dbg.spirit.sp,d=${A}._dbg,l0=d.live;d.raw('${n}', s.x, s.z, 3);return ${A}._dbg.live-l0;})()`)));
  ok(res.every((q) => +q.split(':')[1] > 0), 'звуки звучат (голосов добавилось): ' + res.join(' '));
  // дань: очки летят в духа - звон на каждое
  const c0 = await ev('__dbg.spirit.coins'); await ev('(()=>{const s=__dbg.spirit.sp;for(let i=0;i<4;i++)__dbg.siege.S.ground.push({id:__dbg.siege.S.groundId++,loot:{kind:"faith"},x:s.x+0.3+i*0.1,z:s.z,t0:0,coin:true});})()');
  await adv(1.5); ok((await ev('__dbg.spirit.coins')) - c0 === 4, 'звон на каждое очко: ' + ((await ev('__dbg.spirit.coins')) - c0) + ' из 4');
  // эмбиент на ступени "игра" слышен: громкость слоя музыки
  await settle(2); await pg.waitForTimeout(1500); const amb = await ev(`${A}._dbg.amb.gain.value`);
  ok(amb > 0.25, 'эмбиент на расстоянии ' + (await camD()).toFixed(0) + ': громкость слоя ' + amb.toFixed(2) + ' (было около 0.01)');
}
const ALL = { zoom, focus, night, own, birth, ui, sound };
for (const s of STEPS) { try { await ALL[s](); } catch (e) { fails++; console.log('FAIL ' + s + ': ' + String(e.stack || e).slice(0, 500)); } }
console.log(logs.length ? 'ошибки страницы:\n  ' + [...new Set(logs)].slice(0, 12).join('\n  ') : 'ошибок страницы нет');
console.log(fails ? 'провалов: ' + fails : 'всё прошло');
await br.close(); srv.close();
