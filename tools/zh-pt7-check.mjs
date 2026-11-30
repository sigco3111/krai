// Тест руками 7, исполнитель Ж: проверка в браузере.
// shaman - Ж1: шаман днём бродит, по колоколу - к костру (речь, ритуал, танец всю ночь); не успел за ворота - прячется у дома,
//          перед воротами во время атаки не стоит;
// tools  - Ж2: лук куплен после колокола и ночью - берёт безработный внутри стен, путь не выходит за ворота;
// hire   - Ж2: ночью бродяга в лагере берёт брошенное духом очко; нанятый идёт за стены или ждёт утра у лагеря.
// Запуск из island-check после сборки: node tools/zh-pt7-check.mjs [shaman,tools,hire]. Снимки - shots/pt7/Ж/ (TAG - приставка). Порт 8227
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile, mkdir } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8227);
const STEPS = (process.argv[2] || 'shaman,shaman2,tools,hire').split(',');
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const OUT = root + '/shots/pt7/Ж/' + (process.env.TAG || ''); await mkdir(root + '/shots/pt7/Ж', { recursive: true });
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
const SH = `__dbg.life.folk.find((v)=>v.shaman)`;
const shState = () => ev(`(()=>{ const v=${SH}; return { alive: v.alive, x: +v.x.toFixed(2), z: +v.z.toFixed(2), r: +Math.hypot(v.x,v.z).toFixed(2), st: v.state, act: v.act, spot: v.spot && v.spot.type, tx: +v.tx.toFixed(2), tz: +v.tz.toFixed(2), hide: v.hide ? v.hide.kind : '' }; })()`);

// деревня: долина и земли вокруг подняты, плотницкая, кузня, дом, частокол, n лучников
async function village(bows = 2, q = 'lite&cycle&new', walls = 4) {
  await open(q);
  await ev(`__dbg.regions.instant(__dbg.regions.byKey.village.i)`); await adv(1.5);
  await ev(`__dbg.regions.regs.forEach((r)=>{ if (r.state===0 && !__dbg.regions.off(r)) __dbg.regions.instant(r.i); })`); await adv(1.5);
  let o = await openPlots();
  for (const t of ['carpentry', 'smithy', 'house']) { const p = o.find((q) => q.type === t && !q.outer); if (p) await ev(`__dbg.econ.build(${p.id}, '${t}')`); await adv(0.3); o = await openPlots(); }
  for (let i = 0; i < walls; i++) await ev(`__dbg.siege.build(${i}, true)`);
  await adv(0.5);
  await ev(`__dbg.econ.S.wallet.n += 40`);
  for (let i = 0; i < bows + 1; i++) await ev(`__dbg.econ.hire()`);
  await adv(3);
  for (let i = 0; i < bows; i++) { await ev(`__dbg.econ.buyAt(__dbg.econ.S.buildings.find((b)=>b.type==='smithy').id, 'bow')`); await adv(8); }
  await adv(6);
}

