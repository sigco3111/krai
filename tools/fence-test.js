// Частокол: все участки построены (поправка 3.3: 4). 1) житель изнутри идёт к точке за стеной (не у ворот): где он пересёк кольцо;
// 2) ночь: чудик ни разу не оказывается внутри кольца, пока его ворота целы; 3) ночью житель снаружи к костру не проходит.
(() => {
  const D = __dbg, S = D.siege.S, R = D.siege.RULES.ringR, L = D.life, out = {};
  for (let i = 0; i < S.plots.length; i++) D.siege.build(i, true); D.advance(0.5);
  out.plots = S.plots.map((p) => p.state).join(',');
  const gates = S.plots.map((p) => [Math.cos(p.angle) * R, Math.sin(p.angle) * R]);
  const nearGate = (x, z) => Math.min(...gates.map((g) => Math.hypot(x - g[0], z - g[1])));
  // точка за стеной: середина между воротами и краем участка, на 2.5 дальше кольца, на суше
  function behindWall() { for (const p of S.plots) { const a = (p.angle + p.a1) / 2, x = Math.cos(a) * (R + 2.5), z = Math.sin(a) * (R + 2.5); if (D.height(x, z) > 0.4) return { x, z, a, plot: p.i }; } }
  function walk(v, t, sec) {
    const s = { type: 'wander', x: t.x, z: t.z, r: 0, fx: t.x, fz: t.z }; L.goTo(v, s); const direct = L.fenceBlocked(v.x, v.z, t.x, t.z);
    const cross = []; let px = v.x, pz = v.z, inWall = 0;
    for (let k = 0; k < sec * 30 && v.spot === s; k++) { D.tick(1 / 30); const r0 = Math.hypot(px, pz), r1 = Math.hypot(v.x, v.z); if ((r0 < R) !== (r1 < R)) cross.push(+nearGate(v.x, v.z).toFixed(2)); if (Math.abs(r1 - R) < 0.15 && nearGate(v.x, v.z) > 0.62) inWall++; px = v.x; pz = v.z; }
    return { directBlocked: direct, crossings_dist_to_gate: cross, inWallFrames: inWall, end: [+v.x.toFixed(2), +v.z.toFixed(2)], endR: +Math.hypot(v.x, v.z).toFixed(2), act: v.spot && v.spot.type, distToTarget: +Math.hypot(v.x - t.x, v.z - t.z).toFixed(2) };
  }
  const pickIn = () => L.folk.find((v) => v.alive && !v.role && !v.shaman && !v.chief && v.act !== 'inside' && Math.hypot(v.x, v.z) < 5);
  const t1 = behindWall(); out.target = { x: +t1.x.toFixed(2), z: +t1.z.toFixed(2), plot: t1.plot };
  out.dayOut = walk(pickIn(), t1, 40);
  // днём обратно внутрь: от точки за стеной к костру
  const v2 = L.folk.find((v) => v.alive && Math.hypot(v.x, v.z) > R + 1 && !v.role); if (v2) out.dayIn = walk(v2, { x: 1.2, z: 1.2 }, 40);
  // ночь: чудики
  D.siege.night(); let minR = 99, insideIntact = 0, samples = 0, bodiesSeen = new Set();
  for (let k = 0; k < 100 * 30; k++) {
    D.tick(1 / 30);
    const B = new Map(D.siege.bodies().map((b) => [b.id, b]));
    for (const w of S.walkers) { const b = B.get(w.id); if (!b || !b.vis) continue; bodiesSeen.add(w.id); const p = S.plots[S.sideOf[w.lane]]; if (p.state !== 'built' || w.passed) continue; const r = Math.hypot(b.p[0], b.p[2]); samples++; minR = Math.min(minR, r); if (r < R) insideIntact++; }
  }
  out.chudiki = { came: S.came, bodies: bodiesSeen.size, samples, minRadius: +minR.toFixed(2), ringR: R, insideWhileGateIntact: insideIntact, plotsAtEnd: S.plots.map((p) => p.state).join(','), state: D.siege.state().walkers };
  // ночью снаружи к костру: ворота закрыты, проходов нет
  const v3 = L.folk.find((v) => v.alive && Math.hypot(v.x, v.z) > R + 0.8 && !v.role) || (() => { const v = pickIn(); v.x = t1.x; v.z = t1.z; return v; })();
  out.nightIn = walk(v3, { x: 1.2, z: 1.2 }, 30);
  return JSON.stringify(out);
})()
