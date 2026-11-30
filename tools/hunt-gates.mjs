// 27.11 охота: кто из лучников у каких ворот стоял ночью, через какие ворота вышел днём и где охотился.
// Сборка в память из SRC (по умолчанию game/src; до правки - SRC=/home/claude/hunt-backup/src), свой порт.
// node tools/hunt-gates.mjs [tag] [lands=all|village]  -> shots/hunt/<tag>-*.png и сводка в консоль
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile, mkdir, writeFile } from 'node:fs/promises'; import { readFileSync } from 'node:fs'; import { extname, join } from 'node:path';
const root = '/home/claude/island-check', SRC = process.env.SRC || root + '/game/src', TAG = process.argv[2] || 'after', LANDS = process.argv[3] || 'all', BOWS = +(process.env.BOWS || 5);
const req = createRequire(root + '/game/package.json'); const { build } = req('esbuild');
const req2 = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = req2('playwright');
const res = await build({ entryPoints: [SRC + '/main.js'], bundle: true, format: 'iife', minify: false, target: 'es2020', write: false, logLevel: 'error', nodePaths: [root + '/game/node_modules'], define: { 'import.meta.url': 'document.baseURI' }, loader: { '.glb': 'base64', '.jpg': 'base64' } });
const js = res.outputFiles[0].text.replaceAll('</script', '<\\/script');
const html = readFileSync(SRC + '/index.html', 'utf8'); const i0 = html.indexOf('<script>requestAnimationFrame'), j0 = html.indexOf('</script>', i0) + 9;
const page = html.slice(0, i0) + '<script>window.__boot=function(){' + js + '};requestAnimationFrame(function(){setTimeout(window.__boot,40);});</script>' + html.slice(j0);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const PORT = +(process.env.PORT || 8251);
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); if (p === '/index.html' || p === '/') { rs.writeHead(200, { 'content-type': 'text/html' }); rs.end(page); return; } const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end('no'); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await br.newPage({ viewport: { width: 1280, height: 800 } });
const logs = []; pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 600)));
await pg.addInitScript(() => { try { localStorage.clear(); } catch (e) {} });
await pg.goto(`http://localhost:${PORT}/index.html?lite&cycle&new`, { timeout: 180000 }); await pg.waitForFunction('window.__ready === true', null, { timeout: 240000 });
const ev = (s) => pg.evaluate(s);
const adv = async (sec) => { for (let t = 0; t < sec - 1e-6; t += 2) await ev(`__dbg.advance(${Math.min(2, sec - t)})`); };
const OUT = root + '/shots/hunt/'; await mkdir(OUT, { recursive: true });
const camTop = (x = 0, z = 0, d = 30) => ev(`(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(${x},0.5,${z});c.position.set(${x}-${d}*0.05,${d}*0.95,${z}+${d}*0.3);__dbg.controls.update();})()`);
async function shot(name) { await ev('__dbg.pause=false'); await pg.waitForTimeout(800); await pg.screenshot({ path: OUT + TAG + '-' + name + '.png' }); await ev('__dbg.pause=true'); console.log('shot ' + OUT + TAG + '-' + name + '.png'); }