// Ж1: шаман
async function shaman() {
  await village(2);
  await ev(`__dbg.setTime(5, true)`);
  // большой тотем: ждём, пока встанет (стройка деревни) и придёт шаман
  for (let t = 0; t < 90 && !(await ev(`${SH}.alive`)); t += 3) await adv(3);
  let s = await shState(); console.log('     шаман: ' + JSON.stringify(s));
  ok(s.alive, 'шаман пришёл (большой тотем)');
  // днём бродит по острову: за 120 с - разные места, дальше 5 от середины
  const spots = new Set(); let far = 0, maxR = 0;
  for (let t = 0; t < 120; t += 2) { await adv(2); s = await shState(); spots.add(s.spot); maxR = Math.max(maxR, s.r); if (s.r > 6) far++; if (process.env.V) console.log('       ' + t + ' ' + JSON.stringify(s)); }
  console.log('     днём: места ' + [...spots].join(',') + ', дальше всего ' + maxR.toFixed(1) + ', за стенами ' + far + ' из 60 замеров');
  ok(maxR > 6 && spots.has('wander'), 'Ж1: днём шаман бродит по острову, выходит за стены');
  await camTop(s.x, s.z, 9); await shot('zh1-shaman-day');
  // колокол: шаман внутри стен (или идёт) - к костру; речь, потом ритуал и танец до утра
  await ev(`(()=>{ const v=${SH}; v.x=2.5; v.z=1.0; v.root.position.set(2.5, v.root.position.y, 1.0); v.state='do'; v.timer=1; })()`);
  await ev('__dbg.siege.dusk()');
  const acts = new Set(); let atFire = 0, n = 0;
  // 27.11 ревью 7: было 18 с - место у костра случайное, с дальней стороны огня шаман (медленный) идёт до 17 с: проверка мигала
  for (let t = 0; t < 30; t += 0.5) { await adv(0.5); s = await shState(); if (s.st === 'do') { acts.add(s.act); if (Math.hypot(s.x, s.z) < 2.6) atFire++; n++; } }
  console.log('     закат: дела ' + [...acts].join(',') + ', у костра ' + atFire + '/' + n);
  ok(acts.has('talk'), 'Ж1: по колоколу у костра толкает речь');
  await camTop(0, 0, 6); await shot('zh1-shaman-dusk-speech');
  await ev('__dbg.siege.night()');
  const nacts = {}; let nfire = 0; n = 0;
  for (let t = 0; t < 80; t += 1) { await adv(1); s = await shState(); if (s.st === 'do') { nacts[s.act] = (nacts[s.act] || 0) + 1; n++; if (Math.hypot(s.x, s.z) < 2.6) nfire++; } if (t === 30) { await camTop(0, 0, 6); await shot('zh1-shaman-night-ritual'); } }
  console.log('     ночь: дела ' + JSON.stringify(nacts) + ', у костра ' + nfire + '/' + n);
  ok(n > 0 && nfire / n > 0.9 && (nacts.ritual || 0) > 0 && (nacts.dance || 0) > 0, 'Ж1: ночью у костра, ритуал и танец');
  // утро: снова бродит
  await ev('__dbg.siege.day()'); await adv(30); s = await shState(); console.log('     утро: ' + JSON.stringify(s));
  // не успел: колокол застал за стенами далеко, ночь - ворота закрыты
  for (const [x, z] of [[9.5, 2.0], [-8.5, -3.0], [2.0, 9.0], [-3.0, -9.0]]) {
    await ev('__dbg.siege.day()'); await adv(1);
    await ev(`(()=>{ const v=${SH}; v.x=${x}; v.z=${z}; v.root.position.set(${x}, v.root.position.y, ${z}); v.state='do'; v.timer=50; v.spot=null; v.hide=null; v.rush=false; })()`);
    await ev('__dbg.siege.dusk()'); await adv(0.5); await ev('__dbg.siege.night()');
    let gateNear = 0, last = null; const kinds = new Set();
    for (let t = 0; t < 60; t += 1) { await adv(1); s = await shState(); kinds.add(s.hide || s.spot); last = s;
      const g = await ev(`(()=>{ const v=${SH}; return Math.min(...__dbg.econ.S.gates.map((q)=>Math.hypot(q.x-v.x,q.z-v.z))); })()`); if (t > 20 && g < 1.6) gateNear++; }
    const inside = last.r < 5.0;
    console.log(`     за стенами в (${x}, ${z}): через 60 с ${JSON.stringify(last)}, места ${[...kinds].join(',')}, у ворот ${gateNear}`);
    ok(gateNear === 0 && (inside || last.hide), `Ж1: не успел (${x}, ${z}) - ${inside ? 'дошёл за стены' : 'спрятался: ' + last.hide}, у ворот не стоит`);
    if (!inside && !globalThis.__hideShot) { globalThis.__hideShot = 1; await camTop(last.x, last.z, 7); await shot('zh1-shaman-hide'); }
  }
}

