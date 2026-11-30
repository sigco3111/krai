// Ночь у ворот: все участки построены, чудики подошли и колотят. Камера снаружи кольца смотрит на ворота участка 3 (запад)
(() => { const D = __dbg, S = D.siege.S, R = D.siege.RULES.ringR; for (let i = 0; i < S.plots.length; i++) D.siege.build(i, true); D.advance(0.5);
  D.siege.night(); D.advance(40); D.setTime(200, true); const p = S.plots[3], gx = Math.cos(p.angle) * R, gz = Math.sin(p.angle) * R, ox = Math.cos(p.angle), oz = Math.sin(p.angle);
  D.controls.target.set(gx * 0.97, 1, gz * 0.97); D.camera.position.set(gx + ox * 7 - oz * 2, 7.5, gz + oz * 7 + ox * 2); D.controls.update();
  return new Promise((r) => setTimeout(() => r(JSON.stringify(D.siege.state().walkers)), 2500)); })()
