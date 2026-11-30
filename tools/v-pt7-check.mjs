// Тест руками 7, исполнитель В: проверка в браузере.
// gate3 - В3: ворота 3-го уровня меняют только ворота, частокол остаётся деревянным (снимки, число каменных сеток вне ворот);
// flags - В1: флажки ворот ур. 2 и 3 развеваются (вершины полотна меняются со временем), снимки;
// racks - В4: стойки мельницы Ржаного дола и дубовой лесопилки в витрине: видно, кружки духа, покупка. (В2 - tools/v-pt7-spear.mjs)
// Запуск из island-check после сборки: node tools/v-pt7-check.mjs [gate3,flags,racks]. Снимки - shots/pt7/В/<TAG>. Порт 8237 (PORT=...)
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile, mkdir } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8237);
const STEPS = (process.argv[2] || 'gate3,flags,racks').split(',');
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const OUT = root + '/shots/pt7/В/' + (process.env.TAG || '');
await mkdir(dirname(OUT + 'x'), { recursive: true });
let pg = null; const logs = []; let fails = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const ev = (s) => pg.evaluate(s);
const adv = (sec) => ev(`__dbg.advance(${sec})`);
async function open(q) {
  if (pg) await pg.close();
  pg = await br.newPage({ viewport: { width: 1280, height: 800 } });
  pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 600)));
  await pg.goto(`http://localhost:${PORT}/${process.env.PAGE || 'index.html'}?${q}`, { timeout: 150000, waitUntil: 'domcontentloaded' });
  await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 });
  await ev('__dbg.hold=true; __dbg.ui.blur=0; __dbg.pause=true');
  await ev('__dbg.spirit && __dbg.spirit.birth()'); await adv(0.2);
}
async function shot(name) { await ev('__dbg.pause=false'); await pg.waitForTimeout(700); await pg.screenshot({ path: OUT + name + '.png' }); await ev('__dbg.pause=true'); console.log('shot ' + name); }
// камера: смотрит на (x, y, z) с расстояния d, азимут az (рад, от +X), наклон el
const cam = (x, y, z, d, az, el = 0.45) => ev(`(()=>{const c=__dbg.camera,t=__dbg.controls.target;t.set(${x},${y},${z});c.position.set(${x}+Math.cos(${az})*Math.cos(${el})*${d},${y}+Math.sin(${el})*${d},${z}+Math.sin(${az})*Math.cos(${el})*${d});__dbg.controls.update();})()`);
const openPlots = () => ev(`__dbg.econ.open().filter((p)=>p.land==='village').map((p)=>({ id: p.id, kind: p.kind, type: __dbg.spirit.plotType(p.id), outer: Math.hypot(p.x,p.z) > 5 }))`);
async function village(q = 'lite&cycle&new') {
  await open(q);
  await ev(`__dbg.regions.instant(__dbg.regions.byKey.village.i)`); await adv(1.5);
  await ev(`__dbg.regions.regs.forEach((r)=>{ if (r.state===0 && !__dbg.regions.off(r)) __dbg.regions.instant(r.i); })`); await adv(1.5);
  let o = await openPlots();
  for (const t of ['carpentry', 'smithy', 'house']) { const p = o.find((q) => q.type === t && !q.outer); if (p) await ev(`__dbg.econ.build(${p.id}, '${t}')`); await adv(0.3); o = await openPlots(); }
  for (let i = 0; i < 4; i++) await ev(`__dbg.siege.build(${i}, true)`);
  await adv(1);
}
// уровень ворот руками (как после улучшения)
const setLv = (i, lv) => ev(`(()=>{const p=__dbg.siege.S.plots[${i}]; if(p.wicket) return false; p.level=${lv}; return true;})()`);
// каменные сетки в группе участка стены вне модели ворот: материал с картой stonebase
const stoneOutside = () => ev(`(()=>{ const sc=__dbg.scene||__dbg.world; let walls=0, stone=0; const st=__dbg.siege; const out=[];
  st.S.plots.forEach((p)=>{ if(p.state!=='built') return; out.push(p.i+':'+p.level+(p.wicket?'w':'')); });
  return out.join(' '); })()`);

