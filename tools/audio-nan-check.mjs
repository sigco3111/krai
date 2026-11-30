// 27.11 звук: проверка "звук опять пропал" (сторож audio.js увидел "не число" и пересобрал контекст на 165-й секунде).
// Настоящая игра в Chromium без экрана, Web Audio с фейковым выводом: ?new, кнопка "Играть", игрок ходит духом
// (WASD, пробел, Shift), раз в 0.5 с опрашиваем __dbg.life.audio._dbg (why, rebuilds, clockStuck).
// Локатор: каждый узел, подключённый к шинам звука (mix, big, amb, out), получает свой анализатор с меткой звука
// (имя из audio.at, 'loop', 'sched', 'amb'); раз в 0.1 с ищем "не число" и пишем, у какой метки оно появилось первым.
// Запуск из папки island-check после сборки: node tools/audio-nan-check.mjs [секунд=330] [mode]
//   mode: play (по умолчанию) - ходить и платить; idle - стоять; rebuild - на 40-й секунде вызвать пересборку как от
//   сторожа и проверить, что звук вернулся по ближайшему нажатию.
// Порт 8231 (PORT=... - другой). В конце: rebuilds, why, первые "не числа" по меткам, live, состояние контекста.
import { createRequire } from 'node:module'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8231);
const SECS = +(process.argv[2] || 330), MODE = process.argv[3] || 'play', Q = process.env.Q || 'new';
const srv = http.createServer(async (rq, rs) => { try { const p = decodeURIComponent(rq.url.split('?')[0]); const d = await readFile(join(root, p)); rs.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' }); rs.end(d); } catch (e) { rs.writeHead(404); rs.end(); } }).listen(PORT);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...(process.env.AUTOPLAY ? ['--autoplay-policy=' + process.env.AUTOPLAY] : [])] });
const pg = await br.newPage({ viewport: { width: 1100, height: 700 } });
const logs = []; pg.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/404/.test(t)) logs.push(t.slice(0, 300)); if (/^\[nan\]/.test(t)) console.log(t); }); pg.on('pageerror', (e) => logs.push('pageerror: ' + String(e.stack || e).slice(0, 400))); pg.on('crash', () => console.log('PAGE CRASH')); pg.on('close', () => console.log('PAGE CLOSE'));
// локатор: метки узлов по connect
const INIT = () => {
  const W = window; W.__nan = { label: 'boot', taps: [], hits: [], first: null, edges: 0 };
  const conn = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (d, ...a) { const r = conn.call(this, d, ...a); if (d instanceof AudioNode) { W.__nan.edges++; if (W.__nan.pend) W.__nan.pend.push([this, d, W.__nan.label]); } return r; };
  W.__nan.pend = [];
  // SR=44100 - частота как у выхода Mac
  const SR = +'__SR__'; if (SR) { const AC = W.AudioContext; W.AudioContext = class extends AC { constructor(o) { super(Object.assign({}, o || {}, { sampleRate: SR })); } }; }
};
await pg.addInitScript(`(${INIT.toString().replace('__SR__', String(+(process.env.SR || 0)))})()`);
const ev = (s) => pg.evaluate(s);
// пик на выходе нового контекста: анализатор на out (раз в 50 мс, 3 с)
const peak = () => ev(`new Promise((ok) => { const d = __dbg.life.audio._dbg; if (!d.ac) return ok({ none: 1 }); const an = d.ac.createAnalyser(); an.fftSize = 2048; d.out.connect(an); const b = new Float32Array(2048); let pk = 0, nan = 0, n = 0;
  const id = setInterval(() => { an.getFloatTimeDomainData(b); for (const x of b) { if (!isFinite(x)) nan++; else pk = Math.max(pk, Math.abs(x)); } if (++n >= 60) { clearInterval(id); an.disconnect(); ok({ pk: +pk.toFixed(4), nan, st: d.ac.state, t: +d.ac.currentTime.toFixed(1), out: +d.out.gain.value.toFixed(2), mix: +d.mix.gain.value.toFixed(2), amb: +d.amb.gain.value.toFixed(2) }); } }, 50); })`);