await ev('__dbg.hold=true; __dbg.ui.blur=0; __dbg.pause=true');
await ev('__dbg.spirit && __dbg.spirit.birth()'); await adv(0.2); await ev('if(__dbg.spirit) __dbg.spirit.freeCam=true');
await ev(`__dbg.regions.instant(__dbg.regions.byKey.village.i)`); await adv(1.5);
if (LANDS === 'all') { await ev(`__dbg.regions.regs.forEach((r)=>{ if (r.state===0 && !__dbg.regions.off(r)) __dbg.regions.instant(r.i); })`); await adv(1.5); }
const openPlots = () => ev(`__dbg.econ.open().filter((p)=>p.land==='village').map((p)=>({ id: p.id, kind: p.kind, type: __dbg.spirit.plotType(p.id), outer: Math.hypot(p.x,p.z) > 5 }))`);
let o = await openPlots();
for (const t of ['carpentry', 'smithy', 'house']) { const p = o.find((q) => q.type === t && !q.outer); if (p) await ev(`__dbg.econ.build(${p.id}, '${t}')`); await adv(0.3); o = await openPlots(); }
for (let i = 0; i < 4; i++) await ev(`__dbg.siege.build(${i}, true)`);
await adv(0.5);
await ev(`__dbg.econ.S.wallet.n += 80`);
for (let i = 0; i < BOWS + 1; i++) { await ev(`__dbg.econ.hire()`); await adv(0.5); }
await adv(3);
for (let i = 0; i < BOWS; i++) { await ev(`__dbg.econ.buyAt(__dbg.econ.S.buildings.find((b)=>b.type==='smithy').id, 'bow')`); await adv(8); }
await adv(10);
const gates = await ev(`__dbg.econ.S.gates.map((g)=>({ side: ['N','E','S','W'].indexOf(g.side), x: g.x, z: g.z }))`);
console.log('ворота (S.gates): ' + JSON.stringify(gates));
// ночь: кто на каких воротах
await ev('__dbg.siege.night()'); await adv(25);
const posts = await ev(`Object.entries(__dbg.econ.S.posts).map(([id,q])=>({ id:+id, kind:q.kind, side:q.side, x:+q.x.toFixed(2), z:+q.z.toFixed(2) }))`);
console.log('посты ночью: ' + JSON.stringify(posts));
await ev('__dbg.siege.day()'); await ev("__dbg.siege.S.walkers.forEach((w)=>{ w.state='gone'; })"); await adv(1);
const SIDE = ['N', 'E', 'S', 'W'];
const bows = await ev(`__dbg.econ.S.people.filter((p)=>p.tool==='bow').map((p)=>p.id)`);
const tr = {}; for (const id of bows) tr[id] = { id, post: (posts.find((q) => q.id === id) || {}).side, exit: null, pts: [], kills: 0, hunt: [] };
const RING = await ev(`__dbg.econ.RULES.ringR`);
let prevHares = await ev(`__dbg.econ.S.hares.map((h)=>h.id)`);
const hareSpawn = [];
for (let t = 0; t < 140; t += 1) {
  await adv(1);
  const s = await ev(`(()=>{ const S=__dbg.econ.S; return { dayT: S.dayT, phase: S.phase, hares: S.hares.map((h)=>({ id:h.id, x:+h.x.toFixed(2), z:+h.z.toFixed(2), by:h.by })), p: S.people.filter((p)=>p.tool==='bow').map((p)=>{ const v=__dbg.econ.fig(p.id); return { id:p.id, x:+(v?v.x:p.x).toFixed(2), z:+(v?v.z:p.z).toFixed(2), t:p.task&&p.task.type, gate:p.huntGate, bag:p.bag, hx: p.task&&p.task.hare? +p.task.hare.x.toFixed(2):null, hz: p.task&&p.task.hare? +p.task.hare.z.toFixed(2):null }; }) }; })()`);
  for (const h of s.hares) if (!prevHares.includes(h.id)) hareSpawn.push({ x: h.x, z: h.z, a: Math.round(Math.atan2(h.z, h.x) * 180 / Math.PI) });
  prevHares = s.hares.map((h) => h.id);
  for (const q of s.p) {
    const T = tr[q.id]; if (!T) continue; const r = Math.hypot(q.x, q.z);
    if (!T.exit && r > RING + 0.4 && s.phase === 'day') { let g = gates[0]; for (const G of gates) if (Math.hypot(G.x - q.x, G.z - q.z) < Math.hypot(g.x - q.x, g.z - q.z)) g = G; T.exit = { side: g.side, t: Math.round(s.dayT) }; }
    if (r > RING + 0.4) T.pts.push([q.x, q.z]);
    if (q.t === 'hunt' && q.hx !== null && !T.hunt.some((h) => h[0] === q.hx && h[1] === q.hz)) T.hunt.push([q.hx, q.hz]);
    T.last = { t: q.t, x: q.x, z: q.z, gate: q.gate, bag: q.bag }; if (process.env.DBG && +process.env.DBG === q.id && t % 3 === 0) console.log('   dbg', t, JSON.stringify(q));
  }
  if (t === 60) { await camTop(0, 0, 34); await shot('day60'); }
}
// вечер: где кто
await adv(30);
const eve = await ev(`__dbg.econ.S.people.filter((p)=>p.tool==='bow').map((p)=>{ const v=__dbg.econ.fig(p.id); const q=__dbg.econ.S.posts[p.id]; return { id:p.id, t:p.task&&p.task.type, x:+v.x.toFixed(2), z:+v.z.toFixed(2), post: q && q.side }; })`);
const deg = (x, z) => Math.round(Math.atan2(z, x) * 180 / Math.PI);
const out = [];
for (const T of Object.values(tr)) {
  const angs = T.pts.map(([x, z]) => deg(x, z)); const mean = angs.length ? (() => { let sx = 0, sz = 0; for (const [x, z] of T.pts) { const l = Math.hypot(x, z); sx += x / l; sz += z / l; } return deg(sx, sz); })() : null;
  const mn = angs.length ? Math.min(...angs) : null, mx = angs.length ? Math.max(...angs) : null;
  out.push({ id: T.id, post: SIDE[T.post] || T.post, exit: T.exit && SIDE[T.exit.side] + '@' + T.exit.t, gate: T.last && T.last.gate, outsideS: T.pts.length, meanDeg: mean, degRange: [mn, mx], hunts: T.hunt.length, huntDeg: T.hunt.map(([x, z]) => deg(x, z)) });
}
console.log('лучники днём:'); for (const r of out) console.log('  ' + JSON.stringify(r));
console.log('зайцы появились (угол): ' + JSON.stringify(hareSpawn.map((h) => h.a)));
console.log('вечер: ' + JSON.stringify(eve));
await writeFile(OUT + TAG + '-log.json', JSON.stringify({ gates, posts, archers: out, tracks: Object.values(tr).map((T) => ({ id: T.id, pts: T.pts })), hareSpawn, eve }, null, 1));
console.log('logs', JSON.stringify(logs.slice(0, 8)));
await br.close(); srv.close(); process.exit(0);
