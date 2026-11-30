// Тест руками 6, исполнитель Ж: проверка в браузере.
// hunt  - Ж1/Ж4: два лучника за день - сколько зайцев каждый, куда несут (дом, алтарь), снимки;
// stuck - Ж6: ночью бег к воротам от каждой постройки - никто не застрял;
// rush  - Ж5: свободный инструмент на стойке - ближайший безработный бежит сразу;
// tramp - Ж7: выбитый житель идёт к лагерю грустной походкой.
// Запуск из island-check после сборки: node tools/zh-pt6-check.mjs [hunt,stuck,rush,tramp]. Снимки - shots/pt6/Ж/. Порт 8226 (PORT=...)
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8226);
const STEPS = (process.argv[2] || 'hunt,stuck,rush,tramp').split(',');
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const OUT = root + '/shots/pt6/Ж/' + (process.env.TAG || '');
let pg = null; const logs = []; let fails = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const ev = (s) => pg.evaluate(s);
const adv = (sec) => ev(`__dbg.advance(${sec})`);
async function open(q) {
  if (pg) await pg.close();
  pg = await br.newPage({ viewport: { width: 1280, height: 800 } });
  pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 600)));
  await pg.goto(`http://localhost:${PORT}/${process.env.PAGE || 'index.html'}?${q}`);
  await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 });
  await ev('__dbg.hold=true; __dbg.ui.blur=0.35; __dbg.pause=true');
  await ev('__dbg.spirit && __dbg.spirit.birth()'); await adv(0.2);
}
async function shot(name) { await ev('__dbg.pause=false'); await pg.waitForTimeout(700); await pg.screenshot({ path: OUT + name + '.png' }); await ev('__dbg.pause=true'); console.log('shot ' + name); }
const camTop = (x = 0, z = 0, d = 17) => ev(`(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(${x},0.5,${z});c.position.set(${x}-${d}*0.25,${d}*0.9,${z}+${d}*0.45);__dbg.controls.update();})()`);
const openPlots = () => ev(`__dbg.econ.open().filter((p)=>p.land==='village').map((p)=>({ id: p.id, kind: p.kind, type: __dbg.spirit.plotType(p.id), outer: Math.hypot(p.x,p.z) > 5 }))`);

// деревня: долина и земли вокруг подняты, плотницкая, кузня, дом, частокол, n лучников
async function village(bows = 2, q = 'lite&cycle&new') {
  await open(q);
  await ev(`__dbg.regions.instant(__dbg.regions.byKey.village.i)`); await adv(1.5);
  await ev(`__dbg.regions.regs.forEach((r)=>{ if (r.state===0 && !__dbg.regions.off(r)) __dbg.regions.instant(r.i); })`); await adv(1.5);
  let o = await openPlots();
  for (const t of ['carpentry', 'smithy', 'house']) { const p = o.find((q) => q.type === t && !q.outer); if (p) await ev(`__dbg.econ.build(${p.id}, '${t}')`); await adv(0.3); o = await openPlots(); }
  for (let i = 0; i < 4; i++) await ev(`__dbg.siege.build(${i}, true)`);
  await adv(0.5);
  await ev(`__dbg.econ.S.wallet.n += 40`);
  for (let i = 0; i < bows + 1; i++) await ev(`__dbg.econ.hire()`);
  await adv(3);
  for (let i = 0; i < bows; i++) { await ev(`__dbg.econ.buyAt(__dbg.econ.S.buildings.find((b)=>b.type==='smithy').id, 'bow')`); await adv(8); }
  await adv(6);
}