await pg.goto(`http://localhost:${PORT}/index.html?${Q}`);
await pg.waitForFunction('(() => { const b = document.getElementById("btn-play"); return b && !b.hidden; })()', null, { timeout: 240000 });
await pg.click('#btn-play');
await pg.waitForFunction('window.__ready === true', null, { timeout: 180000 });
await pg.mouse.click(550, 350);   // жест: звук включается на первом нажатии
// метки: audio.at оборачиваем (вызовы идут через свойство объекта), frame - 'sched', pump эмбиента - 'amb'
await ev(`(() => { const A = __dbg.life.audio, N = window.__nan, at = A.at, fr = A.frame;
  A.at = function (n, ...r) { const o = N.label; N.label = n; try { return at.call(this, n, ...r); } finally { N.label = o; } };
  A.frame = function (...r) { const o = N.label; N.label = 'sched'; try { return fr.apply(this, r); } finally { N.label = o; } };
  N.label = 'amb';
  // опрос анализаторов
  setInterval(() => { const d = A._dbg; if (!d.ac) return; const bus = new Set([d.mix, d.big, d.amb, d.out]);
    for (const [s, t, l] of N.pend.splice(0)) { if (!bus.has(t) || s.context !== d.ac) continue; try { const an = d.ac.createAnalyser(); an.fftSize = 2048; s.connect(an); N.taps.push({ an, l, t0: d.ac.currentTime, buf: new Float32Array(2048), to: t === d.mix ? 'mix' : t === d.big ? 'big' : t === d.amb ? 'amb' : 'out' }); } catch (e) {} }
    const now = d.ac.currentTime;
    for (let i = N.taps.length - 1; i >= 0; i--) { const q = N.taps[i]; if (q.an.context !== d.ac) { N.taps.splice(i, 1); continue; }
      q.an.getFloatTimeDomainData(q.buf); let bad = false; for (let j = 0; j < q.buf.length; j++) if (!isFinite(q.buf[j])) { bad = true; break; }
      if (bad) { const h = { l: q.l, to: q.to, age: +(now - q.t0).toFixed(2), at: +(performance.now() / 1000).toFixed(1) }; if (N.hits.length < 40) { N.hits.push(h); console.log('[nan] ' + JSON.stringify(h)); } if (!N.first) N.first = h; try { q.an.disconnect(); } catch (e) {} N.taps.splice(i, 1); continue; }
      if (q.l !== 'loop' && q.l !== 'boot' && q.to !== 'out' && now - q.t0 > 12) { try { q.an.disconnect(); } catch (e) {} N.taps.splice(i, 1); } }
  }, 100); })()`);
