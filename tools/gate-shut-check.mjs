// 27.11 ворота (баг Лёши 14:42: "люди могут пройти насквозь закрытых ворот", "и бутафорные, и нет"): проверка в браузере.
// Деревня с частоколом на всех 4 сторонах (север и юг - ворота, восток и запад - глухая стена, WICKET_WALL), ночь, ворота
// закрыты. Каждый кадр по всем жителям (life.folk): пересёк ли шаг кольцо там, где сейчас стена или закрытые ворота -
// "прошёл насквозь" (кто, где, как: шаг, перенос анти-застревания UNSTICK_TP, прыжок).
// Сценарии: night - обычная ночь 60 с + житель изнутри идёт за стену, житель снаружи - к костру, бродяга нанят ночью;
//           repair - ворота чинят (building + repair) ночью: стены стоят, ворота встают - сквозь стену и ворота не идут;
//           tp - житель снаружи у закрытых ворот, цель внутри, 30 с: перенос анти-застревания не через частокол;
//           day - днём через открытые ворота проходят (не сломали обычный проход).
// Запуск из island-check после сборки: node tools/gate-shut-check.mjs [night,repair,tp,day]. Порт 8233 (PORT=...)
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8233), HTML = process.env.HTML || '';
const STEPS = (process.argv[2] || 'night,repair,tp,day').split(',');
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(HTML && p === '/index.html' ? HTML : join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let pg = null; const logs = []; let fails = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const ev = (s) => pg.evaluate(s);
const adv = (sec) => ev(`__dbg.advance(${sec})`);
async function open(q) {
  if (pg) await pg.close();
  pg = await br.newPage({ viewport: { width: 960, height: 600 } });
  pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 600)));
  await pg.goto(`http://localhost:${PORT}/index.html?${q}`, { timeout: 180000 });
  await pg.waitForFunction('window.__ready === true', null, { timeout: 240000 });
  await ev('__dbg.hold=true; __dbg.pause=true');
  await ev('__dbg.spirit && __dbg.spirit.birth && __dbg.spirit.birth()'); await adv(0.2);
  await ev(MON);
}
const openPlots = () => ev(`__dbg.econ.open().filter((p)=>p.land==='village').map((p)=>({ id: p.id, kind: p.kind, type: __dbg.spirit && __dbg.spirit.plotType ? __dbg.spirit.plotType(p.id) : p.kind, outer: Math.hypot(p.x,p.z) > 5 }))`);
async function village(bows = 2, hires = 4) {
  await open('lite&cycle&new');
  await ev(`__dbg.regions.instant(__dbg.regions.byKey.village.i)`); await adv(1.5);
  await ev(`__dbg.regions.regs.forEach((r)=>{ if (r.state===0 && !__dbg.regions.off(r)) __dbg.regions.instant(r.i); })`); await adv(1.5);
  let o = await openPlots();
  for (const t of ['carpentry', 'smithy', 'house', 'house']) { const p = o.find((q) => q.type === t && !q.outer) || o.find((q) => q.type === t); if (p) await ev(`__dbg.econ.build(${p.id}, '${t}')`); await adv(0.3); o = await openPlots(); }
  for (let i = 0; i < 4; i++) await ev(`__dbg.siege.build(${i}, true)`);
  await adv(0.5);
  await ev(`__dbg.econ.S.wallet.n += 60`);
  for (let i = 0; i < hires; i++) await ev(`__dbg.econ.hire()`);
  await adv(3);
  for (let i = 0; i < bows; i++) { await ev(`(()=>{ const b=__dbg.econ.S.buildings.find((b)=>b.type==='smithy'); return b && __dbg.econ.buyAt(b.id, 'bow'); })()`); await adv(6); }
  await adv(4);
  console.log('     участки: ' + JSON.stringify(await ev(`__dbg.siege.S.plots.map((p)=>p.i+':'+p.state+(p.wicket?'/глухая':'')+(p.land?'':'/вода'))`)));
}
// сторож перехода: каждый кадр - кто пересёк кольцо там, где стена (вне проёма) или закрытые ворота
const MON = `window.__gm = (() => {
  const D = __dbg, S = D.siege.S, R = D.siege.RULES.ringR, L = D.life, WW = true, TAU = Math.PI * 2;
  const wrapA = (a) => { a %= TAU; return a < 0 ? a + TAU : a; }, sg = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const plotAt = (a) => S.plots.find((p) => wrapA(a - p.a0) < wrapA(p.a1 - p.a0) || (p.a1 - p.a0 >= TAU - 1e-6));
  function cross(x0, z0, x1, z1) { const dx = x1 - x0, dz = z1 - z0, A = dx * dx + dz * dz, B = 2 * (x0 * dx + z0 * dz), C = x0 * x0 + z0 * z0 - R * R, Dd = B * B - 4 * A * C; if (A < 1e-12 || Dd <= 0) return null; const q = Math.sqrt(Dd); for (const t of [(-B - q) / (2 * A), (-B + q) / (2 * A)]) if (t >= 0 && t <= 1) return Math.atan2(z0 + dz * t, x0 + dx * t); return null; }
  const who = (v) => { const p = v.econ && v.econ.p; return p ? p.id + ' ' + (p.kind === 'tramp' ? 'бродяга' : (p.role || p.kind)) + (p.tool ? '/' + p.tool : '') + ' ' + (p.task && p.task.type) : 'v' + v.id + (v.role ? ' ' + v.role : v.shaman ? ' шаман' : ''); };
  const out = { bad: [], ok: 0, frames: 0 };
  function run(sec, extra) {
    const tp0 = L.unstuck.tp;
    for (let k = 0; k < sec * 30; k++) {
      const pre = L.folk.map((v) => [v.x, v.z, v.alive, v.state, v.via ? JSON.stringify(v.via[0] || null) : '']), tpA = L.unstuck.tp;
      D.tick(1 / 30); out.frames++;
      L.folk.forEach((v, i) => { if (!pre[i]) return; const [x0, z0, al] = pre[i]; if (!al || !v.alive) return; const a = cross(x0, z0, v.x, v.z); if (a === null) return;
        const p = plotAt(a), da = Math.abs(sg(a - p.angle)) * R, gap = p.wicket && WW ? 0 : 0.62;
        const wallUp = p.land && (p.state === 'built' || p.state === 'broken' || (p.state === 'building' && p.repair));
        const gateShut = (p.state === 'built' || (p.state === 'building' && p.repair)) && S.shut;
        const how = L.unstuck.tp > tpA ? 'перенос UNSTICK_TP' : Math.hypot(v.x - x0, v.z - z0) > 0.5 ? 'прыжок ' + Math.hypot(v.x - x0, v.z - z0).toFixed(2) : 'шаг';
        const rec = { who: who(v), plot: p.i + ':' + p.state + (p.repair ? '/починка' : '') + (p.wicket ? '/глухая' : ''), da: +da.toFixed(2), dir: Math.hypot(x0, z0) < R ? 'наружу' : 'внутрь', how, at: [+v.x.toFixed(2), +v.z.toFixed(2)], st: pre[i][3] + '>' + v.state, via: pre[i][4], shut: S.shut, nightT: +S.nightT.toFixed(1) };
        if (wallUp && da > gap) { rec.kind = 'сквозь стену'; out.bad.push(rec); }
        else if (wallUp && gateShut) { rec.kind = 'сквозь закрытые ворота'; out.bad.push(rec); }
        else { out.ok++; if (extra) extra.push(rec); }
      });
    }
    return { tp: L.unstuck.tp - tp0 };
  }
  return { run, out, who, R };
})()`;
const report = async (tag) => {
  const r = await ev(`(()=>{ const o=__gm.out; const b=o.bad.splice(0); const n=o.ok; o.ok=0; return { bad: b, ok: n }; })()`);
  console.log(`     ${tag}: проходов честных ${r.ok}, насквозь ${r.bad.length}`);
  const seen = new Map(); for (const b of r.bad) { const k = b.kind + ' | ' + b.who + ' | ' + b.plot + ' | ' + b.how; if (!seen.has(k)) seen.set(k, { ...b, n: 0 }); seen.get(k).n++; }
  for (const [k, b] of seen) console.log(`       ${b.n} x ${k} | ${b.dir} da ${b.da} at ${b.at} ${b.st} via ${b.via} nightT ${b.nightT}`);
  return r;
};
// житель экономики v идёт к точке (x, z) - как ecoGo из econ.js
const send = (pick, x, z) => ev(`(()=>{ const L=__dbg.life, v=L.folk.find(${pick}); if(!v) return null; L.ecoGo(v, ${x}, ${z}, { r: 0.02 }); return __gm.who(v); })()`);