async function hunt() {
  await village(2);
  await ev(`__dbg.setTime(2, true)`); await adv(0.5);
  await ev(`(()=>{ const S=__dbg.econ.S; window.__hk={}; window.__trail=[]; const push=S.events.push.bind(S.events); S.events.push=(...a)=>{ for (const e of a) { if (e.type==='hare' && !e.deer) window.__hk[e.p]=(window.__hk[e.p]||0)+1; if (e.type==='altar' || e.type==='homeDrop' || e.type==='faith') window.__trail.push(e.type+':'+(e.p||'')+':'+(e.n||'')); } return push(...a); }; })()`);
  const bowIds = await ev(`__dbg.econ.S.people.filter((p)=>p.tool==='bow').map((p)=>p.id)`);
  console.log('     лучники: ' + bowIds.join(', ') + '; зайцев сейчас: ' + (await ev('__dbg.econ.S.hares.length')) + ', нор: ' + (await ev('__dbg.econ.meadows.length')));
  const tasks = {}; let shotN = 0;
  for (let t = 0; t < 145; t += 5) {
    await adv(5);
    const s = await ev(`__dbg.econ.S.people.filter((p)=>p.tool==='bow').map((p)=>p.id+':'+(p.task&&p.task.type)+':'+p.bag+(p.carry?':'+p.carry.kind:''))`);
    for (const x of s) { const [id, tk, bag] = x.split(':'); (tasks[id] || (tasks[id] = new Set())).add(tk); if (t < 120 && tk === 'watch' && +bag > 0) globalThis.__gateEarly = id + '@' + t + 's сумка ' + bag; }
    if (process.env.V) console.log('     ' + t + 's ' + s.join(' ') + ' зайцев ' + (await ev('__dbg.econ.S.hares.length')));
    if (process.env.V > 1) console.log('       ' + (await ev(`(()=>{const S=__dbg.econ.S, f=(v)=>v.toFixed(1); return S.people.filter((p)=>p.tool==='bow').map((p)=>{ const v=__dbg.econ.fig(p.id); return p.id+' rule@'+f(p.x)+','+f(p.z)+' fig@'+(v?f(v.x)+','+f(v.z)+' '+v.state:'-')+' goal@'+(p.goal?f(p.goal.x)+','+f(p.goal.z):'-')+' arr='+p.arrived+' hares:'+S.hares.map((h)=>f(Math.hypot(h.x-p.x,h.z-p.z))+(h.by?'*':'')).join('/'); }).join(' | ')+' H:'+S.hares.map((h)=>f(h.x)+','+f(h.z)).join(' ');})()`)));
    if (shotN === 0 && t >= 40) { const p = await ev(`(()=>{const p=__dbg.econ.S.people.find((p)=>p.tool==='bow'); return {x:p.x,z:p.z};})()`); await camTop(p.x, p.z, 10); await shot('zh1-archer-day'); shotN++; }
  }
  const hk = await ev('window.__hk'), trail = await ev('window.__trail');
  console.log('     зайцев за день: ' + JSON.stringify(hk) + '; дела: ' + JSON.stringify(Object.fromEntries(Object.entries(tasks).map(([k, v]) => [k, [...v].join(',')]))));
  console.log('     сдача: ' + trail.slice(0, 20).join(' ') + '; анти-застревание: ' + JSON.stringify(await ev('__dbg.life.unstuck || null')));
  for (const id of bowIds) ok((hk[id] || 0) >= 2, `лучник ${id}: зайцев за день ${hk[id] || 0} (цель 2-4)`);
  ok(!globalThis.__gateEarly, 'Ж3: днём (до вечернего ухода) у ворот с сумкой никто не стоит' + (globalThis.__gateEarly ? ': ' + globalThis.__gateEarly : ''));
  return { hk, trail, bowIds };
}

async function boxes() {
  await village(0);
  const b = await ev(`__dbg.life.obstacles.filter((o)=>Math.hypot(o.x,o.z)<5.2).map((o)=>o.box ? 'box c='+o.box.cx.toFixed(2)+','+o.box.cz.toFixed(2)+' h='+o.box.hx.toFixed(2)+'x'+o.box.hz.toFixed(2)+' rot='+Math.atan2(o.box.s,o.box.c).toFixed(2) : 'circ '+o.x.toFixed(2)+','+o.z.toFixed(2)+' r='+o.r.toFixed(2))`);
  for (const l of b) console.log('     ' + l);
  console.log('     постройки: ' + JSON.stringify(await ev(`__dbg.econ.S.buildings.map((b)=>b.type+'@'+b.x.toFixed(1)+','+b.z.toFixed(1))`)));
  await camTop(1.5, -2, 8); await shot('zh6-village-boxes');
}

