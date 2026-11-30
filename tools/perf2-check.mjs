// 27.11 perf2: замер работы видеокарты для второго раунда оптимизации (трава, тилт-шифт). Песочница без видеокарты
// (swiftshader), миллисекунды не показательны - меряем работу: вызовы, треугольники, закрашенные пиксели травы и земли
// (__dbg.px, perf.js countPixels), пучки травы в кадре, источники света в шейдере, проходы постобработки.
// Запуск из island-check после сборки: node tools/perf2-check.mjs <метка> [варианты через запятую] [сцены через запятую]
//   варианты: old (?perf=0), new (без параметра), хвост адреса (perfoff=grassop) или имя:хвост; по умолчанию old,new
//   сцены: new, showcase; по умолчанию обе. PAGE=index.perf2-before.html - другая сборка
// Итог: shots/perf2/<метка>/<сцена>-<камера>-<вариант>.png и probe.json. Порт 8252 (PORT=...)
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile, writeFile, mkdir } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8252);
const TAG = process.argv[2] || 'run', VARS = (process.argv[3] || 'old,new').split(','), SCENES = (process.argv[4] || 'new,showcase').split(',');
const PAGE = process.env.PAGE || 'index.html', PX = process.env.PX !== '0';
const OUT = join(root, 'shots/perf2', TAG); await mkdir(OUT, { recursive: true });
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const Q = { old: 'perf=0', new: '' }, CAMS = (process.env.CAMS || 'near,game,island').split(',');
const res = {}; const logs = [];
// в кадре: пучки травы (и вершин шейдера травы), источники света по типам
const INFO = `(() => { let tufts = 0, chunks = 0; __dbg.scene.traverseVisible((o) => { if (o.isInstancedMesh && o.geometry.attributes.aSag) { tufts += o.count; chunks++; } });
  const L = {}; __dbg.scene.traverseVisible((o) => { if (o.isLight) L[o.type] = (L[o.type] || 0) + 1; });
  return { tufts, chunks, lights: L, programs: __dbg.renderer.info.programs.length }; })()`;
