// Ловит смену размера холста при старте: каждая смена ширины холста стирает его, и если она случилась после отрисовки кадра,
// на экране на один кадр остаётся пустой (чёрный) холст. Печатает время, ширину, плотность картинки, номер кадра.
export default async (pg, log) => {
  const t0 = Date.now(); let last = '';
  await pg.evaluate(() => { window.__cw = []; const c = document.getElementById('scene'); let w = c.width; const loop = () => { if (c.width !== w) { window.__cw.push([w, c.width, window.__dbg ? window.__dbg.frames : -1, Math.round(performance.now())]); w = c.width; } requestAnimationFrame(loop); }; requestAnimationFrame(loop); });
  while (Date.now() - t0 < +(process.env.PROBE_MS || 100000)) {
    const s = await pg.evaluate(() => { const c = document.getElementById('scene'); const d = window.__dbg; return [c.width, c.height, d ? d.pixelRatio.toFixed(2) : '-', d ? d.frames : 0].join(' '); }).catch((e) => 'ERR ' + e);
    const key = s.split(' ').slice(0, 3).join(' ');
    if (key !== last) { log(((Date.now() - t0) / 1000).toFixed(1) + 's', s); last = key; }
    await pg.waitForTimeout(150);
  }
  log('кадров', await pg.evaluate(() => window.__dbg && window.__dbg.frames), 'смены ширины холста:', JSON.stringify(await pg.evaluate(() => window.__cw)));
};