// Ж6: ночью бегом к воротам и постам от каждой постройки (по 4 стороны); все дошли, сторож застревания - сколько раз
async function stuck() {
  await village(4);
  let o = await openPlots();
  for (let k = 0; k < 12; k++) { const p = o.find((q) => q.type && !q.outer && q.kind !== 'far'); if (!p) break; await ev(`__dbg.econ.build(${p.id}, '${p.type}')`); await adv(0.3); o = await openPlots(); }
  for (let k = 0; k < 4; k++) { const p = o.find((q) => q.type === 'house' && q.outer); if (!p) break; await ev(`__dbg.econ.build(${p.id}, 'house')`); await adv(0.3); o = await openPlots(); }
  await adv(3);
  const blds = await ev(`__dbg.econ.S.buildings.filter((b)=>b.state==='done' && b.type!=='tent').map((b)=>({ id: b.id, type: b.type, x: b.x, z: b.z }))`);
  const boxes = await ev(`__dbg.life.obstacles.filter((o)=>o.box).map((o)=>({ x: o.box.cx, z: o.box.cz, hx: o.box.hx, hz: o.box.hz, c: o.box.c, s: o.box.s }))`);
  const guards = await ev(`__dbg.econ.S.people.filter((p)=>p.tool==='bow').map((p)=>p.id)`);
  console.log('     постройки: ' + blds.map((b) => b.type).join(', ') + '; лучники: ' + guards.join(', '));
  const u0 = await ev('JSON.stringify(__dbg.life.unstuck || null)'); let bad = 0, tot = 0, worst = 0;
  for (const b of blds) {
    const bx = boxes.reduce((m, q) => (Math.hypot(q.x - b.x, q.z - b.z) < Math.hypot(m.x - b.x, m.z - b.z) ? q : m), boxes[0]);
    // 4 точки у граней снаружи, в осях постройки
    const pts = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, c]) => { const lx = a * (bx.hx + 0.3), lz = c * (bx.hz + 0.3); return [bx.x + lx * bx.c + lz * bx.s, bx.z - lx * bx.s + lz * bx.c]; });
    await ev('__dbg.siege.day()'); await adv(0.5);
    await ev(`(()=>{ const S=__dbg.econ.S, P=${JSON.stringify(pts)}, G=${JSON.stringify(guards)}; G.forEach((id,i)=>{ const p=S.people.find((q)=>q.id===id); const [x,z]=P[i%4]; p.x=x; p.z=z; p.task=null; p.goal=null; p.arrived=true; const v=__dbg.econ.fig(id); if (v) { v.x=x; v.z=z; v.root.position.set(x, v.root.position.y, z); v.via=null; } }); })()`);
    await adv(0.2); await ev('__dbg.siege.night()');
    let res = null;
    for (let t = 0; t < 30; t += 1) { await adv(1); res = await ev(`__dbg.econ.S.people.filter((p)=>${JSON.stringify(guards)}.includes(p.id)).map((p)=>{ const v=__dbg.econ.fig(p.id); return { id: p.id, t: p.task && p.task.type, arr: !!p.arrived, d: p.goal && v ? +Math.hypot(v.x-p.goal.x, v.z-p.goal.z).toFixed(2) : -1, x: v && +v.x.toFixed(2), z: v && +v.z.toFixed(2) }; })`); if (res.every((r) => r.arr)) { worst = Math.max(worst, t + 1); break; } }
    const nb = res.filter((r) => !r.arr); tot += res.length; bad += nb.length;
    if (nb.length && !globalThis.__stuckShot) { globalThis.__stuckShot = 1; await camTop(nb[0].x, nb[0].z, 6); await shot('zh6-stuck-at-night'); }
    console.log(`     ${b.type}#${b.id}: ${nb.length ? 'НЕ ДОШЛИ ' + JSON.stringify(nb) : 'все дошли'}`);
  }
  console.log('     сторож застревания: было ' + u0 + ', стало ' + JSON.stringify(await ev('__dbg.life.unstuck || null')) + '; дольше всех бежали ' + worst + ' с');
  ok(bad === 0, `ночью от всех построек к постам дошли ${tot - bad} из ${tot}`);
  await camTop(0, 0, 14); await shot('zh6-night-posts');
}