async function gate3() {
  await village();
  const gates = await ev(`__dbg.siege.S.plots.map((p)=>({i:p.i, x:Math.cos(p.angle)*__dbg.siege.RULES.ringR, z:Math.sin(p.angle)*__dbg.siege.RULES.ringR, a:p.angle, wicket:!!p.wicket, state:p.state}))`);
  console.log('     участки: ' + gates.map((p) => p.i + (p.wicket ? 'w' : '') + ':' + p.state).join(' '));
  const main = gates.filter((q) => !q.wicket);
  // столкновения: отрезки поперёк кольца через каждые 10 градусов - закрыта ли стена (ночью ворота закрыты)
  const blockSig = () => ev(`(()=>{ const R=__dbg.siege.RULES.ringR, out=[]; for (let d=0; d<360; d+=10){ const a=d*Math.PI/180; out.push(__dbg.life.fenceBlocked(Math.cos(a)*(R-0.6),Math.sin(a)*(R-0.6),Math.cos(a)*(R+0.6),Math.sin(a)*(R+0.6))?1:0);} return out.join(''); })()`);
  const look = async (tag) => {
    for (const q of main) { await cam(q.x * 0.9, 0.5, q.z * 0.9, 7, q.a + 0.55, 0.3); await shot(tag + '-side-g' + q.i); }
    await cam(0, 0.5, 0, 15, 1.2, 1.35); await shot(tag + '-top');
  };
  const sw = async (tag) => { const r = await ev('__dbg.siege.stoneWalls()'); console.log('     ' + tag + ': ' + r.map((w) => w.i + (w.wicket ? 'w' : '') + ' ур' + w.level + ' ' + w.sig + (w.wave ? ' волна' : '')).join(' | ')); return r; };
  for (const q of main) await setLv(q.i, 2);
  await adv(1); await sw('ворота 2'); const b2 = await blockSig();
  await look('lv2');
  ok((await sw('lv2')).every((w) => !w.sig.includes('s')), 'ворота 2: камня нет');
  await setLv(main[0].i, 3); await adv(0.1);
  const mid = await sw('волна'); ok(mid.some((w) => w.wave), 'улучшение до 3 - волна по секциям');
  await adv(0.6); await cam(main[0].x * 0.9, 0.5, main[0].z * 0.9, 7, main[0].a + 0.55, 0.3); await shot('lv3a-wave');
  await adv(1.5);
  const one = await sw('одни ворота 3');
  ok(one.every((w) => !w.wave), 'волна кончилась');
  // половина кольца у ворот 3: всё, что ближе к ним по углу, - камень; другая половина - дерево
  const half = await ev(`(()=>{ const S=__dbg.siege.S, g=S.plots.filter((p)=>!p.wicket); const wrap=(d)=>Math.atan2(Math.sin(d),Math.cos(d)); return 1; })()`);
  ok(one.find((w) => w.i === main[0].i).sig.replace(/[AB]/g, '').split('').every((c) => c === 's'), 'участок ворот 3 - камень целиком');
  ok(one.find((w) => w.i === main[1].i).sig.split('').every((c) => c === 'w'), 'участок других ворот - частокол');
  ok(one.filter((w) => w.wicket).every((w) => w.sig.includes('s') && w.sig.includes('w')), 'глухие стены - наполовину камень, наполовину частокол');
  ok(one.filter((w) => w.wicket).every((w) => /A|B/.test(w.sig)), 'на стыке камня с частоколом - столб');
  await look('lv3-one');
  // стык камня с частоколом на глухих стенах: биссектриса между воротами со стороны глухой стены
  for (const w of gates.filter((q) => q.wicket)) {
    let a = Math.atan2(Math.sin(main[0].a) + Math.sin(main[1].a), Math.cos(main[0].a) + Math.cos(main[1].a));
    if (Math.cos(a - w.a) < 0) a += Math.PI;
    const R = 5.0; await cam(Math.cos(a) * R, 0.4, Math.sin(a) * R, 3.2, a + 0.7, 0.3); await shot('lv3-one-joint-out-' + w.i);
    await cam(Math.cos(a) * R, 0.4, Math.sin(a) * R, 3.2, a + Math.PI - 0.7, 0.35); await shot('lv3-one-joint-in-' + w.i);
  }
  ok((await blockSig()) === b2, 'столкновения стены те же: ' + b2);
  await setLv(main[1].i, 3); await adv(2.5);
  const both = await sw('обои ворота 3');
  ok(both.every((w) => /^[sAB]*$/.test(w.sig) && !/A|B/.test(w.sig)), 'обои ворота 3: всё кольцо камень, без лишних столбов');
  await look('lv3-both');
  ok((await blockSig()) === b2, 'столкновения стены те же');
  // ночь: закрыто, чудики ломают ворота 3 - пролом как раньше
  await ev('__dbg.setTime(175, true)'); await adv(2); console.log('     ночь: ' + (await ev('__dbg.siege.S.isNight')) + ' закрыто ' + (await ev('__dbg.siege.S.shut')));
  const br = await ev(`__dbg.siege.breakGate(${main[0].i}, 2)`); await adv(6);
  const st = await ev(`__dbg.siege.S.plots[${main[0].i}].state`); console.log('     пролом: ' + JSON.stringify(br) + ' -> ' + st);
  ok(st === 'broken', 'ворота 3 ломаются, как раньше');
  ok(!logs.length, 'без ошибок страницы');
}

