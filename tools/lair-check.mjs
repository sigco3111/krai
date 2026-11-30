// 27.11 логово: высота земли под логовами и снимки каждого (до/после). node tools/lair-check.mjs [tag]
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
const PORT = +(process.env.PORT || 8266);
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
await ev(`__dbg.regions.regs.forEach((r)=>{ if (r.state===0 && !__dbg.regions.off(r)) __dbg.regions.instant(r.i); })`); await adv(3);
await ev('__dbg.setTime(40, true)'); await adv(0.5);
const L = await ev(`(()=>{ const out=[]; const lairs=__dbg.siege.lairsAt(); for (const q of lairs) { const h=__dbg.height; let mn=1e9,mx=-1e9; for (let r=0.2;r<=1.0;r+=0.2) for (let k=0;k<16;k++){ const a=k/16*Math.PI*2, v=h(q.x+Math.cos(a)*r*0.85, q.z+Math.sin(a)*r*0.75); mn=Math.min(mn,v); mx=Math.max(mx,v); } const o=__dbg.siege.lairObj ? __dbg.siege.lairObj(q.key) : null; out.push({ key:q.key, x:q.x, z:q.z, rot:q.rot, vis:q.vis, y: o? +o.y.toFixed(3): null, hc:+h(q.x,q.z).toFixed(3), min:+mn.toFixed(3), max:+mx.toFixed(3) }); } return out; })()`);
for (const q of L) console.log(JSON.stringify(q));
for (const q of L) { if (!q.vis) continue; await ev(`(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(${q.x},__dbg.height(${q.x},${q.z})+0.25,${q.z});c.position.set(${q.x}+Math.sin(${q.rot})*2.6+0.8,t.y+1.5,${q.z}+Math.cos(${q.rot})*2.6);__dbg.controls.update();})()`); await shot('lair-' + q.key); }
console.log('logs', JSON.stringify(logs.slice(0, 8)));
await br.close(); srv.close(); process.exit(0);