async function trace() {
  await village(1);
  const [x, z] = (process.env.AT || '3.12,-0.68').split(',').map(Number);
  const id = await ev(`__dbg.econ.S.people.find((p)=>p.tool==='bow').id`);
  await ev(`(()=>{ const S=__dbg.econ.S; const p=S.people.find((q)=>q.id===${id}); p.x=${x}; p.z=${z}; p.task=null; p.goal=null; p.arrived=true; const v=__dbg.econ.fig(${id}); v.x=${x}; v.z=${z}; v.via=null; })()`);
  await adv(0.1); await ev('__dbg.siege.night()');
  for (let t = 0; t < 14; t += 0.25) { await adv(0.25); console.log('     ' + t.toFixed(2) + ' ' + (await ev(`(()=>{ const p=__dbg.econ.S.people.find((q)=>q.id===${id}), v=__dbg.econ.fig(${id}); return v.x.toFixed(2)+','+v.z.toFixed(2)+' '+v.state+' side='+v.side+' obS='+v.obS+' via='+JSON.stringify(v.via&&v.via.map((q)=>q.map((k)=>+k.toFixed(2))))+' goal='+(p.goal&&p.goal.x.toFixed(2)+','+p.goal.z.toFixed(2))+' '+p.task.type+' u='+JSON.stringify([(__dbg.life.unstuck||{}).side,(__dbg.life.unstuck||{}).back,(__dbg.life.unstuck||{}).tp]); })()`))); if (Math.abs(t - 5) < 0.01) { await camTop(1.5, -2.2, 6); await shot('zh6-trace-5s'); } }
}

// Ж5: инструмент на стойке - ближайший безработный сразу идёт за ним (за сколько секунд тронулся, тот ли)
async function rush() {
  await village(0);
  for (let i = 0; i < 4; i++) await ev(`__dbg.econ.hire()`);
  await adv(25);
  const res = [];
  for (const [rack, tool, phase] of [['smithy', 'bow', 'day'], ['carpentry', 'hammer', 'day'], ['smithy', 'bow', 'dusk'], ['smithy', 'spear', 'night']]) {
    await ev(`__dbg.siege.${phase}()`); await adv(phase === 'day' ? 8 : 3);
    const b = await ev(`(()=>{ const b=__dbg.econ.S.buildings.find((q)=>q.type==='${rack}'); return { id: b.id, x: b.rackPos.x, z: b.rackPos.z }; })()`);
    const before = await ev(`__dbg.econ.S.people.filter((p)=>p.kind==='peasant' && !p.role).map((p)=>{ const v=__dbg.econ.fig(p.id); return { id: p.id, t: p.task && p.task.type, d: +Math.hypot(v.x-(${b.x}), v.z-(${b.z})).toFixed(2), st: v.state }; })`);
    if (!before.length) { ok(false, 'нет безработных'); continue; }
    const near = before.reduce((m, q) => (q.d < m.d ? q : m), before[0]);
    await ev(`__dbg.econ.S.wallet.n += 10`);
    const r = await ev(`__dbg.econ.buyAt(${b.id}, '${tool}')`);
    let moved = -1, who = null;
    for (let t = 0; t < 4; t += 1 / 15) {
      await adv(1 / 15);
      const s = await ev(`__dbg.econ.S.people.filter((p)=>p.task && p.task.type==='fetch').map((p)=>{ const v=__dbg.econ.fig(p.id); return { id: p.id, d: +Math.hypot(v.x-(${b.x}), v.z-(${b.z})).toFixed(2), td: +Math.hypot(v.tx-(${b.x}), v.tz-(${b.z})).toFixed(2), st: v.state, via: v.via && v.via.length }; })`);
      if (process.env.V) console.log('       ' + t.toFixed(2) + ' ' + JSON.stringify(s));
      if (s.length) { who = s[0].id; if (s[0].st === 'walk' && s[0].td < 1.2) { moved = +t.toFixed(2); break; } }
    }
    res.push(`${phase} ${rack}/${tool} (${r}): ближайший ${near.id} (${near.d}, ${near.t}/${near.st}), пошёл ${who} через ${moved} с`);
    ok(r !== 'ok' || (who === near.id && moved >= 0 && moved <= 0.7), `Ж5 ${phase} ${tool}: пошёл ближайший сразу (${who} / ${near.id}, ${moved} с)`);
    await adv(15);
  }
  for (const l of res) console.log('     ' + l);
}

