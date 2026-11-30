// 27.11 UI: снимки до/после правок интерфейса по отзыву игрока 27.11 17:59 (плашка жителей FOLK_HUD, значок дани TRIBUTE_HINT,
// значки над кружками оплаты SLOT_ICONS). Компьютер 1280x800, телефон портрет 390x844 и ландшафт 844x390.
// Сцена: деревня и Западный лес подняты, наняты бродяги, стоят плотницкая, кузня и лесопилка с данью; дух у площадки дома
// (кружки оплаты), затем рядом с лесопилкой (дань), затем у стойки лука кузни.
// Запуск из папки island-check после сборки: node tools/ui-shots.mjs [префикс: before|after]. Снимки - shots/ui/<префикс>-*.png.
// Порт 8263 (PORT=... - другой).
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile, mkdir } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8263);
const PRE = process.argv[2] || 'after';
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
await mkdir(root + '/shots/ui', { recursive: true });
const PHONE = { screen: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' };
const DEV = { desk: { viewport: { width: 1280, height: 800 } }, port: { ...PHONE, viewport: { width: 390, height: 844 } }, land: { ...PHONE, viewport: { width: 844, height: 390 }, screen: { width: 844, height: 390 } } };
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
  for (const k of ['village', 'forestW']) await ev(`__dbg.regions.instant(__dbg.regions.byKey['${k}'].i)`); await adv(1);
  // наём стартовых бродяг, плотницкая, кузня, лесопилка с пильщиком
  await ev(`(()=>{const E=__dbg.econ,S=E.S;S.people.filter(q=>q.kind==='tramp'&&S.camps[q.camp]&&S.camps[q.camp].key==='start').forEach(q=>{S.wallet.n++;E.hire(q.id);});
    const core=(t)=>E.plots.findIndex((p,i)=>p.kind==='core'&&__dbg.spirit.plotType(i)===t);E.build(core('carpentry'),'carpentry');E.build(core('smithy'),'smithy');
    const si=E.plots.findIndex(p=>p.kind==='sawmill'&&p.land==='forestW');const id=E.build(si,'sawmill');const b=S.buildings.find(q=>q.id===id),p=S.people.find(q=>q.kind==='peasant'&&!q.role);if(p){p.role='sawyer';p.tool='saw';p.work=b.id;b.worker=p.id;p.task=null;}})()`);
  await adv(3);
  await ev(`(()=>{const S=__dbg.econ.S,b=S.buildings.find(q=>q.type==='sawmill');__dbg.spirit.cargo(b,2);})()`); await adv(0.6);
  // 1. у площадки дома: кружки оплаты
  const hp = await ev(`(()=>{const E=__dbg.econ;const i=E.plots.findIndex((p,i)=>p.kind==='core'&&__dbg.spirit.plotType(i)==='house'&&E.open().some(o=>o.id===i));return E.plots[i];})()`);
  await go(hp.x + 0.6, hp.z + 0.5, 0.15); await adv(0.6); await shot(dn + '-1-slots-house');
  // 2. у лесопилки с данью (в 3 ед.: значок над постройкой виден, дань ещё не забрана)
  const sw = await ev(`(()=>{const b=__dbg.econ.S.buildings.find(q=>q.type==='sawmill');return {x:b.storePos.x,z:b.storePos.z};})()`);
  await go(sw.x + 0.5, sw.z + 2.6, 0.2); await adv(0.6); await shot(dn + '-2-tribute');
  // 3. у стойки лука кузни: кружки и значок предмета
  const rk = await ev(`(()=>{const pl=__dbg.spirit.places(true).find(q=>q.key.startsWith('rack')&&q.type==='bow');return pl;})()`);
  if (rk) { await go(rk.x + 0.4, rk.z + 0.5, 0.15); await adv(0.6); await shot(dn + '-3-slots-bow'); }
  await c.close();
}
if (logs.length) { console.log('ошибки страницы:'); for (const l of logs) console.log('  ' + l); }
await br.close(); srv.close();