async function night() {
  await village(2, 4);
  await ev('__dbg.siege.night()'); await adv(0.2);
  await ev(`__gm.run(${0})`);
  // до закрытия (nightT < 0) ворота открыты - колокол собирает всех: проходы через ворота честные
  const t0 = await ev(`-__dbg.siege.S.nightT`); await ev(`__gm.run(${Math.max(0, t0) + 1})`);
  await report('колокол, до закрытия ворот');
  ok(await ev('__dbg.siege.S.shut'), 'ворота закрыты');
  await ev(`__gm.run(30)`); const r1 = await report('ночь 30 с, сами по себе');
  // изнутри - за стену (восток, глухая) и за северные ворота; снаружи - к костру
  const R = await ev('__gm.R');
  const a = await send(`(v)=>v.alive&&v.eco&&Math.hypot(v.x,v.z)<${R}-0.6`, R + 2.2, 0.3);
  const b = await send(`(v)=>v.alive&&v.eco&&Math.hypot(v.x,v.z)<${R}-0.6&&v.econ&&v.econ.p&&v.econ.p.kind!=='tramp'&&__gm.who(v)!==${JSON.stringify(a || '')}`, 0.3, -(R + 2.2));
  const c = await send(`(v)=>v.alive&&v.eco&&Math.hypot(v.x,v.z)>${R}+0.6`, 0.6, 0.6);
  console.log(`     изнутри за стену: ${a}; изнутри за северные ворота: ${b}; снаружи к костру: ${c}`);
  const tp = await ev(`__gm.run(40)`); const r2 = await report('ночь 40 с, посланы через стену'); console.log('     переносов UNSTICK_TP: ' + tp.tp);
  ok(r1.bad.length + r2.bad.length === 0, 'ночью никто не прошёл сквозь стену и закрытые ворота');
}
async function repair() {
  await village(1, 3);
  await ev('__dbg.siege.night()'); await adv(0.2); const t0 = await ev(`-__dbg.siege.S.nightT`); await adv(Math.max(0, t0) + 1);
  // южные ворота (2) чинят ночью: состояние как при починке, начатой днём и не законченной к ночи
  await ev(`(()=>{ const p=__dbg.siege.S.plots[2]; p.state='building'; p.repair=true; p.t=0.5; p.need=1e6; })()`); await adv(1);
  const R = await ev('__gm.R'), g = await ev(`(()=>{ const p=__dbg.siege.S.plots[2], R=__gm.R; return [Math.cos(p.angle)*R, Math.sin(p.angle)*R, p.angle]; })()`);
  const outX = (g[0] / R * (R + 2)).toFixed(2), outZ = (g[1] / R * (R + 2)).toFixed(2);
  const a = await send(`(v)=>v.alive&&v.eco&&Math.hypot(v.x,v.z)<${R}-0.6`, outX, outZ);
  const sideA = g[2] + 0.5, b = await send(`(v)=>v.alive&&v.eco&&Math.hypot(v.x,v.z)<${R}-0.6&&__gm.who(v)!==${JSON.stringify(a || '')}`, (Math.cos(sideA) * (R + 2)).toFixed(2), (Math.sin(sideA) * (R + 2)).toFixed(2));
  console.log(`     к южным воротам наружу: ${a}; сквозь стену юга: ${b}`);
  await ev(`__gm.run(30)`); const r = await report('починка ворот ночью');
  ok(r.bad.length === 0, 'стены и встающие ворота на починке держат');
}
async function tp() {
  await village(1, 3);
  await ev('__dbg.siege.night()'); await adv(0.2); const t0 = await ev(`-__dbg.siege.S.nightT`); await adv(Math.max(0, t0) + 1);
  // житель ставится снаружи у северных ворот, цель - у костра
  const R = await ev('__gm.R');
  const who = await ev(`(()=>{ const L=__dbg.life, S=__dbg.siege.S, p=S.plots[0], v=L.folk.find((q)=>q.alive&&q.eco&&q.econ&&q.econ.p&&q.econ.p.kind!=='tramp'); const x=Math.cos(p.angle)*(${R}+0.35), z=Math.sin(p.angle)*(${R}+0.35); v.x=x; v.z=z; v.root.position.set(x, __dbg.height(x,z), z); L.ecoGo(v, 0.5, 0.5, { r: 0.02 }); return __gm.who(v); })()`);
  // и ещё один - вплотную к стене востока снаружи
  const who2 = await ev(`(()=>{ const L=__dbg.life, S=__dbg.siege.S, p=S.plots[1], v=L.folk.filter((q)=>q.alive&&q.eco&&q.econ&&q.econ.p&&q.econ.p.kind!=='tramp')[1]; if(!v) return null; const x=Math.cos(p.angle)*(${R}+0.25), z=Math.sin(p.angle)*(${R}+0.25); v.x=x; v.z=z; v.root.position.set(x, __dbg.height(x,z), z); L.ecoGo(v, -0.5, 0.5, { r: 0.02 }); return __gm.who(v); })()`);
  console.log(`     снаружи у северных ворот: ${who}; снаружи у стены востока: ${who2}`);
  const r0 = await ev(`__gm.run(35)`); const r = await report('35 с у закрытых ворот'); console.log('     переносов UNSTICK_TP: ' + r0.tp);
  ok(r.bad.length === 0, 'анти-застревание не переносит сквозь частокол');
  // где ждут: у настоящих ворот (север 0 / юг 2), не у глухой стены; утром - внутрь
  const where = (w) => ev(`(()=>{ const v=__dbg.life.folk.find((q)=>q.alive&&__gm.who(q).split(' ')[0]===${JSON.stringify(String(w).split(' ')[0])}); if(!v) return null; const S=__dbg.siege.S, a=Math.atan2(v.z,v.x); let g=0,gd=9; S.plots.forEach((p,i)=>{ const d=Math.abs(Math.atan2(Math.sin(a-p.angle),Math.cos(a-p.angle))); if(d<gd){gd=d;g=i;} }); return { st: v.state, r: +Math.hypot(v.x,v.z).toFixed(2), plot: g, wicket: !!S.plots[g].wicket, dGate: +(gd*__gm.R).toFixed(2) }; })()`);
  const w1 = await where(who), w2 = who2 && await where(who2); console.log('     ждут: ' + JSON.stringify([w1, w2]));
  ok(w1 && w1.r > (await ev('__gm.R')) && !w1.wicket && w1.dGate < 1.2 && (!w2 || (w2.r > (await ev('__gm.R')) && !w2.wicket && w2.dGate < 1.2)), 'ждут снаружи у настоящих ворот');
  await ev('__dbg.siege.day()'); await ev(`__gm.run(25)`); const rm = await report('утро 25 с');
  const m1 = await where(who), m2 = who2 && await where(who2); console.log('     утром: ' + JSON.stringify([m1, m2])); ok(rm.bad.length === 0 && rm.ok >= 2, 'утром ворота открылись - прошли через них (лучник потом снова на охоту)');
}
async function day() {
  await village(1, 3);
  await ev('__dbg.siege.day()'); await adv(1);
  const R = await ev('__gm.R');
  const a = await send(`(v)=>v.alive&&v.eco&&Math.hypot(v.x,v.z)<${R}-0.6`, 0.3, -(R + 2.5));
  console.log(`     днём изнутри за северные ворота: ${a}`);
  const ex = []; await ev(`window.__ex=[]`); await ev(`__gm.run(30, window.__ex)`);
  const r = await report('день 30 с'); const n = await ev(`window.__ex.length`);
  ok(r.bad.length === 0 && n > 0, `днём через открытые ворота ходят (${n} проходов), сквозь стену - нет`);
}
// обычная игра: часы идут сами (закат, колокол, ночь с чудиками, рассвет), ночей CYC; каждые 30 с - отчёт
async function cycle() {
  await village(2, 5);
  await ev('__dbg.setTime(140, true)');
  const N = +(process.env.CYC || 1), all = [];
  for (let t = 0; t < N * 270; t += 30) { await ev(`__gm.run(30)`); const ph = await ev(`({ d: Math.round(__dbg.dayT), night: __dbg.siege.S.isNight, shut: __dbg.siege.S.shut, plots: __dbg.siege.S.plots.map((p)=>p.state[0]+(p.repair?'r':'')).join('') })`); const r = await report(`t ${t + 30} (сутки ${ph.d}, ${ph.night ? 'ночь' : 'день'}${ph.shut ? ', закрыто' : ''}, участки ${ph.plots})`); all.push(...r.bad); }
  console.log('     переносов UNSTICK_TP всего: ' + (await ev('__dbg.life.unstuck.tp')));
  ok(all.length === 0, `сутки x${N}: никто не прошёл сквозь стену и закрытые ворота`);
}
for (const s of STEPS) { try { console.log('== ' + s); await ({ night, repair, tp, day, cycle })[s](); } catch (e) { ok(false, s + ': ' + String(e.stack || e).slice(0, 500)); } }
if (logs.length) { console.log('ошибки страницы:'); for (const l of logs.slice(0, 8)) console.log('  ' + l); }
console.log(fails ? `упало: ${fails}` : 'всё прошло');
await br.close(); srv.close(); process.exit(fails ? 1 : 0);