// Ж4 (решение 09:24): полная сумка - обход без выстрелов, у ворот не ждёт; дух подошёл - сумка в кошелёк
async function bag() {
  await village(1);
  await ev(`__dbg.setTime(10, true)`); await adv(0.5);
  const id = await ev(`(()=>{ const p=__dbg.econ.S.people.find((q)=>q.tool==='bow'); p.bag=5; p.task=null; return p.id; })()`);
  await ev(`(()=>{ const S=__dbg.econ.S; window.__hk2=0; const push=S.events.push.bind(S.events); S.events.push=(...a)=>{ for (const e of a) if (e.type==='hare' && e.p===${id}) window.__hk2++; return push(...a); }; })()`);
  const tk = new Set();
  for (let t = 0; t < 30; t += 1) { await adv(1); tk.add(await ev(`__dbg.econ.S.people.find((q)=>q.id===${id}).task.type`)); }
  console.log('     полная сумка, 30 с: дела ' + [...tk].join(',') + ', выстрелов ' + (await ev('window.__hk2')));
  ok(!tk.has('watch') && tk.has('patrol') && (await ev('window.__hk2')) === 0, 'полная сумка: ходит в обход, не стреляет, у ворот не ждёт');
  await ev('__dbg.spirit.sp.wallet.n = 5'); const w0 = await ev('__dbg.spirit.sp.wallet.n');
  const v = await ev(`(()=>{ const v=__dbg.econ.fig(${id}); return { x: v.x, z: v.z }; })()`);
  await camTop(v.x, v.z, 7);
  // дух идёт рядом с охотником в 1.2
  let shotDone = false;
  for (let t = 0; t < 6; t += 0.1) { await ev(`(()=>{ const v=__dbg.econ.fig(${id}), sp=__dbg.spirit.sp; sp.x=v.x+1.2; sp.z=v.z; })()`); await adv(0.1); if (!shotDone && t > 0.6) { const q = await ev(`(()=>{ const v=__dbg.econ.fig(${id}); return { x: v.x, z: v.z }; })()`); await camTop(q.x, q.z, 6); await ev(`(()=>{ const v=__dbg.econ.fig(${id}), sp=__dbg.spirit.sp; sp.x=v.x+1.2; sp.z=v.z; })()`); await shot('zh4-spirit-takes-bag'); shotDone = true; } }
  const r = await ev(`({ bag: __dbg.econ.S.people.find((q)=>q.id===${id}).bag, w: __dbg.spirit.sp.wallet.n })`);
  console.log('     дух рядом 6 с: сумка ' + r.bag + ', кошелёк ' + w0 + ' -> ' + r.w);
  ok(r.bag === 0 && r.w - w0 === 5, 'дух подошёл (1.2) - сумка 5 в кошелёк');
}

