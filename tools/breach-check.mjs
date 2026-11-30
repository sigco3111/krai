// 27.11 кольцо (отзыв игрока 18:00: "стену построил, ворота закрылись, но черти как-то внутрь деревни проникли"): проверка в
// браузере. Деревня со всем кольцом (ворота севера и юга разных уровней, глухие стены востока и запада), ночи 3-8 со всеми
// логовами, дух бегает снаружи и внутри, олень таранит у стены, отряд возвращается ночью. Каждый кадр по всем чудикам: кто
// оказался внутри кольца (LAY.ring1.R) - через какой участок, в каком он был состоянии, какое было у чудика состояние и почему.
// Классы входа: hole - участок не построен или строится (законно); broken - проём сломанных ворот (законно);
// day - ворота днём открыты; BAD - сквозь целую стену, закрытые ворота, глухую стену, чинящиеся ворота.
// node tools/breach-check.mjs [tag] [nights,ram,repair,build,raid]   (SRC=... - другая папка исходников; PORT=...)
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { readFileSync } from 'node:fs'; import { extname, join } from 'node:path';
const root = '/home/claude/island-check', SRC = process.env.SRC || root + '/game/src', TAG = process.argv[2] || 'after';
const LIST = (process.argv[3] || 'nights,ram,repair,build,raid').split(',');
const NIGHTS = (process.env.NIGHTS || '3,4,5,6,7,8').split(',').map(Number);
const req = createRequire(root + '/game/package.json'); const { build } = req('esbuild');
const req2 = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = req2('playwright');
const res = await build({ entryPoints: [SRC + '/main.js'], bundle: true, format: 'iife', minify: false, target: 'es2020', write: false, logLevel: 'error', nodePaths: [root + '/game/node_modules'], define: { 'import.meta.url': 'document.baseURI' }, loader: { '.glb': 'base64', '.jpg': 'base64' } });
const js = res.outputFiles[0].text.replaceAll('</script', '<\\/script');
const html = readFileSync(SRC + '/index.html', 'utf8'); const i0 = html.indexOf('<script>requestAnimationFrame'), j0 = html.indexOf('</script>', i0) + 9;
const page = html.slice(0, i0) + '<script>window.__boot=function(){' + js + '};requestAnimationFrame(function(){setTimeout(window.__boot,40);});</script>' + html.slice(j0);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const PORT = +(process.env.PORT || 8291);
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); if (p === '/index.html' || p === '/') { rs.writeHead(200, { 'content-type': 'text/html' }); rs.end(page); return; } const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end('no'); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let pg = null; const logs = [];
const ev = (s) => pg.evaluate(s);
const adv = async (sec) => { for (let t = 0; t < sec - 1e-6; t += 2) await ev(`__dbg.advance(${Math.min(2, sec - t)})`); };
const run = async (sec, opt = '{}') => { for (let t = 0; t < sec - 1e-6; t += 2) await ev(`__bm.run(${Math.min(2, sec - t)}, ${opt})`); };

