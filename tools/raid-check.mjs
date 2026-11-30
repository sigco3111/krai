// 27.11 поход: отряд из ~10 (лучники + копейщики) на логова - сбор (сколько дошло к старту), защитники (сколько и когда),
// колокол, обратный путь. node tools/raid-check.mjs tag lair1,lair2[:late] (late - поход стартует под вечер)
// Сборка в память из SRC (по умолчанию game/src; до правки - SRC=/home/claude/hunt-backup/src), свой порт.
// node tools/hunt-gates.mjs [tag] [lands=all|village]  -> shots/hunt/<tag>-*.png и сводка в консоль
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile, mkdir, writeFile } from 'node:fs/promises'; import { readFileSync } from 'node:fs'; import { extname, join } from 'node:path';
const root = '/home/claude/island-check', SRC = process.env.SRC || root + '/game/src', TAG = process.argv[2] || 'after', LIST = (process.argv[3] || 'beach,forestW').split(','), BOWS = +(process.env.BOWS || 5);
const req = createRequire(root + '/game/package.json'); const { build } = req('esbuild');
const req2 = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = req2('playwright');
const res = await build({ entryPoints: [SRC + '/main.js'], bundle: true, format: 'iife', minify: false, target: 'es2020', write: false, logLevel: 'error', nodePaths: [root + '/game/node_modules'], define: { 'import.meta.url': 'document.baseURI' }, loader: { '.glb': 'base64', '.jpg': 'base64' } });
const js = res.outputFiles[0].text.replaceAll('</script', '<\\/script');
const html = readFileSync(SRC + '/index.html', 'utf8'); const i0 = html.indexOf('<script>requestAnimationFrame'), j0 = html.indexOf('</script>', i0) + 9;
const page = html.slice(0, i0) + '<script>window.__boot=function(){' + js + '};requestAnimationFrame(function(){setTimeout(window.__boot,40);});</script>' + html.slice(j0);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const PORT = +(process.env.PORT || 8267);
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
await ev(`__dbg.regions.regs.forEach((r)=>{ if (r.state===0 && !__dbg.regions.off(r)) __dbg.regions.instant(r.i); })`); await adv(1.5);
const openPlots = () => ev(`__dbg.econ.open().filter((p)=>p.land==='village').map((p)=>({ id: p.id, kind: p.kind, type: __dbg.spirit.plotType(p.id), outer: Math.hypot(p.x,p.z) > 5 }))`);
let o = await openPlots();
for (const t of ['carpentry', 'smithy', 'house', 'house']) { const p = o.find((q) => q.type === t && !q.outer) || o.find((q) => q.type === t); if (p) await ev(`__dbg.econ.build(${p.id}, '${t}')`); await adv(0.3); o = await openPlots(); }
for (let i = 0; i < 4; i++) await ev(`__dbg.siege.build(${i}, true)`);
await ev(`__dbg.econ.S.wallet.n += 200`);
for (let k = 0; k < 40; k++) { await ev(`__dbg.econ.hire()`); await adv(2); if (await ev(`__dbg.econ.S.people.filter(p=>p.kind==='peasant').length`) >= 16) break; }
await adv(10);
const mk = () => ev(`(()=>{ const P=__dbg.econ.S.people.filter(p=>p.kind==='peasant'); const G=P.filter(p=>p.role==='guard'&&p.tool); const need=12-G.length; const F=P.filter(p=>!p.role&&p.kind==='peasant').slice(0,Math.max(0,need)); F.forEach((p,i)=>{ const sp=(G.length+i)%3===2; p.role='guard'; p.tool=sp?'spear':'bow'; p.task=null; }); const A=P.filter(p=>p.role==='guard'&&p.tool); return { bows:A.filter(p=>p.tool==='bow').length, spears:A.filter(p=>p.tool==='spear').length }; })()`);
console.log('стража:', JSON.stringify(await mk()));
await ev(`window.__dv=[]; (()=>{const D=__dbg.siege.defense.D; const o=D.events.push.bind(D.events); D.events.push=(...a)=>{for(const e of a) if(['raid','gathered','siege','knock','knockHit','defSwing','defender','cleared','raidFail','sortie','retFight','retHome'].includes(e.type)) window.__dv.push({ ...e, at: +__dbg.econ.S.dayT.toFixed(1), ph: __dbg.econ.S.phase }); return o(...a);};})()`);
const results = [];
for (const item of LIST) {
  const [key, mode] = item.split(':');
  await ev('__dbg.siege.day()'); await ev("__dbg.siege.S.walkers.forEach((w)=>{ w.state='gone'; })");
  console.log('стража:', JSON.stringify(await mk()));
  await ev(`__dbg.setTime(${mode === 'late' ? 105 : 12}, true)`); await adv(20);   // разбрелись (охота)
  const big = await ev(`!!(__dbg.siege.S.lairs.find(l=>l.key==='${key}')||{}).big`);
  if (big) await ev(`__dbg.siege.S.lairs.forEach(l=>{ if(!l.big) l.cleared=true; })`);
  await ev(`(()=>{ const l=__dbg.siege.S.lairs.find(l=>l.key==='${key}'); l.shown=true; l.cleared=false; })()`);
  await ev('__dbg.econ.S.wallet.n += 10');
  await ev('window.__dv=[]');
  const pos = await ev(`__dbg.econ.S.people.filter(p=>p.role==='guard'&&p.tool).map(p=>{ const v=__dbg.econ.fig(p.id); return [p.id, +v.x.toFixed(1), +v.z.toFixed(1)]; })`);
  const r0 = await ev(`__dbg.siege.defense.raid('${key}')`);
  const st0 = await ev('__dbg.siege.defense.state().raid');
  const mouth = await ev(`__dbg.siege.defense.mouth('${key}')`);
  const far = st0 ? Math.max(...pos.filter(([id]) => st0.squad.includes(id)).map(([, x, z]) => Math.hypot(x - mouth.rally.x, z - mouth.rally.z))) : 0;
  console.log(`поход ${key}${mode ? ' ' + mode : ''}: ${r0}, отряд ${st0 && st0.squad.length}, дальний до сбора ${far.toFixed(1)}`);
  let t = 0, maxDef = 0, shotDone = false, siegeShot = false, siegeN = 0; const nightAt = [];
  for (; t < 240; t += 1) {
    await adv(1);
    const s = await ev(`(()=>{ const r=__dbg.siege.defense.state().raid; const W=__dbg.siege.S.walkers.filter(w=>w.state==='defend'); return { r: r && { state:r.state, hits:r.hits, need:r.need, n:r.squad.length }, defs: W.length, ph: __dbg.econ.S.phase, ret: __dbg.siege.defense.D.ret ? __dbg.siege.defense.D.ret.ids.length : 0, out: __dbg.econ.S.people.filter(p=>p.role==='guard'&&p.tool&&Math.hypot(p.x,p.z)>5.3).length, wx: W.map(w=>[+w.x.toFixed(1),+w.z.toFixed(1)]) }; })()`);
    maxDef = Math.max(maxDef, s.defs);
    if (!shotDone && s.defs >= 1 && s.r && s.r.state === 'siege') { await adv(1); const w = s.wx[0]; await ev(`(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(${w[0]},__dbg.height(${w[0]},${w[1]})+0.3,${w[1]});c.position.set(${w[0]}+2.5,t.y+3.2,${w[1]}+4);__dbg.controls.update();})()`); await shot('raid-' + key + (mode || '') + '-def'); shotDone = true; }
    if (s.r && s.r.state === 'siege') siegeN++;
    if (siegeN === 4 && !siegeShot) { siegeShot = true; await ev(`(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set((${mouth.at.x}),__dbg.height((${mouth.at.x}),(${mouth.at.z}))+0.3,(${mouth.at.z}));c.position.set((${mouth.at.x})+((${mouth.toward.x})-(${mouth.at.x}))*1.6+1.5,t.y+3.4,(${mouth.at.z})+((${mouth.toward.z})-(${mouth.at.z}))*1.6+1.5);__dbg.controls.update();})()`); await shot('raid-' + key + (mode || '') + '-siege'); }
    if (s.ph !== 'day') nightAt.push(s);
    if (!s.r && !s.ret) break;
  }
  const evs = await ev('window.__dv');
  const sum = { key, mode: mode || 'day', squad: st0 && st0.squad.length, farToRally: +far.toFixed(1), gathered: evs.filter(e => e.type === 'gathered').map(e => `${e.n}/${e.of}@${e.t}s`), siegeAt: (evs.find(e => e.type === 'siege') || {}).at, defenders: evs.filter(e => e.type === 'defender').map(e => e.at), sorties: evs.filter(e => e.type === 'sortie').map(e => `${e.n}@${e.at}`), maxDefAtOnce: maxDef, knocks: evs.filter(e => e.type === 'knock').length, end: evs.filter(e => ['cleared', 'raidFail'].includes(e.type)).map(e => `${e.type}${e.why ? ':' + e.why : ''}@${e.at}${e.ph !== 'day' ? '(' + e.ph + ')' : ''}`), retFights: evs.filter(e => e.type === 'retFight').length, retHome: evs.filter(e => e.type === 'retHome').length, simS: t };
  console.log('ИТОГ ' + JSON.stringify(sum)); results.push(sum);
  await ev(`__dbg.siege.S.lairs.forEach(l=>{ l.cleared=false; })`);
}
await writeFile(OUT + TAG + '-raid.json', JSON.stringify(results, null, 1));
console.log('logs', JSON.stringify(logs.slice(0, 8)));
await br.close(); srv.close(); process.exit(0);
