// Замер кадра для оптимизации (бриф 27.11): вызовы отрисовки, треугольники и карта теней на трёх камерах духа
// (полное приближение 12, ступень игры 15, весь остров 78) - в начале игры (?new) и на витрине (?showcase), где построено всё.
// Песочница без видеокарты (swiftshader), поэтому миллисекунды не меряем - только счёт работы.
// Запуск из island-check после сборки: node tools/perf-check.mjs <метка> [варианты через запятую] [сцены через запятую]
//   варианты: old (?perf=0), new (без параметра) или любой хвост адреса (например perfoff=lod); по умолчанию old,new
//   сцены: new, showcase; по умолчанию обе
//   node tools/perf-check.mjs func - проверка работы (подъём земли, качество травы, ход духа), снимки в shots/perf/func/
// Итог: shots/perf/<метка>/<сцена>-<камера>-<вариант>.png и shots/perf/<метка>/probe.json. Порт 8251 (PORT=...)
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile, writeFile, mkdir } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8251);
const TAG = process.argv[2] || 'run', VARS = (process.argv[3] || 'old,new').split(','), SCENES = (process.argv[4] || 'new,showcase').split(',');
const PAGE = process.env.PAGE || 'index.html';
const OUT = join(root, 'shots/perf', TAG); await mkdir(OUT, { recursive: true });
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const Q = { old: 'perf=0', new: '' }, CAMS = [['near', -1], ['game', 1], ['island', 1]];
const res = {}; let logs = [];
// node tools/perf-check.mjs func - работа, а не счёт: подъём земли (карта теней неподвижного перерисовывается, трава и деревья
// появляются), подстройка качества (меньше травы), ход духа (охват теней едет за кадром), ошибки страницы
if (TAG === 'func') {
  let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
  const pg = await br.newPage({ viewport: { width: 1280, height: 800 } });
  pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 500)));
  await pg.goto(`http://localhost:${PORT}/${PAGE}?new`);
  await pg.waitForFunction('(() => { const b = document.getElementById("btn-play"); return b && !b.hidden; })()', null, { timeout: 400000 });
  await pg.click('#btn-play', { timeout: 180000, noWaitAfter: true }); await pg.waitForFunction('window.__ready === true', null, { timeout: 120000 });
  const ev = (s) => pg.evaluate(s);
  await ev('__dbg.hold = true; __dbg.pause = true; __dbg.setTime(30, true); __dbg.spirit.settle(2)');
  const grassN = '__dbg.grass && (() => { let n = 0; __dbg.scene.traverseVisible((o) => { if (o.isInstancedMesh && o.geometry.attributes.aSag) n += o.count; }); return n; })()';
  const p0 = await ev('__dbg.probe()'), g0 = await ev(grassN);
  console.log('до подъёма', JSON.stringify({ fit: p0.fit, trees: p0.trees, grass: g0 }));
  await ev('(() => { const r = __dbg.regions.byKey.village; __dbg.regions.raise(r.i); })()');
  let fullDuring = 0, f0 = p0.fit ? p0.fit.full : 0;
  for (let i = 0; i < 30; i++) { await ev('__dbg.advance(0.5)'); const p = await ev('__dbg.probe()'); fullDuring = p.fit ? p.fit.full - f0 : 0; }
  const p1 = await ev('__dbg.probe()'), g1 = await ev(grassN);
  console.log('после подъёма', JSON.stringify({ fit: p1.fit, trees: p1.trees, grass: g1 }));
  ok(!p1.fit || fullDuring > 3, 'пока земля поднималась, карта теней неподвижного перерисовывалась: ' + fullDuring + ' раз');
  ok(g1 > g0, 'трава выросла с землёй: ' + g0 + ' -> ' + g1);
  ok(!p1.trees || p1.trees.near + p1.trees.far >= p0.trees.near + p0.trees.far, 'деревья долины в кадре: ' + JSON.stringify(p1.trees));
  await ev('__dbg.freeze = true; __dbg.pause = false'); await pg.waitForTimeout(1500); await pg.screenshot({ path: join(OUT, 'func-valley.png') }); await ev('__dbg.pause = true; __dbg.freeze = false');
  await ev('__dbg.setQuality(undefined, undefined, 0.6)'); await ev('__dbg.probe()'); const g2 = await ev(grassN);
  ok(g2 < g1, 'подстройка качества (трава 0.6) рисует меньше пучков: ' + g1 + ' -> ' + g2);
  await ev('__dbg.setQuality(undefined, undefined, 1)'); await ev('__dbg.probe()');
  // ход духа: охват теней едет, но не каждый кадр
  const c0 = (await ev('__dbg.probe()')).fit;
  await ev('__dbg.spirit.seek(4, -9, 0.3, true)');
  for (let i = 0; i < 40; i++) { await ev('__dbg.advance(0.1); __dbg.spirit.settle(0.1)'); await ev('__dbg.probe()'); }
  const c1 = (await ev('__dbg.probe()')).fit;
  if (c0) ok(c1.changes - c0.changes >= 1 && c1.changes - c0.changes < 40, 'охват теней сдвигался за духом ' + (c1.changes - c0.changes) + ' раз за 40 кадров');
  await ev('__dbg.freeze = true; __dbg.pause = false'); await pg.waitForTimeout(1500); await pg.screenshot({ path: join(OUT, 'func-walk.png') });
  ok(!logs.length, 'без ошибок страницы'); if (logs.length) console.log(logs.slice(0, 5).join('\n'));
  console.log(fails ? 'ПРОВАЛОВ ' + fails : 'ИТОГ: всё ок'); await br.close(); srv.close(); process.exit(0);
}
for (const scene of SCENES) for (const v of VARS) {
  const pg = await br.newPage({ viewport: { width: 1280, height: 800 } });
  pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 500)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) logs.push('console: ' + m.text().slice(0, 300)); });
  const q = [scene, Q[v] ?? v].filter(Boolean).join('&');
  const t0 = Date.now();
  await pg.goto(`http://localhost:${PORT}/${PAGE}?${q}`, { timeout: 300000 });
  await pg.waitForFunction('(() => { const b = document.getElementById("btn-play"); return b && !b.hidden; })()', null, { timeout: 400000 });
  await pg.click('#btn-play', { timeout: 180000, noWaitAfter: true }); await pg.waitForFunction('window.__ready === true', null, { timeout: 120000 });
  const ev = (s) => pg.evaluate(s);
  await ev('__dbg.hold = true; __dbg.pause = true; __dbg.setTime(30, true)');
  if (scene === 'showcase') await ev('__dbg.spirit.place(0.5, 1.6)');
  await ev('__dbg.spirit.settle(3)');
  const load = Math.round((Date.now() - t0) / 1000);
  for (const [cam, dir] of CAMS) {
    if (cam !== 'game' || dir !== 1) { /* шаг зума */ }
    if (cam === 'near') await ev('__dbg.spirit.zoom(-1); __dbg.spirit.settle(4)');
    else if (cam === 'game') await ev('__dbg.spirit.zoom(1); __dbg.spirit.settle(4)');
    else await ev('__dbg.spirit.zoom(1); __dbg.spirit.settle(5)');
    const p = await ev('__dbg.probe()');
    (res[scene + '/' + cam] ||= {})[v] = p;
    // снимок: пара кадров с замершим временем, затем пауза (на загруженной машине кадр идёт секундами - снимок ждёт паузу)
    await ev('__dbg.freeze = true; __dbg.pause = false'); const f0 = await ev('__dbg.frames');
    await pg.waitForFunction(`__dbg.frames >= ${f0 + 2}`, null, { timeout: 120000, polling: 200 }).catch(() => {});
    await ev('__dbg.pause = true; __dbg.freeze = false');
    await pg.screenshot({ path: join(OUT, `${scene}-${cam}-${v}.png`), timeout: 120000 });
    console.log(scene, cam, v, JSON.stringify(p));
  }
  console.log(scene, v, 'загрузка', load, 'с');
  await pg.close();
}
await writeFile(join(OUT, 'probe.json'), JSON.stringify(res, null, 1));
// таблица: вызовы и треугольники обычного кадра (typ), из них теневой проход (typ - main), карта теней
const k = (n) => (n / 1000).toFixed(0) + 'k';
console.log('\nсцена/камера | вариант | вызовов кадр (тени) | треуг. кадр (тени) | карта, охват, текс/ед.');
for (const [key, row] of Object.entries(res)) for (const [v, p] of Object.entries(row))
  console.log(`${key} | ${v} | ${p.typ[0]} (${p.typ[0] - p.main[0]}) | ${k(p.typ[1])} (${k(p.typ[1] - p.main[1])}) | ${p.map}, ${p.ext.join('x')}, ${p.texPerUnit} | full ${p.full[0]}/${k(p.full[1])} cam ${p.cam}`);
if (logs.length) console.log(logs.slice(0, 10).join('\n'));
await br.close(); srv.close();
