// Тест руками 7, В2 (исполнитель В): копейщик вблизи - стоит, идёт, бежит, колет. Снимки shots/pt7/В/<TAG>spear-*.png.
// lab-rig.html (сборка: cd game && node build-lab-rig.mjs). Порт 8243
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8243);
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await br.newPage({ viewport: { width: 900, height: 700 } }); const logs = [];
pg.on('pageerror', (e) => logs.push(String(e).slice(0, 300)));
await pg.goto(`http://localhost:${PORT}/lab-rig.html?show=people&profs=spear,spear,spear,spear`, { timeout: 120000 });
await pg.waitForFunction('window.lab && lab.figs.length === 4', null, { timeout: 120000 }); await pg.waitForTimeout(1500);
const OUT = root + '/shots/pt7/В/' + (process.env.TAG || '');
if (process.env.GRIP) await pg.evaluate(`Object.assign(window.__spearGrip, ${process.env.GRIP})`);
const CL = ['idle', 'walk', 'run', 'spear_stab'], T = [0.5, 0.45, 0.3, 0.1];
await pg.evaluate(`(${JSON.stringify(CL)}).forEach((c,i)=>lab.clip(i,c))`);
// угол между плечом-локтем и локтем-кистью левой руки и где кисть относительно копья (мир)
const probe = `lab.figs.map((f)=>{ const B=f.v.bones, V=f.v.root.constructor; const a=B.LeftArm.getWorldPosition(new f.v.root.position.constructor()), b=B.LeftForeArm.getWorldPosition(new f.v.root.position.constructor()), c=B.LeftHand.getWorldPosition(new f.v.root.position.constructor());
  const u=b.clone().sub(a).normalize(), w=c.clone().sub(b).normalize(); const elbow=Math.round(Math.acos(Math.max(-1,Math.min(1,u.dot(w))))*180/Math.PI);
  const loc=f.v.root.worldToLocal(c.clone()); const h=f.v.root.worldToLocal(B.Hips.getWorldPosition(new f.v.root.position.constructor()));
  return f.v.name+': локоть '+elbow+'°, кисть от бёдер '+[loc.x-h.x,loc.y-h.y,loc.z-h.z].map((q)=>q.toFixed(3)).join(','); })`;
for (const [k, t] of [['a', 0], ['b', 0.25]]) {
  await pg.evaluate(`lab.at(0); (${JSON.stringify(T)}).forEach((t,i)=>{})`);
  await pg.evaluate(`(()=>{ const T=${JSON.stringify(T)}; lab.figs.forEach((f,i)=>{ f.v.play(f.clip,0); f.v.update(0); f.v.mixer.setTime(0); f.v.update(T[i]+${t}); f.v.update(0.0001); }); lab.render(); })()`);
  console.log(k + ' ' + (await pg.evaluate(probe)).join(' | '));
  for (let i = 0; i < 4; i++) {
    for (const [side, ang] of [['l', 1.3], ['f', 0.35]]) { await pg.evaluate(`lab.solo(${i}, ${ang}, 0.9, 0.3)`); await pg.screenshot({ path: OUT + 'spear-' + CL[i] + '-' + side + k + '.png' }); }
  }
}
if (logs.length) console.log('ошибки: ' + logs.join('\n'));
await br.close(); srv.close();
