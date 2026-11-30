// Справка по дорогам острова ?all: путь от выхода (из моря - пока земля логова под водой, из логова - когда поднята)
// до ворот и от ворот до костра, время при нынешних RULES; сколько шлёт каждое логово по ночам (правило 33)
import * as SR from '../game/src/siege-rules.js'; import { PATHS, height, levels } from '../game/src/terrain.js';
const R = SR.RULES, lines = SR.joinPaths(PATHS);
for (const [name, lv] of [['только долина', [3]], ['все земли', [3, 4, 5, 6, 7, 8]]]) {
  levels.fill(0); lv.forEach((i) => { levels[i] = 1; }); console.log(name);
  lines.forEach((l, i) => { for (const fromLair of [false, true]) { const r = SR.laneRoute(l, height, R, fromLair); if (!r || (fromLair && lv.length === 1)) continue;
    const toGate = r.ring - R.gateGap, after = r.len - R.stealR - r.ring; console.log(' ', i, fromLair ? 'из логова' : 'из моря  ', 'до ворот', toGate.toFixed(2), 'ед.', (toGate / R.speed).toFixed(1), 'с; от ворот до костра', after.toFixed(2), 'ед.', (after / R.speed).toFixed(1), 'с; бег назад', (r.len / R.fleeSpeed).toFixed(1), 'с'); } });
}
const row = (l) => Array.from({ length: 10 }, (_, i) => SR.lairCount(l, i + 1)).join(' ');
console.log('большое', row({ big: true })); console.log('малое на суше', row({ land: true })); console.log('малое под водой', row({}));
