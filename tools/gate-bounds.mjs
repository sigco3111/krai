// Справка: как держат ворота при разной прочности (без сторожей - их ещё нет). Ночи 1-4 по жребию правил, все земли,
// ворота на всех сторонах; сколько ворот сломано и сколько веры унесли. По 200 жребиев на ночь.
import * as SR from '../game/src/siege-rules.js'; import { PATHS, height, levels } from '../game/src/terrain.js'; import { LAY } from '../game/src/layout.js';
const lines = SR.joinPaths(PATHS), DT = 1 / 10;
levels.fill(0); [3, 4, 5, 6, 7, 8].forEach((i) => { levels[i] = 1; });
const sea = lines.map((l) => SR.laneRoute(l, height, SR.RULES, false)), land = lines.map((l) => SR.laneRoute(l, height, SR.RULES, true));
function night(n, R, seed) {
  const S = SR.createState(LAY.ring1.gates.map((g) => Math.atan2(g.z, g.x)), LAY.ring1.sideOf, { seed }); SR.updateLand(S, height, R);
  for (const l of S.lairs) if (!l.big) SR.setLairLand(S, l.key, true, { old: true });
  S.night = n - 1; S.plots.forEach((p) => { p.state = 'built'; p.level = 1; });
  const F = { n: 20 }, env = { routes: (i, f) => (f ? land[i] : sea[i]), targets: () => (F.n ? [{ key: 'faith', kind: 'faith', x: 0, z: 0 }] : []), take: () => (F.n > 0 ? (F.n--, { kind: 'faith' }) : null), canDouse: () => false };
  SR.beginNight(S, {}, R); let broken = 0; for (let t = 0; t < R.nightS + R.emergeS; t += DT) { SR.step(S, DT, env, R); broken += S.events.filter((e) => e.type === 'broken').length; S.events.length = 0; }
  return { broken, stolen: 20 - F.n };
}
for (const hp of [100, 150, 200]) { const R = { ...SR.RULES, gateHP: hp }; const out = [1, 2, 3, 4].map((n) => { let b = 0, s = 0; for (let k = 1; k <= 200; k++) { const r = night(n, R, k); b += r.broken; s += r.stolen; } return (b / 200).toFixed(2) + ' / ' + (s / 200).toFixed(1); });
  console.log('прочность', hp, '| ночи 1-4: сломано ворот / унесли веры (в среднем):', out.join(' | ')); }