// Ж1: укрытие у домов за стенами; успевает - бежит за стены
async function shaman2() {
  await village(2);
  let o = await openPlots();
  for (let k = 0; k < 12; k++) { const p = o.find((q) => q.type && !q.outer && q.kind !== 'far'); if (!p) break; await ev(`__dbg.econ.build(${p.id}, '${p.type}')`); await adv(0.3); o = await openPlots(); }
  for (let k = 0; k < 8; k++) { await adv(1.2); o = await openPlots(); const p = o.find((q) => q.type === 'house'); if (!p) break; const r = await ev(`__dbg.econ.build(${p.id}, 'house')`); if (process.env.V) console.log('     дом на ' + p.id + ': ' + r); }
  await adv(3);
  for (let t = 0; t < 90 && !(await ev(`${SH}.alive`)); t += 3) await adv(3);
  const hs = await ev(`__dbg.life.huts.filter((h)=>Math.hypot(h.x,h.z)>5.3).map((h)=>({ x: +h.x.toFixed(2), z: +h.z.toFixed(2), door: h.door.map((k)=>+k.toFixed(2)), dr: +Math.hypot(h.door[0],h.door[1]).toFixed(2) }))`);
  console.log('     дома за стенами: ' + JSON.stringify(hs));
  for (const h of hs) {
    const x = +(h.x * 1.35).toFixed(2), z = +(h.z * 1.35).toFixed(2);
    await ev('__dbg.siege.day()'); await adv(1);
    await ev(`(()=>{ const v=${SH}; v.x=${x}; v.z=${z}; v.root.position.set(${x}, v.root.position.y, ${z}); v.root.visible=true; v.state='do'; v.act='idle'; v.timer=50; v.spot=null; v.hide=null; v.rush=false; })()`);
    await ev('__dbg.siege.dusk()'); await adv(0.5); await ev('__dbg.siege.night()');
    let s = null; for (let t = 0; t < 30; t += 1) { await adv(1); s = await shState(); }
    const vis = await ev(`${SH}.root.visible`);
    console.log(`     от (${x}, ${z}): ${JSON.stringify(s)}, виден ${vis}`);
    ok(s.hide === 'house' || s.hide === 'corner', `Ж1: у дома за стенами - укрытие ${s.hide} (${s.act})`);
    if (!globalThis.__houseShot) { globalThis.__houseShot = 1; await camTop(s.x, s.z, 7); await shot('zh1-shaman-hide-house'); }
    await ev('__dbg.siege.day()'); await adv(4); const d = await shState(); const vis2 = await ev(`${SH}.root.visible`);
    ok(!d.hide && vis2, 'Ж1: на рассвете вышел из укрытия');
  }
  // успевает: колокол застал в 2.5 от ворот - бегом за стены
  const g = await ev(`__dbg.econ.S.gates[0]`), gx = +(g.x * 1.5).toFixed(2), gz = +(g.z * 1.5).toFixed(2);
  await ev('__dbg.siege.day()'); await adv(1);
  await ev(`(()=>{ const v=${SH}; v.x=${gx}; v.z=${gz}; v.root.position.set(${gx}, v.root.position.y, ${gz}); v.state='do'; v.act='idle'; v.timer=50; v.spot=null; v.hide=null; })()`);
  await ev('__dbg.siege.dusk()'); let s = null; for (let t = 0; t < 19; t += 1) { await adv(1); s = await shState(); }
  console.log(`     от ворот (${gx}, ${gz}) на закате: ${JSON.stringify(s)}`);
  ok(s.r < 5 && !s.hide, 'Ж1: колокол застал у ворот - успел за стены');
}

