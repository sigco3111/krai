// Баланс обороны без браузера: бот играет ночи 1-6 на настоящем острове (рельеф terrain.js, дороги и логова layout.js)
// по правилам дня (econ-rules.js), ночи (siege-rules.js) и обороны (defense-rules.js). Запуск: node tools/night-scenario.mjs balance [забегов]
// Бот "разумный": поднимает по земле в день (Восточный лес, мыс, берег, Западный лес, Водопой), после полуденных знаков
// ставит ворота ур. 1 на сторонах со знаками, утром чинит сломанные; сторожей к ночи N: 1, 2, 3, 3... (2-3 к 3-й ночи).
// Экономика не моделируется: вера у костра каждое утро 6 (её и крадут), инструменты бот докупает. Костёр в замере не гаснет
// (иначе ночи после проигрыша выпадают из счёта и варианты не сравнить): считаем ночи, когда деревню обнесли до огня.
// Сравниваем одно и то же (те же зёрна, тот же жребий) без сторожей, со сторожами и со сторожами и башнями у ворот с 4-й ночи.
import * as SR from '../game/src/siege-rules.js';
import * as E from '../game/src/econ-rules.js';
import * as D from '../game/src/defense-rules.js';
import { PATHS, height, levels, regIndex } from '../game/src/terrain.js';
import { LAY } from '../game/src/layout.js';

const DT = 1 / 15, NIGHTS = 6, RAISE = ['forestE', 'east', 'beach', 'forestW', 'pond'];
const lines = SR.joinPaths(PATHS);
const CORE = LAY.plots.core.map((q) => ({ kind: 'core', land: 'village', x: q.x, z: q.z }));
const PH = (t) => (t < 150 ? 'day' : t < 170 ? 'dusk' : 'night');

function runOne(seed, { guards = (N) => 0, towersFrom = 99 } = {}) {
  levels.fill(0); levels[regIndex('village')] = 1;
  let sea = [], land = [];
  const routes = (lane, fromLair) => (fromLair ? land[lane] : sea[lane]);
  const reroute = () => { sea = lines.map((l) => SR.laneRoute(l, height, SR.RULES, false)); land = lines.map((l) => SR.laneRoute(l, height, SR.RULES, true)); };
  reroute();
  const ES = E.createState({ plots: CORE, fire: { x: 0, z: 0 }, totem: { x: LAY.totem.x, z: LAY.totem.z }, tent: { x: 0, z: -1.5 }, lands: { village: true }, faith: { n: 6, ripe: 0 }, seed }, { ...E.RULES, startPeople: 6 });
  const S = SR.createState(LAY.ring1.gates.map((g) => Math.atan2(g.z, g.x)), LAY.ring1.sideOf, { seed });
  SR.updateLand(S, height);
  const DS = D.createDefense();
  const env = { routes, targets: () => E.nightTargets(ES), take: (t) => E.nightTake(ES, t), hit: (t) => E.nightHit(ES, t), canDouse: () => false };
  const out = { nights: [] };
  let dayT = 0, began = false, phase = 'day';
  // утро дня N: земля, вера, ремонт, люди с ролями
  function morning(N) {
    const k = RAISE[N - 1];
    if (k) { levels[regIndex(k)] = 1; reroute(); SR.setLairLand(S, k, true); }
    ES.wallet.n = 6; ES.wallet.ripe = 0;
    for (const p of S.plots) if (p.state === 'broken') { p.state = 'built'; p.dmg = 0; }
    // люди: держим 6 жителей (выбитых в бродяги заменяем), сторожей - сколько хочет бот, остальные плотники
    for (const p of ES.people) if (p.kind === 'tramp') { p.kind = 'peasant'; p.camp = -1; p.task = null; p.x = 0.5; p.z = 0.5; }
    const want = guards(N), P = ES.people.filter((p) => p.kind === 'peasant');
    P.forEach((p, i) => { if (i < want) { p.role = 'guard'; p.tool = 'sling'; } else { p.role = 'carpenter'; p.tool = 'hammer'; } p.work = null; });
    if (N >= towersFrom) for (const t of DS.towers) if (t.kind === 'gate' && S.plots[t.side].state === 'built' && t.state === 'none') { t.state = 'built'; t.t = t.need; }
  }
  // после полудня: ворота на сторонах со знаками (сразу готовыми - плотники успевают, вера не считается)
  function gates() {
    for (const l of S.lairs) if (l.sign && !l.cleared) for (const r of l.roads) { const p = S.plots[S.sideOf[r]]; if (p.state === 'none') { p.state = 'built'; p.level = 1; p.dmg = 0; } }
    if (S.night + 1 >= towersFrom) for (const t of DS.towers) if (t.kind === 'gate' && S.plots[t.side].state === 'built' && t.state === 'none') { t.state = 'built'; t.t = t.need; }
  }
  morning(1);
  let night = 0, gatesAtDusk = [];
  for (let step = 0; night < NIGHTS || S.isNight; step++) {
    dayT += DT; if (dayT >= 270) dayT -= 270;
    const ph = PH(dayT);
    if (ph === 'day') {
      if (S.isNight) {
        SR.dawn(S); const L = S.last;
        const broke = gatesAtDusk.filter((i) => S.plots[i].state === 'broken').length;
        out.nights.push({ N: L.night, came: L.came, stolen: L.stolen, breach: L.breach.length, gates: gatesAtDusk.length, broke, killed: S.walkers.filter((w) => w.hits >= SR.RULES.hitsToKill).length, bare: E.canDouse(ES), tools: ES.people.filter((p) => p.tool).length });
        S.walkers = S.walkers.filter((w) => w.state !== 'gone' && w.state !== 'dead');
        if (night < NIGHTS) morning(night + 1);
      }
      began = false;
      if (dayT >= 75 && S.drawn !== S.night + 1) { SR.noonDraw(S); gates(); }
    } else if (!began && dayT >= 170 - SR.RULES.emergeS) {
      began = true; gatesAtDusk = S.plots.filter((p) => p.state === 'built').map((p) => p.i);
      S.walkers = []; SR.beginNight(S); night = S.night;
    }
    phase = ph;
    E.step(ES, DT, { dayT, phase: ph });
    D.step(DS, S, ES, DT, { routes });
    SR.step(S, DT, env);
    E.moveStraight(ES, DT);
    if (night >= NIGHTS && !S.isNight) break;
  }
  return out;
}

