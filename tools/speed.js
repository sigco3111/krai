// Средняя скорость идущих жителей на экране, ед./с игрового времени: 20 с игры шагами по 1/30 с.
// Отдельно взрослые и дети; nolantClamp - доля кадров ходьбы, где скорость клипа шага упёрлась в нижний предел (ноги скользят)
(() => { const L = __dbg.life, F = L.folk, acc = { adult: [0, 0], kid: [0, 0] }; let clampN = 0, walkN = 0; __dbg.advance(5);
  for (let s = 0; s < 600; s++) { const before = F.map((v) => [v.x, v.z, v.alive && v.state === 'walk']); __dbg.tick(1 / 30);
    F.forEach((v, i) => { if (before[i][2] && v.state === 'walk') { const d = Math.hypot(v.x - before[i][0], v.z - before[i][1]); if (d < 0.5) { const a = acc[v.kid ? 'kid' : 'adult']; a[0] += d; a[1] += 1 / 30; }
      if (v.nolant) { walkN++; if (v.nolant.walk.timeScale <= 0.6001) clampN++; } } }); }
  const sp = (a) => +(a[0] / a[1]).toFixed(3);
  return { adult: sp(acc.adult), kid: sp(acc.kid), all: +((acc.adult[0] + acc.kid[0]) / (acc.adult[1] + acc.kid[1])).toFixed(3), nolantWalkFrames: walkN, nolantClampShare: +(clampN / Math.max(1, walkN)).toFixed(3) };
})()