// Ж2: лук после колокола - берёт безработный внутри стен; путь не за ворота
async function tools() {
  await village(0);
  for (let i = 0; i < 4; i++) await ev(`__dbg.econ.hire()`);
  await adv(25);
  for (const phase of ['dusk', 'night']) {
    await ev('__dbg.siege.day()'); await adv(4);
    await ev(`__dbg.siege.${phase}()`); await adv(phase === 'dusk' ? 3 : 6);
    // один безработный - за стенами (не успел), он ближе всех к стойке снаружи
    const b = await ev(`(()=>{ const b=__dbg.econ.S.buildings.find((q)=>q.type==='smithy'); return { id: b.id, x: b.rackPos.x, z: b.rackPos.z }; })()`);
    const outId = await ev(`(()=>{ const S=__dbg.econ.S, p=S.people.find((q)=>q.kind==='peasant' && !q.role); const a=Math.atan2(${b.z}, ${b.x}), x=Math.cos(a)*6.3, z=Math.sin(a)*6.3; p.x=x; p.z=z; const v=__dbg.econ.fig(p.id); v.x=x; v.z=z; v.root.position.set(x, v.root.position.y, z); v.via=null; p.task=null; return p.id; })()`);
    await adv(1);
    const before = await ev(`__dbg.econ.S.people.filter((p)=>p.kind==='peasant' && !p.role).map((p)=>{ const v=__dbg.econ.fig(p.id); return { id: p.id, r: +Math.hypot(v.x, v.z).toFixed(2), d: +Math.hypot(v.x-(${b.x}), v.z-(${b.z})).toFixed(2), t: p.task && p.task.type }; })`);
    await ev(`__dbg.econ.S.wallet.n += 10`);
    const r = await ev(`__dbg.econ.buyAt(${b.id}, 'bow')`);
    let who = null, got = -1, outside = 0;
    for (let t = 0; t < 25; t += 0.5) {
      await adv(0.5);
      const s = await ev(`__dbg.econ.S.people.filter((p)=>p.task && p.task.type==='fetch' || p.tool==='bow').map((p)=>{ const v=__dbg.econ.fig(p.id); return { id: p.id, r: +Math.hypot(v.x, v.z).toFixed(2), t: p.task && p.task.type, tool: p.tool }; })`);
      for (const q of s) { if (!who && q.t === 'fetch') who = q.id; if (q.id === who && q.r > 5.2) outside++; if (q.id === who && q.tool === 'bow' && got < 0) got = t; }
    }
    console.log(`     ${phase}: купить лук (${r}); безработные ${JSON.stringify(before)}; за стенами ${outId}; взял ${who} через ${got} с, шагов за стенами ${outside}`);
    ok(r === 'ok' && who !== null && who !== outId && got >= 0 && outside === 0, `Ж2 ${phase}: лук берёт безработный внутри стен (${who}), путь не за ворота`);
  }
}