// сторож: каждый кадр - кто из чудиков оказался внутри кольца и как
const MON = `window.__bm = (() => {
  const D = __dbg, S = D.siege.S, R = D.siege.RULES.ringR, TAU = Math.PI * 2;
  const wrapA = (a) => { a %= TAU; return a < 0 ? a + TAU : a; }, sg = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const plotAt = (a) => S.plots.find((p) => wrapA(a - p.a0) < wrapA(p.a1 - p.a0));
  function cross(x0, z0, x1, z1) { const dx = x1 - x0, dz = z1 - z0, A = dx * dx + dz * dz, B = 2 * (x0 * dx + z0 * dz), C = x0 * x0 + z0 * z0 - R * R, Dd = B * B - 4 * A * C; if (A < 1e-12 || Dd <= 0) return null; const q = Math.sqrt(Dd); for (const t of [(-B - q) / (2 * A), (-B + q) / (2 * A)]) if (t >= 0 && t <= 1) return Math.atan2(z0 + dz * t, x0 + dx * t); return null; }
  const evs = []; const push0 = S.events.push.bind(S.events); S.events.push = (...a) => { for (const e of a) { evs.push(e); if (e.type === 'wall' && e.moved) window.__wallMoved = (window.__wallMoved || 0) + 1; if (e.type === 'reroute') window.__rr = (window.__rr || 0) + 1; } return push0(...a); };
  const out = { recs: [], inside: 0, frames: 0, insideNoPass: 0, bang: 0, maxIn: 0 };
  const sacred = () => D.spirit && D.spirit.sacred;
  function snap() { const m = new Map(); for (const w of S.walkers) if (w.state !== 'gone') m.set(w.id, { x: w.x, z: w.z, st: w.state, free: w.free, passed: w.passed, d: w.d, chasing: !!w.chasing, lure: w.lureG || 0, tgt: w.tgt && w.tgt.kind, loot: w.loot && w.loot.kind, side: w.side, lane: w.lane, lair: w.lair }); return m; }
  function cls(p, da, shut) {
    if (!p || !p.land || p.state === 'none') return 'hole:none';
    if (p.state === 'building' && !p.repair) return 'hole:building';
    if (p.state === 'building' && p.repair) return 'BAD:repair';
    if (p.wicket) return 'BAD:wicket-' + p.state;
    if (da > 0.62) return 'BAD:wall-' + p.state;
    if (p.state === 'broken') return 'broken';
    return shut ? 'BAD:gate-shut' : 'day:gate-open';
  }
  function run(sec, o) {
    for (let k = 0; k < sec * 30; k++) {
      const pre = snap(), rams0 = sacred() ? sacred().rams.length : 0, phase = D.econ.S.phase; evs.length = 0;
      if (o && o.each) o.each(k);
      D.tick(1 / 30); out.frames++;
      const ramIds = sacred() ? sacred().rams.slice(rams0).map((r) => r[2]) : [];
      let nin = 0;
      for (const w of S.walkers) {
        if (w.state === 'gone') continue;
        const r1 = Math.hypot(w.x, w.z), p0 = pre.get(w.id);
        if (r1 < R && !['dead', 'burn', 'sink', 'dive'].includes(w.state)) { nin++; if (!w.passed) out.insideNoPass++; }
        if (!p0) { if (r1 < R) out.recs.push({ id: w.id, cls: 'BAD:spawn-inside', st: w.state, at: [+w.x.toFixed(2), +w.z.toFixed(2)], lair: w.lair }); continue; }
        const r0 = Math.hypot(p0.x, p0.z); if (!(r0 >= R && r1 < R)) continue;
        const a = cross(p0.x, p0.z, w.x, w.z); const p = plotAt(a === null ? Math.atan2(w.z, w.x) : a), da = p ? Math.abs(sg((a === null ? Math.atan2(w.z, w.x) : a) - p.angle)) * R : -1;
        const my = evs.filter((e) => e.id === w.id).map((e) => e.type + (e.state ? ':' + e.state : '')).join(',');
        out.recs.push({ id: w.id, cls: cls(p, da, S.shut), plot: p && (p.i + ':' + p.state + (p.repair ? '/rep' : '') + (p.wicket ? '/blind' : '') + ' lv' + p.level), da: +da.toFixed(2), shut: S.shut, night: S.night, isNight: S.isNight, nightT: +S.nightT.toFixed(1), dawnT: +S.dawnT.toFixed(1), phase,
          st: p0.st + '>' + w.state, free: p0.free + '>' + w.free, passed: p0.passed + '>' + w.passed, chasing: p0.chasing, lure: p0.lure, tgt: p0.tgt, loot: p0.loot, jump: +Math.hypot(w.x - p0.x, w.z - p0.z).toFixed(3), ram: ramIds.includes(w.id), ev: my, lane: w.lane, side: w.side, lair: w.lair, at: [+w.x.toFixed(2), +w.z.toFixed(2)] });
      }
      out.inside += nin; out.maxIn = Math.max(out.maxIn, nin);
    }
  }
  return { run, out, R };
})()`;

