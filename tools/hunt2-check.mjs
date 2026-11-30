// 28.11 охота-истукан (econ-rules.js HUNT_TOTEM, spirit.js FULL_HINT): охотник после 2 уловов несёт дичь к истукану, очки -
// стопкой над истуканом, дух забирает подходом; отметка "полно - пора собрать" у постройки и у истукана, тост один раз.
// Сборка в память из game/src, свой порт. node tools/hunt2-check.mjs -> shots/hunt2/*.png и проверки в консоль
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile, mkdir } from 'node:fs/promises'; import { readFileSync } from 'node:fs'; import { extname, join } from 'node:path';
const root = '/home/claude/island-check', SRC = process.env.SRC || root + '/game/src';
const req = createRequire(root + '/game/package.json'); const { build } = req('esbuild');
const req2 = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = req2('playwright');
const res = await build({ entryPoints: [SRC + '/main.js'], bundle: true, format: 'iife', minify: false, target: 'es2020', write: false, logLevel: 'error', nodePaths: [root + '/game/node_modules'], define: { 'import.meta.url': 'document.baseURI' }, loader: { '.glb': 'base64', '.jpg': 'base64' } });
const js = res.outputFiles[0].text.replaceAll('</script', '<\\/script');
const html = readFileSync(SRC + '/index.html', 'utf8'); const i0 = html.indexOf('<script>requestAnimationFrame'), j0 = html.indexOf('</script>', i0) + 9;
const page = html.slice(0, i0) + '<script>window.__boot=function(){' + js + '};requestAnimationFrame(function(){setTimeout(window.__boot,40);});</script>' + html.slice(j0);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const PORT = +(process.env.PORT || 8297);
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); if (p === '/index.html' || p === '/') { rs.writeHead(200, { 'content-type': 'text/html' }); rs.end(page); return; } const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end('no'); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await br.newPage({ viewport: { width: 1280, height: 800 } });
const logs = []; pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 600)));
await pg.addInitScript(() => { try { localStorage.clear(); localStorage.setItem('island-onb-v1', JSON.stringify({ hire: 1, land: 1, build: 1, tool: 1, smithy: 1, bows: 1, house: 1, houseInfo: 1, dusk: 1, archer: 1, walls: 1, wallcoin: 1, wall4: 1, pond: 1, tribute: 1 })); localStorage.setItem('island-hint-tribute', '1'); localStorage.setItem('island-hint-move', JSON.stringify({ walk: 1, run: 1, pay: 1 })); } catch (e) {} });   // снимки без подсказок онбординга и управления (без ?new - он стёр бы их)
await pg.goto(`http://localhost:${PORT}/index.html?lite&cycle`, { timeout: 180000 }); await pg.waitForFunction('window.__ready === true', null, { timeout: 240000 });
const ev = (s) => pg.evaluate(s);
const adv = async (sec) => { for (let t = 0; t < sec - 1e-6; t += 1) await ev(`__dbg.advance(${Math.min(1, sec - t)})`); };
const OUT = root + '/shots/hunt2/'; await mkdir(OUT, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const cam = (x, z, y = 0.6, dx = -3.2, dy = 4.2, dz = 4.6) => ev(`(()=>{const c=__dbg.camera,t=__dbg.controls.target;__dbg.controls.minDistance=2;t.set(${x},__dbg.height(${x},${z})+${y},${z});c.position.set(${x}+(${dx}),t.y+${dy},${z}+(${dz}));__dbg.controls.update();})()`);
// камера из точки (px, py над землёй, pz) на точку (x, z): цель игра держит у земли, поэтому высоту кадра задаёт точка камеры
const camAt = (x, z, px, py, pz) => ev(`(()=>{const c=__dbg.camera,t=__dbg.controls.target;__dbg.controls.minDistance=2;t.set(${x},__dbg.height(${x},${z})+0.3,${z});c.position.set(${px},__dbg.height(${x},${z})+${py},${pz});__dbg.controls.update();})()`);
async function shot(name, camFn) { await ev('__dbg.pause=false'); if (camFn) await camFn(); await pg.waitForTimeout(900); if (camFn) await camFn(); await pg.waitForTimeout(300); await pg.screenshot({ path: OUT + name + '.png' }); await ev('__dbg.pause=true'); console.log('shot ' + OUT + name + '.png'); }
const toast = () => ev(`(()=>{const e=document.querySelector('.eco-toast');return e&&!e.hidden?e.textContent:'';})()`);

await ev('__dbg.hold=true; __dbg.ui.blur=0; __dbg.pause=true');
await ev('__dbg.spirit.birth()'); await adv(0.3); await ev('__dbg.spirit.freeCam=true');
await ev(`__dbg.regions.instant(__dbg.regions.byKey.village.i)`); await adv(1.5);
await ev(`__dbg.regions.regs.forEach((r)=>{ if (r.state===0 && !__dbg.regions.off(r)) __dbg.regions.instant(r.i); })`); await adv(12);   // и большой тотем встаёт (9 с)
const openPlots = () => ev(`__dbg.econ.open().filter((p)=>p.land==='village').map((p)=>({ id: p.id, kind: p.kind, type: __dbg.spirit.plotType(p.id), outer: Math.hypot(p.x,p.z) > 5 }))`);
let o = await openPlots();
for (const t of ['carpentry', 'smithy', 'house']) { const p = o.find((q) => q.type === t && !q.outer); if (p) await ev(`__dbg.econ.build(${p.id}, '${t}')`); await adv(0.3); o = await openPlots(); }
for (let i = 0; i < 4; i++) await ev(`__dbg.siege.build(${i}, true)`);
await ev(`__dbg.econ.S.wallet.n += 40`);
for (let i = 0; i < 3; i++) { await ev(`__dbg.econ.hire()`); await adv(0.5); }
await adv(3);
for (let i = 0; i < 2; i++) { await ev(`__dbg.econ.buyAt(__dbg.econ.S.buildings.find((b)=>b.type==='smithy').id, 'bow')`); await adv(8); }
await adv(6);
const idol0 = await ev('__dbg.spirit.idol()'); console.log('истукан: ' + JSON.stringify(idol0));
ok(idol0.on && Math.hypot(idol0.x - -1.06, idol0.z - 2.38) < 0.05, 'стопка дани - у большого тотема у костра (LAY.totem)');
ok(!(await ev('__dbg.spirit.sources()')).some((s) => s.key === 'fire' && Math.hypot(s.x - 0.75, s.z + 0.6) < 0.1), 'у костра кучи нет');

// ---- 1. охотник: второй заяц - и бегом к истукану с дичью в руках
const hid = await ev(`(()=>{ const S=__dbg.econ.S, p=S.people.find((q)=>q.tool==='bow'&&q.task&&q.task.type!=='post'); p.game=1; p.bag=1; S.drops.push({ id:S.ids++, x:p.x+0.3, z:p.z, by:0, n:1 }); p.task=null; return p.id; })()`);
let st = null; for (let t = 0; t < 20; t += 0.5) { await adv(0.5); st = await ev(`(()=>{const p=__dbg.econ.S.people.find((q)=>q.id===${hid});return {t:p.task&&p.task.type,game:p.game,bag:p.bag,x:p.x,z:p.z}})()`); if (st.t === 'idol') break; }
ok(st.t === 'idol' && st.game === 2 && st.bag === 2, 'два улова - к истукану: ' + JSON.stringify(st));
await adv(2.5);
const fig = await ev(`(()=>{const v=__dbg.econ.fig(${hid});return {x:v.x,z:v.z}})()`);
const hands = await ev('__dbg.econ.hands()'); ok(hands.some((h) => h.id === hid && h.game === 2 && h.task === 'idol'), 'зайцы в руках по дороге к истукану: ' + JSON.stringify(hands));
await ev(`__dbg.spirit.place(${idol0.x + 3.5},${idol0.z + 2.5})`);
for (let t = 0; t < 20; t += 0.5) { const v = await ev(`(()=>{const v=__dbg.econ.fig(${hid});return Math.hypot(v.x,v.z)})()`); if (v < 3.4) break; await adv(0.5); }   // уже за воротами, в деревне
await shot('01-hunter-game-to-idol', async () => { const v = await ev(`(()=>{const v=__dbg.econ.fig(${hid});return {x:v.x,z:v.z}})()`); const dx = idol0.x - v.x, dz = idol0.z - v.z, l = Math.hypot(dx, dz) || 1; await camAt(v.x, v.z, v.x + dx / l * 2.4 - dz / l * 1.4, 1.5, v.z + dz / l * 2.4 + dx / l * 1.4); });   // спереди-сбоку, со стороны истукана
let t2 = 0; for (; t2 < 60; t2 += 1) { await adv(1); const tt = await ev(`(()=>{const p=__dbg.econ.S.people.find((q)=>q.id===${hid});return p.task&&p.task.type})()`); if (tt !== 'idol') break; }
const idol1 = await ev('__dbg.spirit.idol()'); ok(idol1.n >= 2, 'очки охотника - в стопке над истуканом: ' + idol1.n + ' (дорога ' + t2 + ' с)');
const after = await ev(`(()=>{const p=__dbg.econ.S.people.find((q)=>q.id===${hid});return {t:p.task&&p.task.type,game:p.game,bag:p.bag}})()`);
ok(after.game === 0 && after.bag === 0 && ['patrol', 'hunt', 'watch', 'loot'].includes(after.t), 'сдал и снова на охоту: ' + JSON.stringify(after));
ok((await ev('__dbg.econ.offers()')) >= 1, 'дичь у подножия истукана');
// ---- 2. стопка над истуканом и монетка с числом
await ev(`__dbg.econ.S.events.push({ type: 'tribute', at: 'fire', n: 4 })`); await adv(0.6);
await ev(`__dbg.spirit.place(${idol0.x + 3},${idol0.z + 2.2})`); await camAt(idol0.x, idol0.z - 3.5, idol0.x - 1.8, 3.6, idol0.z + 6.5); await adv(0.6);   // монетки видны с близкой камеры
const n6 = (await ev('__dbg.spirit.idol()')).n;
ok((await ev('__dbg.spirit.tribs()')).includes(n6), 'монетка с числом над истуканом: ' + n6 + ' ' + JSON.stringify(await ev('__dbg.spirit.tribs()')));
await shot('02-idol-stack', () => camAt(idol0.x, idol0.z - 3.5, idol0.x - 1.8, 3.6, idol0.z + 6.5));
// дух забирает, подойдя к истукану
await ev('__dbg.econ.S.wallet.n = 5'); const w0 = await ev('__dbg.spirit.state().n'); await ev(`__dbg.spirit.seek(${idol0.x + 0.9},${idol0.z + 0.6},0.2,false)`); await adv(10); await ev('__dbg.spirit.stop()');
const w1 = await ev('__dbg.spirit.state().n'), n7 = (await ev('__dbg.spirit.idol()')).n; ok(w1 >= w0 + n6 && n7 === 0, `дух забрал у истукана: кошелёк ${w0} -> ${w1}, стопка ${n6} -> ${n7}`);
// ---- 3. стопка полна - отметка "полно" и тост
await ev(`__dbg.econ.S.events.push({ type: 'tribute', at: 'fire', n: 12 })`); await ev(`__dbg.spirit.place(${idol0.x + 4},${idol0.z + 3})`); await camAt(idol0.x, idol0.z - 3.5, idol0.x - 1.8, 3.6, idol0.z + 6.5); await adv(1.2);
const i3 = await ev('__dbg.spirit.idol()'); ok(i3.n === i3.max, 'стопка полна: ' + i3.n + '/' + i3.max);
ok((await ev('__dbg.spirit.brims()')).includes(i3.max), 'отметка "полно" над истуканом: ' + JSON.stringify(await ev('__dbg.spirit.brims()')));
const ti = await toast(); ok(/истукана полно/.test(ti), 'тост: "' + ti + '"');
await shot('03-idol-full', () => camAt(idol0.x, idol0.z - 3.5, idol0.x - 1.8, 3.6, idol0.z + 6.5));
// ---- 4. склад лесопилки полон
const sid = await ev('(()=>{const i=__dbg.econ.plots.findIndex(p=>p.kind==="sawmill"&&p.land==="forestW");return __dbg.econ.build(i,"sawmill");})()');
await adv(1); await ev(`(()=>{const b=__dbg.econ.S.buildings.find(q=>q.id===${sid}); __dbg.spirit.cargo(b, 1);})()`); await adv(0.6);
let src = (await ev('__dbg.spirit.sources()')).find((s) => s.key === 'b' + sid);
await ev(`__dbg.spirit.place(${src.x + 3},${src.z + 2.5})`); await cam(src.x, src.z, 1.0, -2.6, 2.8, 4.4); await adv(1);
ok((await ev('__dbg.spirit.tribs()')).includes(src.n) && !(await ev('__dbg.spirit.brims()')).includes(src.n), 'неполный склад - обычная монетка: ' + src.n);
await shot('04-store-normal', () => cam(src.x, src.z, 1.0, -2.6, 2.8, 4.4));
await ev(`(()=>{const b=__dbg.econ.S.buildings.find(q=>q.id===${sid}); __dbg.spirit.cargo(b, 1);})()`); await adv(1.2);
src = (await ev('__dbg.spirit.sources()')).find((s) => s.key === 'b' + sid);
ok((await ev('__dbg.spirit.brims()')).includes(src.n), 'склад полон (лесопилка встала на 2 вязанках) - отметка "полно": ' + src.n + ' ' + JSON.stringify(await ev('__dbg.spirit.brims()')));
const tb = await toast(); ok(/Склад полон - забери дань, пока работа стоит/.test(tb), 'тост: "' + tb + '"');
ok(JSON.parse(await ev(`localStorage.getItem('island-hint-full')`)).b === 1, 'тост запомнен (один раз за партию)');
await shot('05-store-full', () => cam(src.x, src.z, 1.0, -2.6, 2.8, 4.4));
// дух забрал - отметка ушла
await ev('__dbg.econ.S.wallet.n = 5'); await ev(`__dbg.spirit.seek(${src.x},${src.z},0.3,false)`); await adv(6); await ev('__dbg.spirit.stop()'); await adv(0.6);
ok(!(await ev('__dbg.spirit.brims()')).length, 'забрал - отметки "полно" нет: ' + JSON.stringify(await ev('__dbg.spirit.brims()')));

ok(!logs.length, 'ошибок страницы нет' + (logs.length ? ': ' + logs.join(' | ') : ''));
console.log(fails ? `\n${fails} провалено` : '\nвсё прошло');
await br.close(); srv.close(); process.exit(fails ? 1 : 0);
