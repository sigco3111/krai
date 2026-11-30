// Экран загрузки в настоящем режиме (без ?lite): снимки заставки, кнопки "Играть" и игры после нажатия,
// доля на полосе прогресса по времени, звук до и после нажатия, смены ширины холста (каждая стирает холст).
export default async (pg, log) => {
  const t0 = Date.now(), T = () => ((Date.now() - t0) / 1000).toFixed(1) + 's', out = process.env.OUT || 'shots/load';
  await pg.evaluate(() => { window.__cw = []; const c = document.getElementById('scene'); let w = c.width; const loop = () => { if (c.width !== w) { window.__cw.push([w, c.width, window.__dbg ? window.__dbg.frames : -1]); w = c.width; } requestAnimationFrame(loop); }; requestAnimationFrame(loop); });
  await pg.waitForTimeout(300); await pg.screenshot({ path: out + '-0.png' }); log(T(), 'снимок заставки до запуска кода игры');
  let lastBar = '', shotMid = false;
  for (;;) {
    const st = await pg.evaluate(() => ({ bar: document.getElementById('load-bar').style.width, note: document.getElementById('load-note').textContent, play: !document.getElementById('btn-play').hidden, ready: document.body.classList.contains('ready'), loads: window.__dbg ? null : null })).catch(() => null);
    if (st && st.bar !== lastBar && (parseFloat(st.bar) - parseFloat(lastBar || '0') > 8 || st.play)) { log(T(), 'полоса', st.bar, st.note, st.ready ? 'ГОТОВО-РАНО' : ''); lastBar = st.bar; }
    if (st && !shotMid && parseFloat(st.bar) > 30 && !st.play) { shotMid = true; await pg.screenshot({ path: out + '-1.png' }); }
    if (st && st.play) break;
    if (Date.now() - t0 > 240000) { log('нет кнопки за 240 с'); return; }
    await pg.waitForTimeout(200);
  }
  await pg.waitForTimeout(500); await pg.screenshot({ path: out + '-2.png' });
  log(T(), 'кнопка видна; звук до нажатия:', JSON.stringify(await pg.evaluate(() => { const a = __dbg.life.audio; return { on: a.on, ac: a._dbg.ac ? a._dbg.ac.state : null, ready: !!window.__ready, frames: __dbg.frames }; })));
  await pg.click('#btn-play');
  await pg.waitForFunction('window.__ready === true', null, { timeout: 60000 });
  await pg.waitForTimeout(1500); await pg.screenshot({ path: out + '-3.png' });
  log(T(), 'после нажатия:', JSON.stringify(await pg.evaluate(() => { const a = __dbg.life.audio; return { on: a.on, ac: a._dbg.ac ? a._dbg.ac.state : null, ready: !!window.__ready, frames: __dbg.frames, overlay: getComputedStyle(document.getElementById('loading')).display }; })));
  const until = Date.now() + +(process.env.WATCH_MS || 0); let pr = '';
  while (Date.now() < until) { const p = await pg.evaluate(() => __dbg.pixelRatio.toFixed(2) + ' кадр ' + __dbg.frames); if (p.split(' ')[0] !== pr.split(' ')[0]) { log(T(), 'плотность картинки', p); pr = p; } await pg.waitForTimeout(300); }
  log('смены ширины холста за всё время:', JSON.stringify(await pg.evaluate(() => window.__cw)));
};