// Ж7: выбитый (2 удара по шагам Б2) бредёт к лагерю: sad_walk, медленно, иногда встаёт; по пути можно нанять
async function tramp() {
  await village(2);
  await ev(`__dbg.setTime(20, true)`); await adv(3);
  const id = await ev(`__dbg.econ.S.people.find((q)=>q.tool==='bow').id`);
  await ev(`(()=>{ const p=__dbg.econ.S.people.find((q)=>q.id===${id}); p.bag=2; })()`);
  const r1 = await ev(`JSON.stringify(__dbg.econ.knock(${id}))`), r2 = await ev(`JSON.stringify(__dbg.econ.knock(${id}))`);
  const st = await ev(`(()=>{ const p=__dbg.econ.S.people.find((q)=>q.id===${id}); const c=__dbg.econ.S.camps[p.camp]; return { kind: p.kind, task: p.task && p.task.type, sad: p.task && p.task.sad, speed: p.goal && p.goal.speed, camp: c && c.key, slot: p.slot, d: c && +Math.hypot(c.x-p.x, c.z-p.z).toFixed(1) }; })()`);
  console.log('     удары: ' + r1 + ', ' + r2 + '; потом ' + JSON.stringify(st));
  ok(st.kind === 'tramp' && st.task === 'camp' && st.sad, 'после 2-го удара - бродяга, идёт в лагерь грустно');
  const clips = new Set(); let stops = 0, prev = '', t0 = null, moved = 0, last = null;
  for (let t = 0; t < 40; t += 0.25) {
    await adv(0.25);
    const q = await ev(`(()=>{ const p=__dbg.econ.S.people.find((q)=>q.id===${id}); const v=__dbg.econ.fig(${id}); return { clip: v && v.rig && v.rig.name, st: v && v.state, arr: p && p.arrived, x: v.x, z: v.z, kind: p && p.kind }; })()`);
    if (q.clip) clips.add(q.clip); if (prev === 'walk' && q.st === 'do' && !q.arr) stops++; prev = q.st;
    if (last && q.st === 'walk') moved += Math.hypot(q.x - last.x, q.z - last.z); last = q;
    if (t > 3 && t0 === null && q.st === 'walk') { t0 = 1; await ev(`(()=>{ const sp=__dbg.spirit.sp; sp.x=${q.x}+0.9; sp.z=${q.z}+0.9; })()`); await camTop(q.x, q.z, 3); await shot('zh7-sad-walk'); }
    if (q.arr) { console.log('     дошёл за ' + t.toFixed(1) + ' с'); break; }
  }
  console.log('     клипы: ' + [...clips].join(',') + '; остановок ' + stops);
  ok(clips.has('sad_walk'), 'идёт клипом sad_walk');
  // второй выбитый: нанять по пути
  const id2 = await ev(`__dbg.econ.S.people.find((q)=>q.tool==='bow').id`);
  await ev(`__dbg.econ.knock(${id2})`); await ev(`__dbg.econ.knock(${id2})`); await adv(3);
  await ev('__dbg.econ.S.wallet.n += 5');
  const h = await ev(`__dbg.econ.hire(${id2})`);
  const k2 = await ev(`__dbg.econ.S.people.find((q)=>q.id===${id2}).kind`);
  ok(h === 'ok' && k2 === 'peasant', 'по пути в лагерь его можно нанять: ' + h + ' ' + k2);
}

async function showcase() {
  await open('showcase'); await adv(3);
  await shot('showcase'); ok(!logs.length, 'витрина ?showcase открылась без ошибок');
}

for (const s of STEPS) { try { await ({ hunt, boxes, stuck, trace, rush, bag, tramp, showcase })[s](); } catch (e) { ok(false, s + ': ' + String(e.stack || e).slice(0, 500)); } }
if (logs.length) { console.log('ошибки страницы:'); for (const l of logs.slice(0, 8)) console.log('  ' + l); }
console.log(fails ? `упало: ${fails}` : 'всё прошло');
await br.close(); srv.close(); process.exit(fails ? 1 : 0);