for (const scene of SCENES) for (const v of VARS) {
  const pg = await br.newPage({ viewport: { width: 1280, height: 800 } });
  pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 500)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) logs.push('console: ' + m.text().slice(0, 300)); });
  // вариант "имя:хвост" - снимки и таблица под именем (before:perfoff=grassop.blurhalf.postmerge)
  const [vn, vq] = v.includes(':') ? v.split(/:(.*)/s) : [v, Q[v] ?? v];
  const q = [scene, vq].filter(Boolean).join('&');
  await pg.goto(`http://localhost:${PORT}/${PAGE}?${q}`, { timeout: 300000 });
  await pg.waitForFunction('(() => { const b = document.getElementById("btn-play"); return b && !b.hidden; })()', null, { timeout: 400000 });
  await pg.click('#btn-play', { timeout: 180000, noWaitAfter: true }); await pg.waitForFunction('window.__ready === true', null, { timeout: 120000 });
  const ev = (s) => pg.evaluate(s);
  await ev('__dbg.hold = true; __dbg.pause = true; __dbg.setTime(30, true)');
  if (scene === 'showcase') await ev('__dbg.spirit.place(0.5, 1.6)');
  if (process.env.NIGHT) await ev('__dbg.pause = false; __dbg.siege.night(); __dbg.advance(6); __dbg.pause = true');   // NIGHT=1 - ночь (огни на траве)
  await ev('__dbg.spirit.settle(3)');
  for (const cam of CAMS) {
    if (cam === 'near') await ev('__dbg.spirit.zoom(-1); __dbg.spirit.settle(4)');
    else if (cam === 'game') await ev('__dbg.spirit.zoom(1); __dbg.spirit.settle(4)');
    else await ev('__dbg.spirit.zoom(1); __dbg.spirit.settle(5)');
    const p = await ev('__dbg.probe()'), info = await ev(INFO);
    // треугольники травы в кадре (после отсечения по кадру): кадр с травой минус кадр без неё. Вершин шейдера травы - 25 на 15 треугольников пучка
    info.grassTris = await ev(`(() => { const g = []; __dbg.scene.traverse((o) => { if (o.isInstancedMesh && o.geometry.attributes.aSag && o.visible) g.push(o); }); const a = __dbg.probe().main[1]; g.forEach((o) => { o.visible = false; }); const b = __dbg.probe().main[1]; g.forEach((o) => { o.visible = true; }); return a - b; })()`);
    // вершины травы в кадре: участки, чей шар в пирамиде камеры (как отсечение библиотеки), - вершин пучка x число пучков
    info.grassVerts = await ev(`(() => { const c = __dbg.camera; c.updateMatrixWorld(); const P = c.projectionMatrix.elements, V = c.matrixWorldInverse.elements, m = new Array(16);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += P[k * 4 + j] * V[i * 4 + k]; m[i * 4 + j] = s; }
      const pl = [[3, 0, 1], [3, 0, -1], [3, 1, 1], [3, 1, -1], [3, 2, 1], [3, 2, -1]].map(([a, b, sg]) => { const v = [0, 1, 2, 3].map((i) => m[i * 4 + a] + sg * m[i * 4 + b]); const l = Math.hypot(v[0], v[1], v[2]); return v.map((x) => x / l); });
      let n = 0; __dbg.scene.traverseVisible((o) => { if (!(o.isInstancedMesh && o.geometry.attributes.aSag)) return; const bs = o.boundingSphere, e = o.matrixWorld.elements, x = bs.center.x + e[12], y = bs.center.y + e[13], z = bs.center.z + e[14];
        if (pl.every((p) => p[0] * x + p[1] * y + p[2] * z + p[3] > -bs.radius)) n += o.geometry.attributes.position.count * o.count; });
      return n; })()`);
    if (PX && typeof (await ev('typeof __dbg.px')) === 'string' && (await ev('typeof __dbg.px')) === 'function') { p.pxGrass = await ev("__dbg.px('grass')"); p.pxGround = await ev("__dbg.px('ground')"); }
    Object.assign(p, info);
    (res[scene + '/' + cam] ||= {})[vn] = p;
    await ev('__dbg.freeze = true; __dbg.pause = false'); const f0 = await ev('__dbg.frames');
    await pg.waitForFunction(`__dbg.frames >= ${f0 + 2}`, null, { timeout: 120000, polling: 200 }).catch(() => {});
    await ev('__dbg.pause = true; __dbg.freeze = false');
    await pg.screenshot({ path: join(OUT, `${scene}-${cam}-${vn || 'new'}.png`), timeout: 120000 });
    console.log(scene, cam, vn, JSON.stringify(p));
  }
  await pg.close();
}
await writeFile(join(OUT, 'probe.json'), JSON.stringify(res, null, 1));
const k = (n) => (n / 1000).toFixed(0) + 'k';
console.log('\nсцена/камера | вариант | вызовов | треуг. | треуг. травы (вершин) | трава: закрашено (покрыто, слоёв) | земля: закрашено (покрыто)');
for (const [key, row] of Object.entries(res)) for (const [v, p] of Object.entries(row))
  console.log(`${key} | ${v} | ${p.typ[0]} | ${k(p.typ[1])} | ${k(p.grassTris)} (${k(p.grassVerts)}) | ${p.pxGrass ? k(p.pxGrass.frags) + ' (' + k(p.pxGrass.px) + ', ' + p.pxGrass.over + ')' : '-'} | ${p.pxGround ? k(p.pxGround.frags) + ' (' + k(p.pxGround.px) + ')' : '-'} | ${JSON.stringify(p.lights)}`);
if (logs.length) console.log(logs.slice(0, 10).join('\n'));
await br.close(); srv.close();