// уже созданные в unlock узлы (до обёртки) - метка 'boot' (петли, эхо, зал)
const t0 = Date.now(); let lastW = -1, rebuildDone = false, keyI = 0;
const NAMES = ['chop','pick','tink','tinkW','plop','splash','talk','cheer','laugh','chant','drum','drumHi','stomp','step','trumpet','squeak','gull','serpent','geyser','rise','land','alarm','horn','tam','shake','faith','flute','crumble','build','pop','bell','bellTown','leaves','coin','spiritHit','coinsLost','spiritOut','spiritDeath','possess','chudikGrowl','chudikAttack','chudikHurt','chudikDeath','construct','forge','bowShot','spearThrust','birth','whoosh'];
const KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
while ((Date.now() - t0) / 1000 < SECS) {
  const s = (Date.now() - t0) / 1000;
  if (MODE === 'play' && Math.floor(s / 3) !== lastW) {
    lastW = Math.floor(s / 3); const k = KEYS[keyI++ % 4];
    await pg.keyboard.down(k); if (keyI % 3 === 0) await pg.keyboard.down('ShiftLeft'); await pg.waitForTimeout(700); await pg.keyboard.up('ShiftLeft'); await pg.keyboard.up(k);
    if (keyI % 2 === 0) { await pg.keyboard.down('Space'); await pg.waitForTimeout(900); await pg.keyboard.up('Space'); }
  }
  // heal: "не число" в голос, эхо, слой и прямо в выход (__dbg.life.audio._dbg.poison) - сторож лечит по месту, контекст тот же
  if (MODE === 'heal' && !rebuildDone && s > 35) {
    rebuildDone = true;
    console.log('заслон: ' + (await ev('__dbg.life.audio._dbg.fw')) + ', сторож: ' + (await ev('__dbg.life.audio._dbg.guard')));
    for (const kind of ['voice', 'echo', 'loop', 'master']) {
      const b = await ev('(() => { const d = __dbg.life.audio._dbg; return { rb: d.rebuilds, heals: d.heals }; })()');
      const ok = await ev(`__dbg.life.audio._dbg.poison('${kind}')`); await pg.waitForTimeout(4000);
      const a = await ev('(() => { const d = __dbg.life.audio._dbg; return { rb: d.rebuilds, heals: d.heals, why: d.why.slice(-3), fwHits: d.fwHits, st: d.ac.state }; })()');
      console.log(`${kind}: poison=${ok} ` + JSON.stringify(a) + ' был rebuilds ' + b.rb + ', heals ' + b.heals);
      console.log('   слышно после лечения: ' + JSON.stringify(await peak()));
    }
  }
  if (MODE === 'rebuild' && !rebuildDone && s > 40) {
    rebuildDone = true; const b = await ev('__dbg.life.audio._dbg.rebuilds');
    // "не число" в смеси: формирователь с кривой из NaN на постоянном сигнале - как испорченный фильтр
    await ev(`(() => { const d = __dbg.life.audio._dbg, ac = d.ac, c = ac.createConstantSource(), w = ac.createWaveShaper(); w.curve = new Float32Array([NaN, NaN, NaN]); c.connect(w); w.connect(d.mix); c.start(); window.__nanSrc = c; })()`);
    for (let i = 0; i < 12 && (await ev('__dbg.life.audio._dbg.rebuilds')) === b; i++) await pg.waitForTimeout(500);
    await pg.waitForTimeout(800); const st1 = await ev('(() => { const d = __dbg.life.audio._dbg; return { st: d.ac && d.ac.state, rebuilds: d.rebuilds, out: d.out && d.out.gain.value }; })()');
    console.log('после пересборки (до жеста): ' + JSON.stringify(st1) + ' было rebuilds ' + b);
    await pg.keyboard.press('KeyW'); await pg.waitForTimeout(1500);
    const st2 = await ev('(() => { const d = __dbg.life.audio._dbg; return { st: d.ac && d.ac.state, t: d.ac && d.ac.currentTime, rebuilds: d.rebuilds, out: d.out && +d.out.gain.value.toFixed(2), live: d.live, loops: d.loops }; })()');
    console.log('после нажатия W: ' + JSON.stringify(st2));
    await pg.waitForTimeout(4000); console.log('слышно ли (пик после сжатия за 3 с): ' + JSON.stringify(await peak()));
  }
  if (MODE === 'fire') {   // все звуки подряд через audio.at у слушателя, с крайними k
    await ev(`(() => { const A = __dbg.life.audio, d = A._dbg, L = d.L, N = ${JSON.stringify(NAMES)};
      for (let r = 0; r < 3; r++) { const n = N[(Math.random() * N.length) | 0], k = [undefined, 0, 0.3, 1, 1.3, 3, [78, 1], [196, 0.7], 6][(Math.random() * 9) | 0];
        A.at(n, L.x + (Math.random() - 0.5) * 4, L.z + (Math.random() - 0.5) * 4, n === 'tam' ? [[78, 124, 196][r], Math.random()] : k); } })()`);
  }
  await pg.waitForTimeout(MODE === 'fire' ? 150 : 500);
  const d = await ev('(() => { const d = __dbg.life.audio._dbg; return { rb: d.rebuilds, why: d.why.slice(), cs: d.clockStuck, st: d.ac && d.ac.state, live: d.live, t: d.ac ? +d.ac.currentTime.toFixed(1) : -1, taps: window.__nan.taps.length, born: __dbg.spirit && __dbg.spirit.born, n: __dbg.spirit && __dbg.spirit.state().n }; })()');
  if (Math.round(s) % 30 === 0 || d.rb) { if (!d.__p) console.log(`${s.toFixed(0)}s ` + JSON.stringify(d)); }
}
const fin = await ev('(() => { const d = __dbg.life.audio._dbg; return { rebuilds: d.rebuilds, heals: d.heals, fwHits: d.fwHits, fw: d.fw, why: d.why, state: d.ac && d.ac.state, t: d.ac && d.ac.currentTime, live: d.live, first: window.__nan.first, hits: window.__nan.hits.length, edges: window.__nan.edges }; })()');
console.log('ИТОГ ' + JSON.stringify(fin));
if (logs.length) console.log('ошибки страницы:\n  ' + logs.slice(0, 12).join('\n  '));
await br.close(); srv.close();
process.exit(fin.rebuilds ? 1 : 0);