async function flags() {
  await village();
  const gates = await ev(`__dbg.siege.S.plots.filter((p)=>!p.wicket).map((p)=>({i:p.i, x:Math.cos(p.angle)*__dbg.siege.RULES.ringR, z:Math.sin(p.angle)*__dbg.siege.RULES.ringR}))`);
  for (const [k, lv] of [[0, 2], [1, 3]]) if (gates[k]) await setLv(gates[k].i, lv);
  await adv(1);
  const probe = await ev(`__dbg.siege.flagProbe ? __dbg.siege.flagProbe() : null`);
  await adv(0.4);
  const probe2 = await ev(`__dbg.siege.flagProbe ? __dbg.siege.flagProbe() : null`);
  console.log('     флаги: ' + JSON.stringify(probe) + ' -> ' + JSON.stringify(probe2));
  ok(probe && probe2 && probe.n > 0 && probe.sig !== probe2.sig, 'флажки ворот двигаются со временем');
  for (const [k, lv] of [[0, 2], [1, 3]]) if (gates[k]) { const q = gates[k]; await cam(q.x * 0.95, 1.0, q.z * 0.95, 3.2, Math.atan2(q.z, q.x) + 0.5, 0.25); await shot('flag-lv' + lv + '-a'); await adv(0.35); await shot('flag-lv' + lv + '-b'); }
}

async function spear() {
  await village();
  await ev(`__dbg.econ.S.wallet.n += 40`);
  await ev(`__dbg.econ.hire()`); await ev(`__dbg.econ.hire()`); await adv(3);
  const sm = await ev(`(()=>{const b=__dbg.econ.S.buildings.find((b)=>b.type==='smithy'); return b && b.id;})()`);
  const r = await ev(`__dbg.econ.buyAt(${sm}, 'spear')`); console.log('     копьё: ' + r); await adv(10);
  const id = await ev(`(()=>{const p=__dbg.econ.S.people.find((p)=>p.tool==='spear'); return p && p.id;})()`);
  ok(!!id, 'есть копейщик ' + id);
  if (!id) return;
  const pose = async (tag) => { const f = await ev(`(()=>{const v=__dbg.econ.fig(${id}); return v && {x:v.x, z:v.z, y:v.y||0, ry:v.ry||0, state:v.state, clip:v.clip};})()`); if (!f) return; await cam(f.x, 0.35, f.z, 1.6, -(f.ry || 0) + Math.PI / 2 + 0.9, 0.2); await shot('spear-' + tag); console.log('     ' + tag + ': ' + JSON.stringify(f)); };
  await pose('day');
}

