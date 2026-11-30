// 27.11 UI: снимки до/после - стрелка онбординга над зелёным кругом (правка Лёши 18:16: "стрелки пониже") и подсказка
// управления (MOVE_HINT_LEARN). Шаг онбординга "плотницкая": дух в 3 ед. от круга, потом в круге оплаты (кружки и значок).
// Компьютер 1280x800 и телефон в портрете. Запуск: node tools/arrow-shots.mjs [before|after]. Снимки - shots/ui/<префикс>-arrow-*.png.
// Порт 8265 (PORT=... - другой).
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile, mkdir } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8265);
const PRE = process.argv[2] || 'after';
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
await mkdir(root + '/shots/ui', { recursive: true });
const PHONE = { screen: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' };
const DEV = { desk: { viewport: { width: 1280, height: 800 } }, port: { ...PHONE, viewport: { width: 390, height: 844 } }, };
let pg = null; const logs = [];
const ev = (s) => pg.evaluate(s);
const adv = (sec) => ev(`__dbg.advance(${sec})`);
async function shot(name) { await ev('__dbg.pause=false'); await pg.waitForTimeout(900); await pg.screenshot({ path: `${root}/shots/ui/${PRE}-${name}.png` }); await ev('__dbg.pause=true'); console.log('shot ui/' + PRE + '-' + name); }
async function go(x, z, r = 0.3) { await ev(`__dbg.spirit.seek(${x},${z},${r},true)`); for (let t = 0; t < 40; t += 0.5) { await adv(0.5); const s = await ev('__dbg.spirit.state()'); if (Math.hypot(s.x - x, s.z - z) <= r + 0.05) break; } await ev('__dbg.spirit.stop()'); await ev('__dbg.spirit.settle(2)'); }
for (const [dn, dev] of Object.entries(DEV)) {
  const c = await br.newContext(dev); pg = await c.newPage();
  pg.on('pageerror', (e) => logs.push(dn + ': ' + String(e.stack || e).slice(0, 400)));
  await pg.goto(`http://localhost:${PORT}/index.html?lite&cycle&new`);
  await pg.waitForFunction('window.__ready === true', null, { timeout: 240000 });
  await ev('__dbg.hold=true; __dbg.ui.blur=0.35; __dbg.pause=true'); await ev('__dbg.spirit.birth()'); await adv(0.3);
  await shot(dn + '-arrow-0-born');
  await ev(`__dbg.regions.instant(__dbg.regions.byKey['village'].i)`); await adv(1);
  await ev(`(()=>{const E=__dbg.econ,S=E.S;S.people.filter(q=>q.kind==='tramp'&&S.camps[q.camp]&&S.camps[q.camp].key==='start').forEach(q=>{S.wallet.n++;E.hire(q.id);});})()`); await adv(1);
  const q = await ev(`(()=>{const E=__dbg.econ;const i=E.plots.findIndex((p,i)=>p.kind==='core'&&__dbg.spirit.plotType(i)==='carpentry');return E.plots[i];})()`);
  console.log('     шаг: ' + (await ev('__dbg.onboard.step')));
  await ev(`__dbg.spirit.place(${q.x + 0.4},${q.z + 3})`); await adv(0.4); await ev('__dbg.spirit.settle(2)'); await adv(0.2); await shot(dn + '-arrow-1-near');
  await ev(`__dbg.spirit.place(${q.x + 0.5},${q.z + 0.6})`); await adv(0.4); await ev('__dbg.spirit.settle(2)'); await adv(0.2); await shot(dn + '-arrow-2-pay');
  await c.close();
}
if (logs.length) { console.log('ошибки страницы:'); for (const l of logs) console.log('  ' + l); }
await br.close(); srv.close();