async function open() {
  if (pg) await pg.close();
  pg = await br.newPage({ viewport: { width: 960, height: 600 } });
  pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 600)));
  await pg.addInitScript(() => { try { localStorage.clear(); } catch (e) {} });
  await pg.goto(`http://localhost:${PORT}/index.html?lite&cycle&new`, { timeout: 180000 }); await pg.waitForFunction('window.__ready === true', null, { timeout: 240000 });
  await ev('__dbg.hold=true; __dbg.pause=true');
  await ev('__dbg.spirit && __dbg.spirit.birth()'); await adv(0.2); await ev('if(__dbg.spirit) __dbg.spirit.freeCam=true');
  await ev(`__dbg.regions.instant(__dbg.regions.byKey.village.i)`); await adv(1.5);
  await ev(`__dbg.regions.regs.forEach((r)=>{ if (r.state===0 && !__dbg.regions.off(r)) __dbg.regions.instant(r.i); })`); await adv(1.5);
  const openPlots = () => ev(`__dbg.econ.open().filter((p)=>p.land==='village').map((p)=>({ id: p.id, kind: p.kind, type: __dbg.spirit.plotType(p.id), outer: Math.hypot(p.x,p.z) > 5 }))`);
  let o = await openPlots();
  for (const t of ['carpentry', 'smithy', 'house', 'house']) { const p = o.find((q) => q.type === t && !q.outer) || o.find((q) => q.type === t); if (p) await ev(`__dbg.econ.build(${p.id}, '${t}')`); await adv(0.3); o = await openPlots(); }
  for (let i = 0; i < 4; i++) await ev(`__dbg.siege.build(${i}, true)`);
  // ворота разных уровней: север 2, юг 3 (каменная половина кольца)
  await ev(`(()=>{ const P=__dbg.siege.S.plots; P[0].level=2; P[2].level=3; })()`); await adv(2);
  await ev(`__dbg.econ.S.wallet.n += 200`);
  for (let k = 0; k < 30; k++) { await ev(`__dbg.econ.hire()`); await adv(2); if (await ev(`__dbg.econ.S.people.filter(p=>p.kind==='peasant').length`) >= 12) break; }
  await adv(6);
  await ev(`(()=>{ const P=__dbg.econ.S.people.filter(p=>p.kind==='peasant'); const G=P.filter(p=>p.role==='guard'&&p.tool); const F=P.filter(p=>!p.role).slice(0,Math.max(0,6-G.length)); F.forEach((p,i)=>{ p.role='guard'; p.tool=i%3===2?'spear':'bow'; p.task=null; }); })()`);
  await ev(MON);
  console.log('     участки: ' + JSON.stringify(await ev(`__dbg.siege.S.plots.map((p)=>p.i+':'+p.state+' lv'+p.level+(p.wicket?'/глухая':'')+(p.land?'':'/вода'))`)));
}
// ночь N со всеми логовами: часы на конец заката, жребий - все
async function nightOf(N) {
  await ev(`(()=>{ const S=__dbg.siege.S; S.walkers.forEach(w=>{ w.state='gone'; }); S.ground.length=0; S.night=${N - 1}; S.lost=false; S.drawn=0; })()`);
  await ev(`__dbg.setTime(140, true)`); await adv(0.2);
  await ev(`__dbg.siege.draw(__dbg.siege.S.lairs.filter(l=>!l.cleared).map(l=>l.key))`);
  await ev(`__dbg.setTime(163, true)`);
}
// дух бегает по кругу точек: снаружи у стены, внутри у стены, у костра
const ROAM = (run) => `{ each: (k) => { if (k % 150) return; const R=__bm.R, s=__dbg.spirit; const i=Math.floor(k/150)+(window.__rk=(window.__rk||0)+1); const a=i*1.7; const rr=[R+1.2, R-1.0, 1.5, R+0.6, R-0.5][i%5]; s.seek(Math.cos(a)*rr, Math.sin(a)*rr, 0.3, ${run}); } }`;
const report = async (tag) => {
  const o = await ev(`(()=>{ const o=__bm.out; const r={ recs:o.recs.splice(0), inside:o.inside, frames:o.frames, insideNoPass:o.insideNoPass, maxIn:o.maxIn }; o.inside=0; o.frames=0; o.insideNoPass=0; o.maxIn=0; return r; })()`);
  const by = {}; for (const r of o.recs) by[r.cls] = (by[r.cls] || 0) + 1;
  const bad = o.recs.filter((r) => r.cls.startsWith('BAD') || r.cls.startsWith('day'));
  console.log(`  ${tag}: входов ${o.recs.length} ${JSON.stringify(by)}; чудико-кадров внутри ${o.inside} (без passed ${o.insideNoPass}), max сразу ${o.maxIn}`);
  const seen = new Map(); for (const r of bad) { const k = r.cls + ' | ' + r.st + ' | ' + r.plot + ' | free ' + r.free + ' passed ' + r.passed + (r.ram ? ' | RAM' : '') + (r.chasing ? ' | chase' : '') + (r.lure ? ' | lure' : ''); if (!seen.has(k)) seen.set(k, { ...r, n: 0 }); seen.get(k).n++; }
  for (const [k, r] of seen) console.log(`     ${r.n} x ${k} | da ${r.da} jump ${r.jump} shut ${r.shut} night ${r.night} nightT ${r.nightT} dawnT ${r.dawnT} ${r.phase} ev[${r.ev}] tgt ${r.tgt} lane ${r.lane} side ${r.side} at ${r.at}`);
  return { tag, by, bad: bad.length, n: o.recs.length };
};
const results = [];
for (const sc of LIST) {
  await open();
  if (sc === 'nights') {
    for (const N of NIGHTS) {
      await nightOf(N);
      await run(130, ROAM(false));   // закат, ночь 100 с и рассвет 20 с
      results.push(await report(`ночь ${N} (дух ходит)`));
    }
  } else if (sc === 'ram') {
    // олень: дух в олене бегает вдоль стены снаружи (у ворот, где колотят) и внутри
    await ev(`(()=>{ const s=__dbg.spirit, d=s.sacred.d; d.state='ridden'; d.t=0; s.sp.stamina=99; })()`);
    for (const N of [4, 6]) {
      await nightOf(N);
      await run(130, `{ each: (k) => { const s=__dbg.spirit; s.sp.stamina=Math.max(s.sp.stamina, 5); if (k % 45) return; const R=__bm.R, S=__dbg.siege.S; const w=S.walkers.find(w=>['bang','in','out'].includes(w.state)&&Math.hypot(w.x,w.z)<R+1.5&&Math.hypot(w.x,w.z)>R); if (w) { const a=Math.atan2(w.z,w.x)+0.25*((k/45)%2?1:-1), rr=R+0.35; s.seek(Math.cos(a)*rr, Math.sin(a)*rr, 0.1, true); } else { const a=k*0.01, rr=R+0.5; s.seek(Math.cos(a)*rr, Math.sin(a)*rr, 0.1, true); } } }`);
      results.push(await report(`ночь ${N}, олень таранит у стены (таранов ${await ev('__dbg.spirit.sacred.rams.length')}, стен-откатов ${await ev('window.__wallMoved||0')})`));
    }
  } else if (sc === 'repair') {
    // ворота севера чинят ночью (починка не кончилась к ночи) - как их видно: стены стоят, ворота встают
    await nightOf(5);
    await ev(`(()=>{ const p=__dbg.siege.S.plots[0]; p.state='building'; p.repair=true; p.t=0; p.need=1e6; p.ordered=false; p.dmg=0; })()`);
    await run(130, ROAM(false));
    results.push(await report('ночь 5, северные ворота на починке'));
  } else if (sc === 'build') {
    // глухую стену востока заложили на закате - строится ночью и готова на 35-й секунде (чудики прямой дороги уже вышли)
    await nightOf(5);
    await ev(`(()=>{ const p=__dbg.siege.S.plots[1]; p.state='building'; p.repair=false; p.t=0; p.need=1e6; p.ordered=false; })()`);
    await run(130, `{ each: () => { window.__bk=(window.__bk||0)+1; if (window.__bk !== 1050) return; const p=__dbg.siege.S.plots[1]; p.state='built'; p.level=Math.max(1,p.level); p.dmg=0; const Q=__dbg.econ.S.queue, j=Q.findIndex(q=>q.key==='gate1'); if (j>=0) Q.splice(j,1); } }`);
    console.log('     восток: ' + JSON.stringify(await ev(`(()=>{ const p=__dbg.siege.S.plots[1]; return p.state+' dmg '+p.dmg.toFixed(1)+' bang '+__dbg.siege.S.walkers.filter(w=>w.state==='bang'&&__dbg.siege.S.walkers&&(w.side===1)).length; })()`)) + ' обходов ' + await ev('window.__rr||0'));
    results.push(await report('ночь 5, восточная стена строится'));
  } else if (sc === 'raid') {
    // поход под вечер: отряд бьёт логово ночью и возвращается к своим воротам (letIn)
    for (const key of ['beach', 'forestW']) {
      await nightOf(5);
      await ev(`__dbg.setTime(120, true)`);
      await ev(`(()=>{ const l=__dbg.siege.S.lairs.find(l=>l.key==='${key}'); if(l){ l.shown=true; l.cleared=false; } __dbg.econ.S.wallet.n += 20; })()`);
      console.log('     поход ' + key + ': ' + await ev(`__dbg.siege.defense.raid('${key}')`));
      await run(60);
      await ev(`__dbg.siege.draw(__dbg.siege.S.lairs.filter(l=>!l.cleared).map(l=>l.key))`);
      await run(150);
      results.push(await report(`поход ${key}, возврат ночью`));
      await ev(`__dbg.siege.S.lairs.forEach(l=>{ l.cleared=false; })`);
    }
  }
}
console.log('ИТОГ ' + JSON.stringify(results));
console.log('logs', JSON.stringify(logs.slice(0, 8)));
await br.close(); srv.close(); process.exit(0);
