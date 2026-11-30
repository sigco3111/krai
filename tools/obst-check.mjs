// Тест руками 4, п.2 (исполнитель Ж): жители не проходят сквозь постройки. Витрина (?showcase&lite), день: N срезов через
// 1 с игры; в каждом - сколько видимых жителей стоят серединой внутри контура постройки (econ.dbg.footprints: части
// здания по вершинам 0.02-0.6 над землёй, в осях здания) и сколько "застряли" (идут, но 5 срезов подряд сдвинулись < 0.05).
// Запуск из island-check после сборки: node tools/obst-check.mjs [срезов=60] [снимок.png]
// HTML=путь - другой собранный файл вместо index.html (замер "до" на своей копии сборки). Порт 8231 (PORT=...).
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8231), HTML = process.env.HTML || '';
const N = +(process.argv[2] || 60), SHOT = process.argv[3] || '';
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(HTML && p === '/index.html' ? HTML : join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await br.newPage({ viewport: { width: 1280, height: 800 } }); const logs = [];
pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 400)));
await pg.goto(`http://localhost:${PORT}/index.html?showcase&lite`, { timeout: 180000 });
await pg.waitForFunction('window.__ready === true && window.__showcase && window.__showcase.ready', null, { timeout: 240000 });
const ev = (s) => pg.evaluate(s);
await ev('__dbg.hold=true; __dbg.pause=true; __dbg.setTime(40, true)');
await ev('__dbg.advance(3)');
const SAMPLE = `(() => {
  const F = __dbg.econ.footprints(), trips = new Set(__dbg.econ.trips().map((t) => t.id)), out = [];
  for (const v of __dbg.life.folk) {
    if (!v.alive || !v.root.visible || v.act === 'inside') continue;
    for (const f of F) { const e = f.e, lx = e[0] * v.x + e[1] * v.z + e[2], lz = e[3] * v.x + e[4] * v.z + e[5];
      if (lx > f.x0 && lx < f.x1 && lz > f.z0 && lz < f.z1) { const p = v.econ && v.econ.p; out.push({ id: p ? p.id : 'v' + v.id, b: f.type, role: p ? (p.role || p.kind) : '', task: p && p.task ? p.task.type : v.act, st: v.state, cart: p ? trips.has(p.id) : false, x: +v.x.toFixed(2), z: +v.z.toFixed(2), d: +Math.min(lx - f.x0, f.x1 - lx, lz - f.z0, f.z1 - lz).toFixed(2) }); break; } }
  }
  let cartIn = 0; for (const v of __dbg.life.folk) { const p = v.econ && v.econ.p; if (!p || !trips.has(p.id) || v.state !== 'walk') continue; const cx = v.x + Math.sin(v.ry) * 0.36, cz = v.z + Math.cos(v.ry) * 0.36;
    for (const f of F) { const e = f.e, lx = e[0] * cx + e[1] * cz + e[2], lz = e[3] * cx + e[4] * cz + e[5]; if (lx > f.x0 && lx < f.x1 && lz > f.z0 && lz < f.z1) { cartIn++; out.push({ id: p.id, b: f.type, role: p.role, task: 'тачка: ' + (p.task && p.task.type), st: v.state, cart: true, x: +v.x.toFixed(2), z: +v.z.toFixed(2), d: 0, cartOnly: true }); break; } } }
  const pos = __dbg.life.folk.filter((v) => v.alive && v.root.visible && v.act !== 'inside').map((v) => [v.id, v.x, v.z, v.state]);
  return { inside: out, pos, n: pos.length, carts: trips.size, foot: F.length, cartIn };
})()`;
let tot = 0, worst = 0, with1 = 0, cartIn = 0; const hist = new Map(), seen = {}, byB = {};
let stuck = 0, carts = 0, cartBox = 0; const stuckIds = new Set(); let n0 = 0, foot = 0;
for (let i = 0; i < N; i++) {
  const r = await ev(SAMPLE); n0 = r.n; foot = r.foot; carts += r.carts; cartBox += r.cartIn;
  const ins = r.inside.filter((o) => !o.cartOnly); tot += ins.length; worst = Math.max(worst, ins.length); if (ins.length) with1++;
  for (const o of r.inside) { if (o.cart && !o.cartOnly) cartIn++; if (!o.cartOnly) byB[o.b] = (byB[o.b] || 0) + 1; const k = o.role + '/' + o.task + '/' + o.st + (o.cart ? '/тачка' : '') + ' в ' + o.b; seen[k] = seen[k] || o; seen[k].n = (seen[k].n || 0) + 1; }
  for (const [id, x, z, st] of r.pos) { const h = hist.get(id) || []; h.push([x, z, st]); if (h.length > 5) h.shift(); hist.set(id, h);
    if (h.length === 5 && h.every((q) => q[2] === 'walk') && Math.hypot(h[4][0] - h[0][0], h[4][1] - h[0][1]) < 0.05) { stuck++; stuckIds.add(id); } }
  await ev('__dbg.advance(1)');
}
console.log(`срезов ${N}, жителей на виду ${n0}, частей построек ${foot}, ходок с тачкой (сумма по срезам) ${carts}`);
console.log(`внутри контура: всего ${tot} (житель-срезов), срезов хотя бы с одним ${with1}, худший срез ${worst}, из них с тачкой ${cartIn}`);
console.log(`тачка (точка 0.36 перед возчиком) внутри контура: ${cartBox}`);
console.log('по постройкам:', JSON.stringify(byB));
for (const [k, o] of Object.entries(seen).sort((a, b) => b[1].n - a[1].n).slice(0, 14)) console.log(`  ${o.n} x ${k}  (пример: ${o.id} ${o.x},${o.z} глубина ${o.d})`);
console.log(`застряли (идут, 5 срезов < 0.05): ${stuck} житель-срезов, жителей ${stuckIds.size}`);
if (stuckIds.size) console.log(await ev(`(() => { const ids = ${JSON.stringify([...stuckIds])}; return __dbg.life.folk.filter((v) => ids.includes(v.id)).map((v) => { const p = v.econ && v.econ.p; return (p ? p.id + ' ' + (p.role || p.kind) + '/' + (p.task && p.task.type) : 'v' + v.id) + ' ' + v.state + ' at ' + v.x.toFixed(2) + ',' + v.z.toFixed(2) + ' -> ' + v.tx.toFixed(2) + ',' + v.tz.toFixed(2) + (v.via && v.via.length ? ' via ' + JSON.stringify(v.via[0]) : '') + ' stuckT ' + (v.stuckT || 0).toFixed(1); }).join('\\n'); })()`));
if (SHOT) { await ev('__dbg.pause=false'); await pg.waitForTimeout(800); await pg.screenshot({ path: SHOT }); }
if (logs.length) console.log(logs.slice(0, 6).join('\n'));
await br.close(); srv.close();