// Ж2: ночной найм через брошенное очко
async function hire() {
  await village(0);
  await adv(3);
  const camps = await ev(`__dbg.econ.S.camps.filter((c)=>c.filled).map((c)=>({ id: c.id, key: c.key, x: c.x, z: c.z, n: __dbg.econ.S.people.filter((p)=>p.kind==='tramp' && p.camp===c.id && p.task && p.task.type==='camp').length, gate: +Math.min(...__dbg.econ.S.gates.map((g)=>Math.hypot(g.x-c.x,g.z-c.z))).toFixed(1) }))`);
  console.log('     лагеря: ' + JSON.stringify(camps));
  const near = camps.filter((c) => c.n > 0).sort((a, b) => a.gate - b.gate);
  for (const [phase, c, threat] of [['dusk', near[0], true], ['night', near[0], false]]) {
    if (!c) { ok(false, 'нет лагеря с бродягами'); continue; }
    await ev('__dbg.siege.day()'); await adv(3);
    await ev(`__dbg.siege.${phase}()`); await adv(threat ? 0.5 : 2);
    // чудик между лагерем и воротами (в список угроз life.js, как его заполняет siege.js)
    if (threat) await ev(`__dbg.life.setThreats([{ x: ${(c.x * 0.8).toFixed(2)}, z: ${(c.z * 0.8).toFixed(2)} }])`);
    const tr = await ev(`(()=>{ const p=__dbg.econ.S.people.find((q)=>q.kind==='tramp' && q.camp===${c.id} && q.task && q.task.type==='camp'); const v=p && __dbg.econ.fig(p.id); return p && { id: p.id, x: v.x, z: v.z }; })()`);
    if (!tr) { ok(false, 'в лагере нет бродяги'); continue; }
    await ev(`__dbg.econ.S.wallet.n = 5`);
    // очко у ног бродяги (как бросок духа)
    await ev(`(()=>{ const SG=__dbg.siege.S; SG.ground.push({ id: SG.groundId++, loot: { kind: 'faith' }, x: ${tr.x}+0.2, z: ${tr.z}+0.2, t0: 0, noPick: 0, coin: true, thrown: true }); })()`);
    let res = null;
    for (let t = 0; t < (threat ? 3 : 12); t += 0.5) { await adv(0.5); res = await ev(`(()=>{ const p=__dbg.econ.S.people.find((q)=>q.id===${tr.id}); const v=__dbg.econ.fig(p.id); return { kind: p.kind, t: p.task && p.task.type, r: +Math.hypot(v.x, v.z).toFixed(2), dc: +Math.hypot(v.x-(${c.x}), v.z-(${c.z})).toFixed(2), st: v.state, nh: !!p.newHire }; })()`); }
    console.log(`     ${phase} лагерь ${c.key} (ворота в ${c.gate}${threat ? ', чудик на пути' : ''}): ${JSON.stringify(res)}`);
    if (threat) ok(res.kind === 'peasant' && res.dc < 2.0, `Ж2 ${phase}: нанят, путь опасен - ждёт у лагеря`);
    else ok(res.kind === 'peasant' && (phase === 'night' ? res.dc < 2.0 : res.r < 5.6 || res.t === 'shelter'), `Ж2 ${phase}: нанят после колокола - ${res.r < 5.6 ? 'за стенами' : res.t === 'shelter' ? 'идёт за стены' : 'ждёт у лагеря'}`);
    if (phase === 'night' && !threat) { await camTop(tr.x, tr.z, 8); await shot('zh2-night-hire'); }
    if (phase === 'night') { await ev('__dbg.siege.day()'); await adv(2); const d = await ev(`(()=>{ const p=__dbg.econ.S.people.find((q)=>q.id===${tr.id}); return { t: p.task && p.task.type, wait: !!p.waitDawn }; })()`); console.log('     утро: ' + JSON.stringify(d)); ok(d.t !== 'hiredWait' && !d.wait, 'Ж2: утром нанятый идёт в деревню'); }
    if (threat) { await ev(`__dbg.life.setThreats([])`); await adv(1.5);   // чудик ушёл: нанятый тут же идёт за стены
      const r2 = await ev(`(()=>{ const p=__dbg.econ.S.people.find((q)=>q.id===${tr.id}); return { t: p.task && p.task.type, wait: !!p.waitDawn }; })()`);
      console.log('     чудик ушёл: ' + JSON.stringify(r2)); ok(r2.t === 'shelter' && !r2.wait, 'Ж2: путь стал безопасным - нанятый идёт за стены'); }
  }
}

for (const s of STEPS) { try { await ({ shaman, shaman2, tools, hire })[s](); } catch (e) { ok(false, s + ': ' + String(e.stack || e).slice(0, 500)); } }
if (logs.length) { console.log('ошибки страницы:'); for (const l of logs.slice(0, 8)) console.log('  ' + l); }
console.log(fails ? `упало: ${fails}` : 'всё прошло');
await br.close(); srv.close(); process.exit(fails ? 1 : 0);