export async function balance(n = 200) {
  const CFG = [
    ['без сторожей', { guards: () => 0 }],
    ['сторожа 1-2-3', { guards: (N) => Math.min(3, N) }],
    ['сторожа + башни у ворот с 4-й ночи', { guards: (N) => Math.min(3, N), towersFrom: 4 }],
  ];
  const t0 = Date.now();
  console.log(`Баланс обороны: ${n} забегов на вариант, ночи 1-${NIGHTS}, ворота на сторонах со знаками, сторожа к ночи N: 1, 2, 3, 3...`);
  const res = {};
  for (const [name, cfg] of CFG) {
    const agg = Array.from({ length: NIGHTS }, () => ({ nights: 0, came: 0, stolen: 0, gates: 0, broke: 0, breach: 0, killed: 0, clean: 0, bare: 0 }));
    for (let s = 1; s <= n; s++) {
      const r = runOne(s, cfg);
      for (const q of r.nights) { const a = agg[q.N - 1]; if (!a) continue; a.nights++; a.came += q.came; a.stolen += q.stolen; a.gates += q.gates; a.broke += q.broke; a.breach += q.breach; a.killed += q.killed; if (!q.breach) a.clean++; if (q.bare) a.bare++; }
    }
    res[name] = { agg };
    console.log(`\n${name}`);
    console.log('ночь | чудиков | ворот | держатся | пробито сторон | убито | унесли | без прохода | обнесли всё');
    for (let i = 0; i < NIGHTS; i++) { const a = agg[i], k = a.nights || 1; console.log(`  ${i + 1}  | ${(a.came / k).toFixed(1).padStart(5)} | ${(a.gates / k).toFixed(1)} | ${a.gates ? (100 * (1 - a.broke / a.gates)).toFixed(0).padStart(3) + '%' : '  - '} | ${(a.breach / k).toFixed(2)} | ${(a.killed / k).toFixed(1).padStart(4)} | ${(a.stolen / k).toFixed(2)} | ${(100 * a.clean / k).toFixed(0).padStart(3)}% | ${(100 * a.bare / k).toFixed(0)}%`); }
    const T = agg.reduce((s, a) => ({ g: s.g + a.gates, b: s.b + a.broke, st: s.st + a.stolen, k: s.k + a.killed, n: s.n + a.nights }), { g: 0, b: 0, st: 0, k: 0, n: 0 });
    console.log(`  всего: ворота держатся ${(100 * (1 - T.b / T.g)).toFixed(0)}% ворото-ночей, ломают ${(T.b / T.n).toFixed(2)} за ночь, уносят ${(T.st / T.n).toFixed(2)} веры за ночь, убито ${(T.k / T.n).toFixed(1)} за ночь`);
  }
  console.log(`\n${((Date.now() - t0) / 1000).toFixed(0)} с`);
  return res;
}