// В4: стойки дальних полей - мельница Ржаного дола (коса) и дубовая лесопилка Старой рощи (пила): видно, кружки у духа
async function racks() {
  await open(process.env.SC || 'showcase&lite'); await ev('__dbg.spirit.freeCam = true'); await adv(3);
  await ev('__dbg.setTime(20, true)'); await adv(0.5);
  const info = await ev(`__dbg.econ.S.buildings.filter((b)=>b.type==='mill'||b.type==='oakmill').map((b)=>({id:b.id,type:b.type,state:b.state,x:+b.x.toFixed(2),z:+b.z.toFixed(2),rack:b.rack&&{tool:b.rack.tool,n:b.rack.n},rackPos:b.rackPos&&[+b.rackPos.x.toFixed(2),+b.rackPos.z.toFixed(2)],h:b.rackPos&&+__dbg.height(b.rackPos.x,b.rackPos.z).toFixed(2), dc:+Math.hypot(b.rackPos.x-b.x,b.rackPos.z-b.z).toFixed(2)}))`);
  console.log('     ' + JSON.stringify(info));
  for (const b of info) {
    await cam(b.rackPos[0], 0.4, b.rackPos[1], 4.2, Math.atan2(b.rackPos[1], b.rackPos[0]) + 0.5, 0.5); await shot('rack-' + b.type);
    await cam(b.rackPos[0], 0.3, b.rackPos[1], 9, Math.atan2(b.rackPos[1], b.rackPos[0]) - 0.3, 0.75); await shot('rack-' + b.type + '-far');
    // дух рядом со стойкой: кружки оплаты
    // в витрине инструмент уже лежит на стойке (стойка полна) - снимаем его, как будто работник ещё не куплен
    console.log('     до: ' + JSON.stringify(await ev(`(()=>{const b=__dbg.econ.S.buildings.find((q)=>q.id===${b.id}); return {n:b.rack.n, worker:b.worker, unemployed: __dbg.econ.S.people.filter((p)=>p.kind==='peasant'&&!p.tool).length};})()`)));
    await ev(`(()=>{const b=__dbg.econ.S.buildings.find((q)=>q.id===${b.id}); b.rack.n=0; b.rack.items=[]; b.rack.reserved=0; if (b.worker!==null) { const p=__dbg.econ.S.people.find((q)=>q.id===b.worker); b.worker=null; if(p){p.work=null; p.tool=null; p.role=null;} } })()`);
    await ev(`__dbg.spirit.place(${b.rackPos[0]}+0.45, ${b.rackPos[1]}+0.25)`); await adv(1.5);
    const pl = await ev(`__dbg.spirit.places().filter((p)=>p.key.startsWith('rack${b.id}:'))`);
    const cur = await ev('__dbg.spirit.cur()'), hint = await ev('__dbg.spirit.hint()');
    console.log('     дух у стойки ' + b.type + ': ' + JSON.stringify(pl) + ' cur ' + JSON.stringify(cur) + ' hint ' + JSON.stringify(hint));
    ok(pl.length > 0, b.type + ': стойка есть в местах духа');
    ok(hint.slots > 0, b.type + ': кружки оплаты у стойки видны (' + hint.slots + ')');
    await shot('rack-' + b.type + '-spirit');
    // покупка духом: держим пробел у стойки - инструмент на стойке (или его уже несут)
    const w0 = await ev('__dbg.spirit.state().n');
    await ev('__dbg.spirit.hold(true)'); await adv(4); await ev('__dbg.spirit.hold(false)'); await adv(0.5);
    const after = await ev(`(()=>{const b=__dbg.econ.S.buildings.find((q)=>q.id===${b.id}); return {n:b.rack.n, reserved:b.rack.reserved, worker:b.worker, faith:__dbg.spirit.state().n};})()`);
    console.log('     после покупки: ' + JSON.stringify(after) + ' вера была ' + w0);
    ok(after.n + after.reserved > 0 || after.worker !== null, b.type + ': дух купил инструмент у стойки');
  }
}

for (const s of STEPS) { try { await ({ gate3, flags, spear, racks })[s](); } catch (e) { ok(false, s + ': ' + String(e.stack || e).slice(0, 500)); } }
if (logs.length) { console.log('ошибки страницы:'); for (const l of logs.slice(0, 8)) console.log('  ' + l); }
console.log(fails ? `упало: ${fails}` : 'всё прошло');
await br.close(); srv.close(); process.exit(fails ? 1 : 0);
