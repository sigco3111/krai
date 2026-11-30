// Проверка бумеранга духа в браузере без экрана: мирно - на спине, ночь - бросок, попадания, возврат, отход спиной вперёд.
// Запуск после сборки: node tools/boom-check.mjs <корень репо> <папка снимков>. Нужен Playwright (путь - как в spirit-check.mjs)
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join } from 'node:path';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const root = process.argv[2], OUT = process.argv[3] + '/', Q = process.argv[4] || '', PORT = 8231;
const MIME = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await br.newPage({ viewport: { width: 1280, height: 800 } }); const logs = []; let fails = 0;
pg.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) logs.push(m.text().slice(0, 300)); }); pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 600)));
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const ev = (s) => pg.evaluate(s), adv = (sec) => ev(`__dbg.advance(${sec})`);
const camAt = (d = 6, h = 0.55, ax = 0.42, az = 0.72) => `(()=>{const s=__dbg.spirit.sp,c=__dbg.camera,t=__dbg.controls.target;t.set(s.x,__dbg.height(s.x,s.z)+0.4,s.z);c.position.set(s.x-${d}*${ax},t.y+${d}*${h},s.z+${d}*${az});__dbg.controls.update();})()`;
async function shot(name, js) { if (js) await ev(js); await ev('__dbg.pause=false'); await pg.waitForTimeout(500); await pg.screenshot({ path: OUT + name + '.png' }); await ev('__dbg.pause=true'); console.log('shot ' + name); }
await pg.goto(`http://localhost:${PORT}/index.html?lite&cycle&new${Q}`);
await pg.waitForFunction('window.__ready === true', null, { timeout: 240000 });
await ev('__dbg.hold=true; __dbg.ui.blur=0.35'); await ev('__dbg.spirit.birth()'); await adv(0.3);
await ev(`__dbg.regions.instant(__dbg.regions.byKey['village'].i)`); await ev(`__dbg.regions.instant(__dbg.regions.byKey['forestW'].i)`); await adv(1.5);
const V = () => ev('__dbg.spirit.boomView()'), B = () => ev('JSON.parse(JSON.stringify(__dbg.spirit.sp.boom||null))'), ST = () => ev('({...__dbg.spirit.boom})');
// мирно: на спине
await adv(4); let v = await V(); ok(v.carry === 'back' && v.carryOn, 'мирно: бумеранг на спине ' + JSON.stringify(v));
await shot('01-peace-back', camAt(2.2, 0.45, -0.42, -0.72)); await shot('02-peace-front', camAt(2.2, 0.45));
await shot('03-peace-game', camAt(9, 0.9));
// ночь, чудики
await ev('__dbg.siege.night()'); await adv(6); await ev('__dbg.spirit.place(-7.2,-5.2)'); await adv(0.2);
const ids = await ev('__dbg.siege.crowd(3)'); ok(ids.length > 0, 'чудики вышли: ' + ids.length);
let thrown = false, sawFly = false, sawHand = false, sawBack = false, t = 0;
for (; t < 40; t += 0.1) { await adv(0.1); v = await V(); if (v.fly && !sawFly) { sawFly = true; await shot('04-fly', camAt(5, 0.7)); } if (v.carry === 'hand' && v.carryOn && !sawHand) { sawHand = true; await shot('05-hand', camAt(2.4, 0.5)); } if ((await ST()).hits >= 2 && sawFly && sawHand) break; }
const st = await ST(); ok(st.thrown >= 2 && st.hits >= 2, 'броски и попадания: ' + JSON.stringify(st) + ' за ' + t.toFixed(1) + ' с');
ok(sawFly && sawHand, 'видели в полёте и в руке');
ok((await ev('!!__dbg.spirit.throwClip()')), 'клип броска throw в файле жителя есть');
// замах: поймать кадр с позой
let pose = null; for (let k = 0; k < 80 && !pose; k++) { await adv(0.05); v = await V(); if (v.pose.a > 0.9 && v.pose.u < 0.1) pose = 'wind'; }
if (pose) await shot('06-wind', camAt(2.4, 0.5));
for (let k = 0; k < 40; k++) { await adv(0.03); v = await V(); if (v.pose.a > 0.9 && v.pose.u > 0.9) { await shot('07-release', camAt(2.4, 0.5)); break; } }
// пятится: бежим от ближнего чудика
const near = await ev('(()=>{const s=__dbg.spirit.sp;let b=null,bd=1e9;for(const w of __dbg.siege.walkers()){if(["dead","gone"].includes(w.state))continue;const d=Math.hypot(w.x-s.x,w.z-s.z);if(d<bd){bd=d;b=w;}}return b&&{x:b.x,z:b.z,d:bd,sx:s.x,sz:s.z};})()');
if (near) { const dx = near.sx - near.x, dz = near.sz - near.z, l = Math.hypot(dx, dz) || 1; await ev(`__dbg.spirit.seek(${near.sx + dx / l * 3},${near.sz + dz / l * 3},0.2,false)`); let bp = false; for (let k = 0; k < 30 && !bp; k++) { await adv(0.1); bp = (await V()).backpedal; } ok(bp, 'отходит от чудика спиной вперёд (клип наоборот)'); if (bp) await shot('08-backpedal', camAt(3, 0.5)); await ev('__dbg.spirit.stop()'); }
await shot('09-night-game', camAt(9, 0.9));
// убить всех - бумеранг вернётся на спину через calmS
for (let k = 0; k < 600; k++) { await adv(0.2); const alive = await ev('__dbg.siege.walkers().filter(w=>!["dead","gone","burn","sink"].includes(w.state)).length'); if (!alive) break; }
console.log('     итог: ' + JSON.stringify(await ST()) + ' кошелёк ' + (await ev('__dbg.spirit.state().n')));
await adv(4.5); v = await V(); console.log('     после боя: ' + JSON.stringify(v) + ' ' + JSON.stringify(await B()));
if (logs.length) { console.log('ОШИБКИ СТРАНИЦЫ:\n' + logs.slice(0, 8).join('\n')); fails++; }
console.log(fails ? 'FAIL: ' + fails : 'всё ok'); await br.close(); srv.close(); process.exit(fails ? 1 : 0);
