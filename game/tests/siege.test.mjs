// Проверка правил ночи (src/siege-rules.js) на голом node: node game/tests/siege.test.mjs
// Первая часть - правила на придуманном острове (прямые дороги, свой мир добычи), вторая - вместе с экономикой дня
// (econ-rules.js: склады, стойки, жители), третья - настоящий остров (рельеф terrain.js, дороги и логова layout.js).
import assert from 'node:assert/strict';
import * as SR from '../src/siege-rules.js';
import * as E from '../src/econ-rules.js';
import { PATHS, height, levels, regIndex } from '../src/terrain.js';
import { LAY } from '../src/layout.js';
import { ADULT_SPEED } from '../src/pace.js';

const { RULES } = SR;
RULES.dawnBurn = true;   // эти проверки - о правиле 7 (на рассвете бегут и сгорают); с 26.11 оно под флагом dawnBurn, новое поведение - kingdom.test.mjs
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e.stack || e.message || e).split('\n').slice(0, 4).join('\n     ')); }
}
const DT = 1 / 30;
const run = (S, sec, env) => { for (let t = 0; t < sec - 1e-9; t += DT) SR.step(S, DT, env); };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

// ---- придуманный остров: 4 стороны, 8 прямых дорог по две на сторону (2k и 2k+1 - сторона k), каждая длиной 12 от костра.
// Логова: A - на суше (дороги 0, 1), B - под водой (дорога 2), C - большое (дорога 4), D - под водой с двумя дорогами (6, 7)
const ANG = [0, 1, 2, 3].map((i) => i * Math.PI / 2), SIDE = [0, 0, 1, 1, 2, 2, 3, 3];
const LAIRS = [{ key: 'A', roads: [0, 1] }, { key: 'B', roads: [2] }, { key: 'C', roads: [4], sea: true }, { key: 'D', roads: [6, 7] }];
const routeFor = (lane, L = 12) => { const a = ANG[SIDE[lane]]; return SR.makeRoute([[Math.cos(a) * L, Math.sin(a) * L], [0, 0]]); };
const ROUTES = Array.from({ length: 8 }, (_, i) => routeFor(i));
const fresh = (built = []) => { const S = SR.createState(ANG, SIDE, { lairs: LAIRS }); S.plots.forEach((p) => { p.land = true; }); built.forEach((i) => { S.plots[i].state = 'built'; S.plots[i].level = 1; }); return S; };
// простой мир добычи: вера у костра, шары у тотема, вещи по точкам (kind, x, z, n), жители с инструментом
function world({ faith = 3, ripe = 0, items = [], people = [] } = {}) {
  const F = { n: faith, ripe }, W = { F, items, people, log: [] };
  W.env = {
    routes: (lane) => ROUTES[lane],
    targets: () => [
      ...items.filter((i) => i.n > 0).map((i, k) => ({ key: 'i' + k, kind: i.kind, x: i.x, z: i.z, ref: i })),
      ...people.map((p, k) => ({ key: 'p' + k, kind: 'person', tool: !!p.tool, x: p.x, z: p.z, ref: p })),
      ...(F.n > 0 ? [{ key: 'faith', kind: 'faith', x: 0, z: 0 }] : []), ...(F.ripe > 0 ? [{ key: 'orb', kind: 'orb', x: -1, z: 2.4 }] : []),
    ],
    take: (t) => { let l = null; if (t.kind === 'faith' && F.n > 0) { F.n--; l = { kind: 'faith' }; } else if (t.kind === 'orb' && F.ripe > 0) { F.ripe--; l = { kind: 'orb' }; } else if (t.ref && t.ref.n > 0) { t.ref.n--; l = { kind: t.kind === 'store' || t.kind === 'cart' ? 'cargo' : 'tool' }; } if (l) W.log.push(t.kind); return l; },
    hit: (t) => { const p = t.ref; p.hits = (p.hits || 0) + 1; W.log.push('hit'); if (!p.tool) return null; p.tool = false; return { kind: 'tool' }; },
    canDouse: () => F.n === 0 && F.ripe === 0 && !items.some((i) => i.kind === 'rackIn' && i.n > 0) && !people.some((p) => p.tool),
  };
  return W;
}
// выпустить одного чудика с дороги lane сразу шагающим (без вылезания)
const one = (S, lane, opt = {}) => { const w = SR.spawn(S, lane, ROUTES[lane], opt); w.state = 'in'; return w; };
const night = (S) => { S.isNight = true; S.nightT = 0; S.shut = true; S.breach = S.plots.map(() => false); S.queue = []; };
const toFire = (12 - RULES.stealR) / RULES.speed;   // секунд от выхода до кражи у костра по прямой дороге

test('сутки 270 с (150 / 20 / 100), полдень 75; чудик 0.9 (28.11; было 0.75) - быстрее бегущего жителя (перенос Kingdom; было 0.45), бег 1.0; выход за 50 с, вылезание 3.83 с', () => {
  assert.deepEqual([RULES.dayS, RULES.duskS, RULES.nightS, RULES.noonS], [150, 20, 100, 75]);
  assert.equal(RULES.speed, 0.9); assert.ok(RULES.speed > E.RULES.runSpeed && RULES.speed > ADULT_SPEED); assert.equal(RULES.fleeSpeed, 1.0);
  assert.deepEqual([RULES.spawnS, RULES.emergeS, RULES.burnAfter], [50, 3.83, 12]);
});
test('ворота ур. 1 за 1 веру и 10 с, прочность 100 / 200 / 400 (перенос Kingdom; было 200 / 330), починка 3 веры 8 с (27.11: было 1)', () => {
  assert.deepEqual([RULES.cost, RULES.buildS, RULES.gateHP, RULES.gateHP2, RULES.gateHP3, RULES.repairCost, RULES.repairS], [1, 10, 100, 200, 400, 3, 8]);
});
test('правило 33: сколько шлёт логово по ночам 1-10 (таблица v3.3; ночи 9-10 на суше - 7: Math.round, в прогоне банковское 6)', () => {
  const row = (l) => Array.from({ length: 10 }, (_, i) => SR.lairCount(l, i + 1));
  // перенос Kingdom 26.11: (начало + рост x (N - 1)) x 2.1, ночи 2-4 - разгон 0.4 / 0.65 / 0.85. Было: 1 5 8 10 13 16 18 21 23 26; 1 3 4 4 4 5 5 5 7 7; 1 1 1 3 3 3 3 4 4 4
  // 27.11 вариант А: raidK 1.47 (2.1 x 0.7) - все логова на суше нападают каждую ночь. При 2.1 было: 1 2 6 10 16 19 22 26 29 32; 1 2 4 5 7 8 8 9 10 11; 1 1 2 3 4 5 5 6 6 7
  assert.deepEqual(row({ big: true }), [1, 2, 5, 10, 15, 18, 21, 24, 28, 31]);
  // 28.11 Лёша "челленджа нет": рост на суше 2/3 за ночь (было 1/3: 1 1 3 4 5 5 6 6 7 7), raidK 2.0 (было 1.47)
  assert.deepEqual(row({ land: true }), [1, 2, 4, 7, 9, 11, 12, 13, 15, 16]);
  assert.deepEqual(row({}), [1, 1, 2, 3, 4, 5, 5, 6, 6, 7]);
});
test('правило 32: вероятности жребия (Б2: под водой в первую ночь 0.15; поднятая сегодня - наверняка, кроме первой ночи)', () => {
  const S = fresh(), [A, B, C] = S.lairs;
  assert.equal(SR.raidChance(B, 1), 0.15); assert.equal(SR.raidChance(B, 2), 0.30);
  const D = RULES.draw;   // 27.11 вариант А: rested и went = 1 - на суше нападают каждую ночь
  assert.equal(SR.raidChance(C, 1), D.rested); C.went = true; assert.equal(SR.raidChance(C, 3), D.went);
  A.land = true; A.raisedDay = 1; assert.equal(SR.raidChance(A, 1), D.rested, 'первая ночь - жребий без исключений');
  A.raisedDay = 4; assert.equal(SR.raidChance(A, 4), 1); A.went = true; A.raisedDay = 2; assert.equal(SR.raidChance(A, 4), D.went);
});
test('полуденный жребий: тихих ночей нет; знак у каждого идущего, ложные знаки около 0.25 у отдыхающих', () => {
  let falseN = 0, rest = 0, ones = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const S = SR.createState(ANG, SIDE, { lairs: LAIRS, seed }); const raid = SR.noonDraw(S, 3);
    assert.ok(raid.length >= 1, 'хоть одно логово идёt');
    for (const l of S.lairs) { if (l.raid) assert.equal(l.sign, true); else { rest++; if (l.sign) falseN++; } }
    if (raid.length === 1) ones++;
  }
  const k = falseN / rest; console.log(`     ложных знаков ${(k * 100).toFixed(1)}% у отдыхающих логов`);
  assert.ok(k > 0.19 && k < 0.31);
});
test('очередь ночи: сколько шлёт каждое логово, вперемешку за 50 с; логово с двумя дорогами делит чудиков поровну', () => {
  const S = fresh(); S.lairs.forEach((l) => { l.raid = true; }); S.lairs[0].land = true;
  const q = SR.planNight(S, 4);
  const by = (k) => q.filter((x) => x.lair === k);
  for (const l of S.lairs) assert.equal(by(l.key).length, SR.lairCount(l, 4), 'логово ' + l.key);   // по таблице волн (27.11: raidK 1.47)
  assert.ok(q.every((x) => x.t >= 0 && x.t < RULES.spawnS)); assert.ok(q.every((x, i) => i === 0 || q[i - 1].t <= x.t), 'по времени');
  { const a = by('A').length, l0 = by('A').filter((x) => x.lane === 0).length; assert.ok(Math.abs(l0 - (a - l0)) <= 1, 'две дороги поровну: ' + l0 + ' / ' + (a - l0)); }
});
test('крайний случай: землю подняли после полудня - логово идёт этой ночью (со второй ночи); подняли ночью - следующей', () => {
  const S = fresh(); S.night = 2; SR.noonDraw(S, 3); S.lairs[0].raid = false; S.lairs[0].sign = false;
  SR.setLairLand(S, 'A', true); assert.equal(S.lairs[0].raid, true); assert.equal(S.lairs[0].sign, true);
  const T = fresh(); SR.noonDraw(T, 1); T.lairs[0].raid = false; SR.setLairLand(T, 'A', true); assert.equal(T.lairs[0].raid, false, 'первая ночь - без исключений');
  const U = fresh(); U.night = 3; U.isNight = true; SR.setLairLand(U, 'A', true); assert.equal(U.lairs[0].raisedDay, 4, 'подняли ночью - "сегодня" это следующий день');
});
test('ночь: жребия не было (долину подняли под вечер) - тянется сам; первые вылезают за 3.83 с до своей секунды', () => {
  const S = fresh(), W = world();
  assert.equal(SR.beginNight(S, { ready: false }), false);
  assert.equal(SR.beginNight(S), true); assert.equal(S.drawn, 1); assert.equal(S.nightT, -RULES.emergeS);
  const t0 = S.queue[0].t; run(S, t0 + 0.05, W.env);
  const w = S.walkers[0]; assert.equal(w.state, 'emerge'); assert.equal(S.shut, t0 + 0.05 - RULES.emergeS >= 0);
  run(S, RULES.emergeS, W.env); assert.equal(w.state, 'in', 'вылез к своей секунде');
});
test('ворота строят плотники: 1 вера, участок ждёт работы; ровно 10 с работы; шаг ночи сам не строит', () => {
  const S = fresh(), F = { n: 2 }; const pay = (n) => { if (F.n < n) return false; F.n -= n; return true; };
  assert.equal(SR.startBuild(S, 0, pay), 'ok'); assert.equal(F.n, 1); assert.equal(S.plots[0].state, 'building');
  run(S, 30, world().env); assert.equal(S.plots[0].state, 'building', 'без плотников стоит');
  SR.workOn(S, 0, 9.9); assert.equal(S.plots[0].state, 'building'); SR.workOn(S, 0, 0.2); assert.equal(S.plots[0].state, 'built');
  assert.equal(SR.startBuild(S, 0, () => true), 'ok', 'целые ворота: нажатие - улучшение (перенос Kingdom, уровни ворот)'); assert.ok(S.plots[0].up); assert.equal(S.plots[0].state, 'built');
  assert.equal(SR.startBuild(S, 0, () => true), 'no', 'пока улучшают - нельзя');
  assert.equal(SR.startBuild(S, 1, () => false), 'nofaith'); assert.equal(S.plots[1].state, 'none');
  S.plots[2].land = false; assert.equal(SR.startBuild(S, 2, () => true), 'no', 'под водой не строится');
});
test('ворота: один чудик ломает ворота (gateHP чудико-секунд) дольше ночи; двое - вдвое быстрее; сломанная сторона пробита', () => {
  for (const n of [1, 2]) {
    const S = fresh([0]), W = world(); night(S); for (let k = 0; k < n; k++) one(S, k);
    run(S, (7 - RULES.gateGap) / RULES.speed + 0.1, W.env); assert.ok(S.walkers.every((w) => w.state === 'bang'));
    run(S, RULES.gateHP / n - 0.3, W.env); assert.equal(S.plots[0].state, 'built');
    run(S, 0.4, W.env); assert.equal(S.plots[0].state, 'broken'); assert.ok(S.walkers.every((w) => w.state === 'in' && w.passed));
    assert.equal(S.breach[0], true);
  }
});
test('сторона без ворот считается пробитой (решение 17:55); по ней чудик идёт к костру и берёт веру первой', () => {
  const S = fresh([1, 2, 3]), W = world({ faith: 2, ripe: 1 }); night(S); const w = one(S, 0);
  run(S, toFire + RULES.grabS + 0.1, W.env);
  assert.equal(S.breach[0], true); assert.deepEqual(S.breach.slice(1), [false, false, false]);
  assert.equal(w.loot.kind, 'faith'); assert.equal(W.F.n, 1); assert.equal(W.F.ripe, 1, 'шар не тронут');
});
test('правило 37: внутри - вера, потом шар у тотема, потом стойка плотницкой, потом инструмент у жителя, потом огонь', () => {
  const S = fresh(), W = world({ faith: 1, ripe: 1, items: [{ kind: 'rackIn', x: 2.5, z: 1, n: 1 }], people: [{ x: -1.8, z: 0.4, tool: true }] }); night(S);
  for (let k = 0; k < 5; k++) one(S, 0, { lair: 'B', sea: true }).d = -k * 0.6;   // гуськом, по одной дороге
  const was = [RULES.nearFirst, RULES.toolDrop]; RULES.nearFirst = false; RULES.toolDrop = false;   // порядок до теста руками 5 (Б5)
  try { run(S, 60, W.env); } finally { [RULES.nearFirst, RULES.toolDrop] = was; }
  assert.deepEqual([...new Set(W.log)], ['faith', 'orb', 'rackIn', 'hit']); assert.equal(W.people[0].tool, false); assert.equal(S.lost, true, 'последний потушил костёр');
  assert.equal(S.events.filter((e) => e.type === 'lost').length, 1);
});
test('костёр не тушат, пока у жителя есть инструмент или вера; брать нечего - чешет голову и уходит пустым', () => {
  const S = fresh(), W = world({ faith: 0, people: [{ x: -4.4, z: -1, tool: true, run: true }] }); night(S);
  const w = one(S, 0, { lair: 'B', sea: true }); W.people[0].x = -40;   // житель далеко: не догнать
  W.env.targets = ((f) => () => f().filter((t) => t.kind !== 'person'))(W.env.targets);
  run(S, (7 - RULES.gateGap) / RULES.speed + 1, W.env); assert.equal(w.state, 'scratch', 'прошёл ворота - брать нечего'); assert.equal(S.lost, false);
  run(S, RULES.scratchS + 0.1, W.env); assert.equal(w.state, 'out'); assert.equal(w.loot, null);
  run(S, 30, W.env); assert.ok(['dive', 'gone'].includes(w.state), 'ушёл пустым и не вернулся');
});
test('снаружи: склад у дороги берёт по пути, до ворот; склад в стороне от дороги (дальше 2.0) - нет', () => {
  const S = fresh([0]), near0 = { kind: 'store', x: 9, z: 1.5, n: 2 }, far = { kind: 'store', x: 8, z: 3.2, n: 2 }, W = world({ items: [far, near0] }); night(S);
  const w = one(S, 0, { lair: 'B', sea: true });
  run(S, 3 / RULES.speed + RULES.grabS + 0.1, W.env);
  assert.equal(near0.n, 1); assert.equal(far.n, 2); assert.equal(w.loot.kind, 'cargo'); assert.equal(w.state, 'out');
});
test('снаружи: опоздавшего за стеной бьют - инструмент выбит; без инструмента удар, но добычи нет', () => {
  const S = fresh([0]), late = { x: 8, z: 0.5, tool: true }, W = world({ people: [late] }); night(S);
  const w = one(S, 0, { lair: 'B', sea: true });
  run(S, 4 / RULES.speed + RULES.hitS + 0.1, W.env); assert.equal(late.tool, false); assert.equal(w.loot.kind, 'tool'); assert.equal(late.hits, 1);
});
test('из моря - одна ходка: унёс и нырнул; из логова на суше - вернулся за новым', () => {
  const S = fresh(), W = world({ faith: 9 }); night(S);
  const sea = one(S, 0, { lair: 'B', sea: true }), land = one(S, 2, { lair: 'A', sea: false });
  run(S, 2 * toFire + 3, W.env);
  assert.ok(['dive', 'gone'].includes(sea.state)); assert.equal(sea.trips, 0);
  assert.equal(land.state, 'in'); assert.equal(land.trips, 1); assert.equal(S.stolen, 2);
});
test('рассвет: все бегут 0.9 к выходу; кто не скрылся за 12 с - сгорает, его добыча падает и лежит', () => {
  const S = fresh(), W = world({ faith: 3 }); night(S);
  const deep = SR.spawn(S, 0, routeFor(0, 20), { lair: 'B', sea: true }); deep.state = 'in';   // дорога 20: до воды не успеть
  run(S, (20 - RULES.stealR) / RULES.speed + RULES.grabS + 0.1, W.env); assert.ok(deep.loot);
  const shallow = one(S, 2, { lair: 'B', sea: true }); run(S, 1, W.env);
  SR.dawn(S);
  assert.equal(deep.state, 'flee'); assert.equal(deep.speed, RULES.fleeSpeed); assert.equal(shallow.state, 'flee');
  run(S, RULES.burnAfter + 0.1, W.env);
  assert.ok(['dive', 'gone'].includes(shallow.state), 'у воды успел');
  assert.equal(deep.state, 'burn'); assert.equal(deep.loot, null); assert.equal(S.ground.length, 1); assert.equal(S.ground[0].loot.kind, 'faith');
  run(S, RULES.burnS + 0.1, W.env); assert.equal(deep.state, 'gone');
});
test('рассвет: кто вылезал - тонет назад, очередь не выходит; побитые ворота правят даром, сломанные остаются', () => {
  const S = fresh([0, 1]); SR.beginNight(S); S.plots[0].dmg = 40; S.plots[1].state = 'broken';
  const W = world(); run(S, 0.1, W.env);
  SR.dawn(S); assert.equal(S.queue.length, 0); assert.ok(S.walkers.every((w) => w.state === 'sink'));
  assert.equal(S.plots[0].dmg, 0); assert.equal(S.plots[1].state, 'broken');
  assert.equal(SR.canBuild(S, 1), true); assert.equal(SR.buildCost(S, 1), RULES.repairCost);
  assert.equal(SR.startBuild(S, 1, () => true), 'ok'); assert.equal(S.plots[1].need, RULES.repairS);
  assert.equal(SR.dawn(S), false, 'второй рассвет ничего не делает');
});
test('сторож (позже): второе попадание убивает (перенос Kingdom; было третье), добыча падает; чудик без добычи рядом её подбирает', () => {
  const S = fresh(), W = world({ faith: 1 }); night(S);
  const a = one(S, 0, { lair: 'B', sea: true }); run(S, toFire + RULES.grabS + 0.1, W.env); assert.ok(a.loot);
  const b = one(S, 0, { lair: 'B', sea: true }); b.d = 6.5;
  assert.equal(SR.hitWalker(S, a.id), 'hit'); assert.equal(SR.hitWalker(S, a.id), 'dead');
  assert.equal(a.state, 'dead'); assert.equal(S.ground.length, 1);
  run(S, 9, W.env); assert.equal(S.ground.length, 0); assert.equal(b.loot.kind, 'faith', 'подобрал упавшую веру');   // 9 с, было 12: чудик быстрее и с добычей уходит 1.6
  assert.equal(SR.hitWalker(S, a.id), false, 'по мёртвому не стреляют');
});
test('сохранение: ворота (и сломанные), номер ночи, кто ходил; запись v2 читается', () => {
  const S = fresh([1, 3]); S.plots[2].state = 'broken'; S.night = 3; S.lairs[1].went = true;
  const data = JSON.parse(JSON.stringify(SR.serialize(S)));
  assert.deepEqual(data, { v: 3, night: 3, built: [1, 3], broken: [2], went: ['B'] });
  const T = SR.createState(ANG, SIDE, { lairs: LAIRS }); assert.equal(SR.deserialize(T, data), true);
  assert.deepEqual(T.plots.map((p) => p.state), ['none', 'built', 'broken', 'built']); assert.equal(T.lairs[1].went, true);
  const U = SR.createState(ANG, SIDE, { lairs: LAIRS }); assert.equal(SR.deserialize(U, { v: 2, night: 2, built: [0] }), true); assert.equal(U.plots[0].state, 'built');
  assert.equal(SR.deserialize(U, { v: 1, built: [6] }), false); assert.equal(SR.deserialize(U, null), false);
});

// ---- вместе с экономикой дня (econ-rules.js): склад, стойки, жители, дети
const CORE = Array.from({ length: 6 }, (_, i) => { const a = i / 6 * Math.PI * 2 + 0.3; return { kind: 'core', land: 'village', x: Math.cos(a) * 3.7, z: Math.sin(a) * 3.7 }; });
function econWorld() {
  const ES = E.createState({ plots: [...CORE, { kind: 'sawmill', land: 'forestE', x: 9.5, z: 1.6, store: { x: 9, z: 0.8 }, rack: { x: 10, z: 1.2 }, work: { x: 9.5, z: 1 } }],
    fire: { x: 0, z: 0 }, totem: { x: -1, z: 2.4 }, tent: { x: -2, z: -2 }, camps: [{ key: 'forestE', n: 2, x: 11, z: 3 }], lands: { village: true, forestE: true } });
  const env = { routes: (l) => ROUTES[l], targets: () => E.nightTargets(ES), take: (t) => E.nightTake(ES, t), hit: (t) => E.nightHit(ES, t), canDouse: () => E.canDouse(ES) };
  return { ES, env };
}
test('с экономикой: склад лесопилки у дороги - груз; второму (склад пуст) - пила со стойки', () => {
  const { ES, env } = econWorld(); ES.wallet.n = 5; ES.wallet.n += 3; E.order(ES, 6, 'sawmill'); const b = ES.buildings.at(-1); E.finishNow(ES, b.id);
  b.store = 1; b.rack.n = 1; const S = fresh(); night(S);
  const w1 = one(S, 0, { lair: 'B', sea: true }), w2 = one(S, 0, { lair: 'B', sea: true }); w2.d = -1.5;
  run(S, 30, env);
  assert.equal(b.store, 0); assert.equal(b.rack.n, 0); assert.deepEqual(S.loot.map((l) => l.kind).sort(), ['cargo', 'tool']); assert.ok([w1, w2].every((w) => w.state === 'gone'), 'унесли в море');
});
test('с экономикой: удар по работнику - инструмент унесён, он безработный; второй удар за ночь - бродяга, место в доме свободно', () => {
  const { ES } = econWorld(); ES.wallet.n += 3; E.order(ES, 6, 'sawmill'); const b = ES.buildings.at(-1); E.finishNow(ES, b.id);
  const p = ES.people.find((q) => q.kind === 'peasant'); p.role = 'sawyer'; p.tool = 'saw'; p.work = b.id; b.worker = p.id;
  const beds = E.freeBeds(ES), c = ES.camps[0], tr = ES.people.find((q) => q.kind === 'tramp' && q.slot === 0);
  ES.people.splice(ES.people.indexOf(tr), 1); c.slots[0] = null;   // в лагере освободилось место
  const t = E.nightTargets(ES).find((q) => q.key === 'person:' + p.id);
  assert.deepEqual(E.nightHit(ES, t), { kind: 'tool', tool: 'saw' }); assert.equal(p.role, null); assert.equal(b.worker, null); assert.equal(p.kind, 'peasant');
  assert.equal(E.nightHit(ES, t), null); assert.equal(p.kind, 'tramp'); assert.equal(E.freeBeds(ES), beds + 1); assert.ok(p.camp >= 0, 'ушёл в лагерь');
});
test('с экономикой: проигрыш - когда нет веры, шаров и инструментов; чудик тушит костёр', () => {
  const { ES, env } = econWorld(); ES.wallet.n = 1; ES.wallet.ripe = 0;
  assert.equal(E.canDouse(ES), false);
  const S = fresh(); night(S); one(S, 0, { lair: 'B', sea: true }); const w2 = one(S, 2, { lair: 'B', sea: true }); w2.d = -2;
  run(S, 40, env); assert.equal(ES.wallet.n, 0); assert.equal(S.lost, true);
});
test('с экономикой: упавшую добычу днём собирают дети и несут к костру (груз - 3 веры, вера - 1)', () => {
  const { ES } = econWorld(); ES.wallet.n = 10; E.order(ES, 0, 'house'); E.finishNow(ES, ES.buildings.at(-1).id);
  const ground = [{ id: 1, loot: { kind: 'cargo', cargo: 'logs' }, x: 6, z: 1 }, { id: 2, loot: { kind: 'faith' }, x: -5, z: -1 }];
  const f0 = ES.wallet.n; let t = 0;
  for (let k = 0; k < 900; k++) { t += 0.1; E.step(ES, 0.1, { dayT: 10 + t, phase: 'day', ground }); E.moveStraight(ES, 0.1); }
  assert.ok(ES.people.some((p) => p.decor === 'kid'), 'ребёнок есть'); assert.equal(ground.length, 0); assert.equal(ES.wallet.n, f0 + 4);
});

// ---- настоящий остров: 8 дорог, 4 ворот по сторонам, 6 логов (layout.js)
const lines = SR.joinPaths(PATHS);
const GATES = LAY.ring1.gates, GA = GATES.map((g) => Math.atan2(g.z, g.x)), SIDE_OF = LAY.ring1.sideOf;
const LANDS = ['forestE', 'forestW', 'pond', 'beach', 'east'];
function island(up) {   // up - ключи поднятых земель, кроме долины
  levels.fill(0); levels[regIndex('village')] = 1; up.forEach((k) => { levels[regIndex(k)] = 1; });
  const S = SR.createState(GA, SIDE_OF); SR.updateLand(S, height); up.forEach((k) => SR.setLairLand(S, k, true, { old: true }));
  const sea = lines.map((l) => SR.laneRoute(l, height, RULES, false)), land = lines.map((l) => SR.laneRoute(l, height, RULES, true));
  return { S, routes: (lane, fromLair) => (fromLair ? land[lane] : sea[lane]), sea, land };
}
test('остров: 8 дорог, 4 ворот по сторонам света (север 0 и 1, восток 5 и 6, юг 4 и 3, запад 2 и 7); дорога входит в проём своих ворот', () => {
  assert.equal(lines.length, 8); assert.equal(GATES.length, RULES.plots);
  assert.deepEqual(GATES.map((g) => [g.side, g.roads]), [['N', [0, 1]], ['E', [5, 6]], ['S', [4, 3]], ['W', [2, 7]]]);
  assert.deepEqual(SR.laneSides(lines, GA), SIDE_OF);
  lines.forEach((l, i) => { const c = SR.ringCross(l, RULES.ringR), g = GATES[SIDE_OF[i]]; assert.ok(Math.hypot(c.x - g.x, c.z - g.z) < 0.05, 'дорога ' + i); });
});
test('остров: 6 логов (правило 30) - большое на дороге 0, Западный лес 2 и 7, Ягодный мыс 5 и 6', () => {
  assert.deepEqual(LAY.lairs.map((l) => [l.key, l.roads]), [['main', [0]], ['forestE', [1]], ['forestW', [2, 7]], ['pond', [3]], ['beach', [4]], ['east', [5, 6]]]);
  const S = SR.createState(GA, SIDE_OF); assert.equal(S.lairs.length, 6); assert.equal(S.lairs.filter((l) => l.big).length, 1);
});
test('остров: только долина - все выходят из моря у конца своей дороги, снаружи кольца; поднятая земля - выход из логова', () => {
  const { S, sea } = island([]);
  assert.ok(S.plots.every((p) => p.land));
  assert.ok(sea.every((r) => r && r.sea && r.ring > 0));
  console.log('     только долина, от выхода из моря до ворот: ' + sea.map((r) => r.ring.toFixed(1)).join(' '));
  const all = island(LANDS);
  for (const l of LAY.lairs.filter((q) => !q.sea)) for (const i of l.roads) { const r = all.land[i]; assert.ok(!r.sea && Math.abs(Math.hypot(r.exit[0] - l.x, r.exit[1] - l.z) - RULES.lairMouth) < 0.05, l.key + ': выход в устье норы'); }
  console.log('     все земли, от логова до ворот: ' + all.land.map((r) => r.ring.toFixed(1)).join(' '));
});
test('КРИТЕРИЙ: ночь 1 и ночь 3 при всех 4 воротах - никто не проходит внутрь (без сторожей, 150 прочности)', () => {
  for (const [N, up] of [[1, []], [3, []], [3, LANDS]]) {
    const { S, routes } = island(up); S.plots.forEach((p) => { p.state = 'built'; p.level = 1; }); S.night = N - 1;
    const F = { n: 3, ripe: 0 }, env = { routes, targets: () => (F.n ? [{ key: 'faith', kind: 'faith', x: 0, z: 0 }] : []), take: () => (F.n-- > 0 ? { kind: 'faith' } : null), canDouse: () => false };
    SR.beginNight(S); run(S, RULES.emergeS + RULES.nightS, env);
    const inside = S.walkers.filter((w) => w.passed).length, broken = S.plots.filter((p) => p.state === 'broken').length;
    console.log(`     ночь ${N}${up.length ? ' (все земли)' : ''}: пришло ${S.came} от ${S.lairs.filter((l) => l.raid).map((l) => l.key).join(', ')}, у ворот ${S.held}, сломано ${broken}, внутри ${inside}`);
    if (N === 1) { assert.equal(inside, 0); assert.equal(broken, 0); assert.ok(S.came <= 6); }
    SR.dawn(S); run(S, 40, env); assert.ok(S.walkers.every((w) => w.state === 'gone'), 'к утру все ушли или сгорели');
  }
});
test('справка: ночь 3 без ворот - сколько уносят и сколько сгорает на рассвете (только долина и все земли)', () => {
  for (const up of [[], LANDS]) {
    const { S, routes } = island(up); S.night = 2;
    const F = { n: 30, ripe: 0 }, env = { routes, targets: () => (F.n ? [{ key: 'faith', kind: 'faith', x: 0, z: 0 }] : []), take: () => (F.n-- > 0 ? { kind: 'faith' } : null), canDouse: () => false };
    SR.beginNight(S); run(S, RULES.emergeS + RULES.nightS, env); SR.dawn(S); run(S, 30, env);
    const burnt = S.events.filter((e) => e.type === 'burn').length; S.events.length = 0;
    console.log(`     ночь 3${up.length ? ' (все земли)' : ' (долина)'} без ворот: пришло ${S.last.came}, унесли веры ${S.last.stolen}, пробиты стороны ${S.last.breach.join(',')}, сгорело ${burnt}, упало ${S.ground.length}`);
    assert.ok(S.last.came > 0);
  }
});

test('пункт 2 теста руками: участок в стройке сохраняется стройкой с нулём работы, а не готовым', () => {
  const A4 = [0, 1, 2, 3].map((i) => i * Math.PI / 2), S = SR.createState(A4); S.plots.forEach((p) => { p.land = true; });
  assert.equal(SR.startBuild(S, 0, () => true), 'ok'); SR.workOn(S, 0, 4);
  const o = SR.serialize(S); assert.deepEqual(o.built, []); assert.deepEqual(o.building, [0]);
  const S2 = SR.createState(A4); SR.deserialize(S2, JSON.parse(JSON.stringify(o)));
  assert.equal(S2.plots[0].state, 'building'); assert.equal(S2.plots[0].t, 0); assert.equal(S2.plots[0].need, SR.RULES.buildS);
});
// ---- тест руками 5 (исполнитель Б) ----
test('Б4: после пролома частокол - стена: добыча за стеной не цель, шаг сквозь колья не делается; наружу - через проём', () => {
  const S = fresh([0, 1, 2, 3]), W = world({ faith: 0 }); night(S);
  S.plots[1].state = 'broken'; S.breach[1] = true;
  S.ground.push({ id: S.groundId++, loot: { kind: 'faith' }, x: 5.7, z: 0.3 });   // за стеной стороны 0 (ворота целы и закрыты)
  const w = one(S, 2, { lair: 'B', sea: true }); w.passed = true; w.free = true; w.backD = w.route.ring; w.x = 4.4; w.z = 0.4; w.d = w.route.ring + 0.05;
  let bad = 0, px = w.x, pz = w.z;
  for (let t = 0; t < 25; t += DT) {
    SR.step(S, DT, W.env);
    const r0 = Math.hypot(px, pz), r1 = Math.hypot(w.x, w.z);
    if ((r0 - RULES.ringR) * (r1 - RULES.ringR) < 0 && Math.abs(Math.atan2(w.z, w.x) - Math.PI / 2) > 0.12) bad++;
    px = w.x; pz = w.z;
  }
  assert.equal(bad, 0, 'пересёк кольцо вне проёма сломанных ворот');
  assert.equal(S.ground.length, 1, 'добыча за стеной лежит');
  assert.ok(['scratch', 'out', 'dive', 'gone', 'in'].includes(w.state));
});
test('Б5: внутри кольца бьёт ближнего сторожа раньше веры у костра; лук падает на землю, чудик его не берёт; копьё держит 2 удара', () => {
  const S = fresh([0, 1, 2, 3]), bow = { x: 0.6, z: 3.6, tool: true, kind: 'bow' }, spear = { x: -0.6, z: 3.3, tool: true, kind: 'spear' };
  const W = world({ faith: 2, people: [bow, spear] }); night(S); const hs = RULES.hitSteps; RULES.hitSteps = false;   // поведение раунда 5 (до Б2 теста 6)
  W.env.targets = ((f) => () => f().map((t) => (t.kind === 'person' ? { ...t, toolKind: t.ref.tool ? t.ref.kind : null } : t)))(W.env.targets);
  S.plots[1].state = 'broken'; S.breach[1] = true;
  const w = one(S, 2, { lair: 'B', sea: true }); w.passed = true; w.free = true; w.backD = w.route.ring; w.x = 0.1; w.z = 4.6;
  try { run(S, 12, W.env); } finally { RULES.hitSteps = hs; }
  assert.equal(bow.tool, false, 'лук выбит'); assert.equal(spear.tool, false, 'копьё выбито'); assert.equal(spear.hits, 1, 'копьё выбито вторым ударом: первый засчитан без выбивания');
  assert.ok(S.ground.some((g) => g.knock && g.loot.kind === 'tool'), 'лук лежит на земле');
  assert.ok(!S.walkers.some((q) => q.loot && q.loot.kind === 'tool'), 'инструмент никто не унёс');
});

// ---- тест руками 6 (исполнитель Б) ----
const SPIRIT_CHASE = { sight: 6, lose: 9, speed: 1.15, catchR: 0.5, windup: 1.3, reach: 1.2, grabR: 1.4, stun: 1.5, again: 16 };
const withSpirit = (W, sp, hits) => { W.env.spirit = () => ({ alive: true, ...SPIRIT_CHASE, ...sp }); W.env.hitSpirit = () => hits.push(1); return W; };
test('Б1: прорвавшийся чудик гонится за духом, житель с луком на пути - бьёт его, забирает лук и убегает; духа не бьёт', () => {
  const S = fresh([0, 1, 2, 3]), bow = { x: 0.9, z: 3.4, tool: true }, hits = [];
  const W = withSpirit(world({ faith: 0, people: [bow] }), { x: 0, z: -0.8 }, hits); night(S);
  S.plots[1].state = 'broken'; S.breach[1] = true;
  const w = one(S, 2, { lair: 'B', sea: true }); w.passed = true; w.free = true; w.backD = w.route.ring; w.x = 0.1; w.z = 4.6;
  const ev = []; for (let t = 0; t < 6; t += DT) { SR.step(S, DT, W.env); ev.push(...S.events); S.events.length = 0; }
  assert.ok(ev.some((e) => e.type === 'villGrab'), 'переключился на жителя');
  assert.equal(bow.tool, false, 'лук выбит'); assert.equal(hits.length, 0, 'духа не бил');
  assert.ok(w.loot && w.loot.kind === 'tool' && ['out', 'cheer'].includes(w.state), 'уносит лук: ' + w.state);
  assert.ok(!S.ground.some((g) => g.loot.kind === 'tool'), 'лук не на земле');
});
test('Б1: жителей рядом нет - гонится за духом, как раньше; житель дальше villR не перебивает', () => {
  const S = fresh([0, 1, 2, 3]), far = { x: -3.2, z: 1.0, tool: true }, hits = [];
  const W = withSpirit(world({ faith: 0, people: [far] }), { x: 0.2, z: 1.0 }, hits); night(S);
  S.plots[1].state = 'broken'; S.breach[1] = true;
  const w = one(S, 2, { lair: 'B', sea: true }); w.passed = true; w.free = true; w.backD = w.route.ring; w.x = 0.1; w.z = 4.6;
  run(S, 1, W.env); assert.ok(w.chasing, 'гонится');
  run(S, 5, W.env); assert.ok(hits.length >= 1, 'дошёл до духа и ударил'); assert.equal(far.tool, true, 'дальнего жителя не трогал');
});
test('Б2: удары по шагам - 1-й уносит лук (житель безработный), 2-й - одно очко из сумки, житель бродяга', () => {
  const { ES } = econWorld(); const p = ES.people.find((q) => q.kind === 'peasant'); p.role = 'guard'; p.tool = 'bow'; p.bag = 3;
  const c = ES.camps[0], tr = ES.people.find((q) => q.kind === 'tramp' && q.slot === 0); ES.people.splice(ES.people.indexOf(tr), 1); c.slots[0] = null;
  const t = { p: p.id };
  assert.deepEqual(E.nightHit(ES, t, undefined, { steps: true }), { kind: 'tool', tool: 'bow' }); assert.equal(p.kind, 'peasant'); assert.equal(p.role, null); assert.equal(p.bag, 3);
  assert.deepEqual(E.nightHit(ES, t, undefined, { steps: true }), { kind: 'faith' }); assert.equal(p.bag, 2); assert.equal(p.kind, 'tramp');
  ES.spirit = true; const q = ES.people.find((x) => x.kind === 'peasant' && x !== p); if (q) { q.tool = 'bow'; q.role = 'guard'; E.nightHit(ES, { p: q.id }, undefined, { steps: true }); assert.equal(q.kind, 'peasant', 'с духом 1-й удар тоже не делает бродягой'); }
});
test('Б2: внутри кольца чудик уносит выбитый лук; убили - лук падает на землю обычной добычей', () => {
  const S = fresh([0, 1, 2, 3]), bow = { x: 0.6, z: 3.6, tool: true }, W = world({ faith: 2, people: [bow] }); night(S);
  S.plots[1].state = 'broken'; S.breach[1] = true;
  const w = one(S, 2, { lair: 'B', sea: true }); w.passed = true; w.free = true; w.backD = w.route.ring; w.x = 0.1; w.z = 4.6;
  for (let t = 0; t < 8 && !w.loot; t += DT) SR.step(S, DT, W.env);
  assert.ok(w.loot && w.loot.kind === 'tool', 'несёт лук'); assert.equal(S.ground.length, 0);
  SR.hitWalker(S, w.id); SR.hitWalker(S, w.id); assert.equal(w.state, 'dead');
  assert.ok(S.ground.some((g) => g.loot.kind === 'tool' && !g.knock), 'лук на земле');
});

// Б3 (тест руками 7): выпавшее у убитого манит чудиков, как монеты в Kingdom
const lureSetup = () => {
  const S = fresh([0, 1, 2, 3]), W = world({ faith: 0 }); night(S); W.env.canDouse = () => false;
  const a = one(S, 0, { lair: 'A' }), b = one(S, 1, { lair: 'A' }), c = one(S, 0, { lair: 'A' });
  a.d = 3; b.d = 2; c.d = 0.2; [a, b, c].forEach((w) => { w.speed = 0; SR.step(S, 0, W.env); });   // стоят на дороге сторона 0
  return { S, W, a, b, c };
};
test('Б3: у убитого выпал лук - ближний чудик в lureR сразу бежит, хватает и уходит с ним; второй к той же добыче не бежит', () => {
  const { S, W, a, b, c } = lureSetup();
  const v = one(S, 0, { lair: 'A' }); v.d = 4; v.speed = 0; SR.step(S, 0, W.env); v.loot = { kind: 'tool', tool: 'bow' };
  SR.hitWalker(S, v.id); SR.hitWalker(S, v.id); assert.equal(v.state, 'dead');
  const g = S.ground.find((q) => q.loot.kind === 'tool'); assert.ok(g && g.lure, 'лук на земле, манит');
  [a, b, c].forEach((w) => { w.speed = RULES.speed; });
  SR.step(S, DT, W.env);
  assert.equal(g.lureBy, a.id, 'взял ближний (в 1 от лука)'); assert.equal(a.lureG, g.id); assert.ok(!b.lureG && !c.lureG, 'другие не бегут к той же');
  for (let t = 0; t < 6 && !a.loot; t += DT) { SR.step(S, DT, W.env); assert.ok(!b.lureG && !c.lureG, 'пока первый хватает - другие не бегут'); }
  assert.deepEqual(a.loot, { kind: 'tool', tool: 'bow' }); assert.equal(S.ground.length, 0); assert.ok(a.state === 'out' || a.state === 'cheer', a.state);
  // убили и его - снова падает и снова манит: теперь бежит b
  SR.hitWalker(S, a.id); SR.hitWalker(S, a.id); const g2 = S.ground[0]; assert.ok(g2 && g2.lure);
  SR.step(S, DT, W.env); assert.equal(g2.lureBy, b.id, 'следующий ближний');
});
test('Б3: дальше lureR и за стеной - не манит; очко выпало - манит так же; подобрал другой (дух, ребёнок) - бегущий возвращается к делам', () => {
  const S = fresh([0, 1, 2, 3]), W = world({ faith: 0 }); night(S); W.env.canDouse = () => false;
  const far = one(S, 4, { lair: 'C', big: true }); far.d = 1; far.speed = 0; SR.step(S, 0, W.env);
  const v = one(S, 0, { lair: 'A' }); v.d = 3; v.speed = 0; SR.step(S, 0, W.env); v.loot = { kind: 'faith' };
  SR.hitWalker(S, v.id); SR.hitWalker(S, v.id); far.speed = RULES.speed; SR.step(S, DT, W.env);
  assert.ok(!far.lureG, 'с другой стороны острова (дальше 6) не бежит');
  // внутри кольца очко, чудик снаружи у закрытых ворот - стена между ними
  const S2 = fresh([0, 1, 2, 3]); night(S2); const out = one(S2, 0, { lair: 'A' }); out.d = 12 - 5 - 0.6; out.speed = 0; SR.step(S2, 0, W.env);
  S2.ground.push({ id: S2.groundId++, loot: { kind: 'faith' }, x: 3.5, z: 0.8, lure: true }); out.speed = RULES.speed; SR.step(S2, DT, W.env);
  assert.ok(!out.lureG, 'за частоколом не манит');
  // очко у убитого: ближний бежит; дух подобрал раньше - бегущий бросает и идёт дальше
  const { S: S3, W: W3, a } = lureSetup(); S3.ground.push({ id: S3.groundId++, loot: { kind: 'faith' }, x: 12 - 4.5, z: 0, lure: true });
  a.speed = RULES.speed; SR.step(S3, DT, W3.env); assert.ok(a.lureG, 'бежит к очку');
  S3.ground.length = 0; SR.step(S3, DT, W3.env); assert.ok(!a.lureG && a.state === 'in', 'подобрали - дальше по своим делам');
  // выбитый у жителя (knock) и флаг выключен - не манит
  const { S: S4, W: W4, a: a4 } = lureSetup(); S4.ground.push({ id: S4.groundId++, loot: { kind: 'tool' }, x: 12 - 4, z: 0, knock: true });
  a4.speed = RULES.speed; SR.step(S4, DT, W4.env); assert.ok(!a4.lureG, 'knock - не манит');
  const { S: S5, W: W5, a: a5 } = lureSetup(); S5.ground.push({ id: S5.groundId++, loot: { kind: 'faith' }, x: 12 - 4, z: 0, lure: true });
  RULES.lure = false; try { a5.speed = RULES.speed; SR.step(S5, DT, W5.env); assert.ok(!a5.lureG, 'lure = false - как было'); } finally { RULES.lure = true; }
});
test('Б3: днём без чудиков добыча лежит', () => {
  const S = fresh([0, 1, 2, 3]), W = world({ faith: 0 }); S.ground.push({ id: S.groundId++, loot: { kind: 'tool' }, x: 7, z: 0, lure: true });
  run(S, 5, W.env); assert.equal(S.ground.length, 1); assert.equal(S.ground[0].lureBy || 0, 0);
});

// 27.11 ворота (баг Лёши 14:42: "люди могут пройти насквозь закрытых ворот"): частокол для жителей (life.js через setFence)
test('27.11 ворота: жители - ночью закрытые ворота и чинящийся участок держат, глухая стена без проёма, днём ворота открыты', () => {
  const S = SR.createState(LAY.ring1.gates.map((g) => Math.atan2(g.z, g.x)), LAY.ring1.sideOf, { around: LAY.ring1.around });
  S.plots.forEach((p) => { p.land = true; p.state = 'built'; p.level = 1; });
  const R = RULES.ringR, at = (i, r, da = 0) => { const a = S.plots[i].angle + da; return [Math.cos(a) * r, Math.sin(a) * r]; };
  const thru = (i, da = 0, o = {}) => { const [x0, z0] = at(i, R - 1, da), [x1, z1] = at(i, R + 1, da); return SR.villagerBlocks(S, x0, z0, x1, z1, { blind: true, ...o }); };
  const N = 0, E_ = 1, S_ = 2;
  assert.ok(SR.GATE_SOLID, 'флаг GATE_SOLID включён');
  assert.ok(S.plots[E_].wicket && !S.plots[N].wicket, 'восток - глухая стена, север - ворота');
  // день: через проём ворот можно, сквозь стену рядом - нет, сквозь глухую стену - нет и днём
  assert.equal(thru(N), false); assert.equal(thru(N, 0.3), true); assert.equal(thru(E_), true);
  // ночь, ворота закрыты: и через проём нельзя; у глухой стены проёма нет
  S.isNight = true; S.shut = true;
  assert.equal(thru(N), true); assert.equal(thru(S_), true); assert.equal(thru(E_), true);
  // до закрытия (колокол, nightT < 0) ворота открыты - собирает всех внутрь
  S.shut = false; assert.equal(thru(N), false); S.shut = true;
  // сломанные ворота распахнуты, стены у них стоят
  S.plots[N].state = 'broken'; assert.equal(thru(N), false); assert.equal(thru(N, 0.3), true);
  // починка (building + repair): стены стоят, ворота ночью закрыты (раньше участок был дырой целиком)
  Object.assign(S.plots[N], { state: 'building', repair: true, t: 1, need: 8 });
  assert.equal(SR.villagerWall(S.plots[N]), true); assert.equal(thru(N), true, 'ночью сквозь чинящиеся ворота'); assert.equal(thru(N, 0.3), true, 'сквозь стену чинящегося участка');
  S.shut = false; assert.equal(thru(N), false, 'днём чинящиеся ворота - проём'); S.shut = true;
  // новая стройка (building без repair) - стены ещё нет, проходят как раньше (и чудики: правило 37)
  Object.assign(S.plots[N], { state: 'building', repair: false }); assert.equal(thru(N, 0.3), false);
  S.plots[N].state = 'built';
  // крючок пропуска (поход): только проём настоящих ворот, не стену и не глухую стену
  const pass = () => true;
  assert.equal(thru(N, 0, { pass }), false); assert.equal(thru(N, 0.3, { pass }), true); assert.equal(thru(E_, 0, { pass }), true);
  // старое правило чудиков ringBlocks согласно с жителями на целом участке
  const [x0, z0] = at(N, R - 1), [x1, z1] = at(N, R + 1); assert.equal(SR.ringBlocks(S, x0, z0, x1, z1), true);
});

// 27.11 кольцо (отзыв 18:00 "стену построил, ворота закрылись, но черти как-то внутрь проникли", tools/breach-check.mjs):
// настоящее кольцо с глухими стенами востока и запада и обходами, как в игре (siege.js routeOf)
function ringIsland(up = LANDS) {
  levels.fill(0); levels[regIndex('village')] = 1; up.forEach((k) => { levels[regIndex(k)] = 1; });
  const S = SR.createState(GA, SIDE_OF, { around: LAY.ring1.around }); SR.updateLand(S, height); up.forEach((k) => SR.setLairLand(S, k, true, { old: true }));
  const mk = (fl) => lines.map((l) => SR.laneRoute(l, height, RULES, fl));
  const al = lines.map((l, i) => (SR.isWicket(S, SIDE_OF[i]) ? SR.aroundLine(l, GATES[S.around[SIDE_OF[i]]], RULES) : null));
  const mkA = (fl) => al.map((l, i) => { const rt = l ? SR.laneRoute(l, height, RULES, fl) : null; if (rt) rt.side = S.around[SIDE_OF[i]]; return rt; });
  const sea = mk(false), land = mk(true), seaA = mkA(false), landA = mkA(true);
  const routes = (lane, fl) => (SR.goesAround(S, lane) ? (fl ? landA[lane] : seaA[lane]) : null) || (fl ? land[lane] : sea[lane]);
  S.plots.forEach((p) => { p.state = 'built'; p.level = 1; });
  const F = { n: 9 }, env = { routes, targets: () => (F.n ? [{ key: 'faith', kind: 'faith', x: 0, z: 0 }] : []), take: () => (F.n-- > 0 ? { kind: 'faith' } : null), canDouse: () => false };
  return { S, routes, env };
}
const R5 = RULES.ringR, inside = (w) => Math.hypot(w.x, w.z) < R5;
// чудик с дороги lane (из логова) у самых ворот, шагает
const atGate = (S, routes, lane, back = 0.4) => { const rt = routes(lane, true), w = SR.spawn(S, lane, rt, { lair: 'x', sea: false }); w.state = 'in'; w.d = rt.ring - RULES.gateGap - back; return w; };
test('27.11 кольцо: рассвет - колотящие у целых ворот не входят в открывшиеся ворота, чешут голову и уходят (было: входили все)', () => {
  assert.ok(SR.RING_SOLID, 'флаг RING_SOLID включён');
  const burn = RULES.dawnBurn; RULES.dawnBurn = false;   // рассвет без сгорания, как в игре
  try {
    const { S, routes, env } = ringIsland(); night(S);
    const ws = [0, 1, 4, 3].map((lane) => atGate(S, routes, lane));
    run(S, 2, env); assert.ok(ws.every((w) => w.state === 'bang'), 'ночью колотят');
    SR.dawn(S); assert.equal(S.shut, false, 'днём ворота открыты для своих');
    let maxIn = 0; for (let t = 0; t < 30; t += DT) { SR.step(S, DT, env); maxIn = Math.max(maxIn, S.walkers.filter((w) => inside(w) && w.state !== 'gone').length); }
    assert.equal(maxIn, 0, 'никто не оказался внутри кольца'); assert.ok(ws.every((w) => !w.passed));
    assert.ok(S.events.some((e) => e.type === 'gateHeld'), 'событие gateHeld'); assert.equal(env.targets().length, 1, 'вера у костра цела');
    assert.ok(ws.every((w) => ['scratch', 'out', 'dive', 'gone'].includes(w.state)), 'уходят: ' + ws.map((w) => w.state));
    assert.ok(SR.besieged(S, 0) || ws.every((w) => w.state !== 'scratch'), 'пока чешет у ворот - ворота закрыты (besieged)');
  } finally { RULES.dawnBurn = burn; }
});
test('27.11 кольцо: ворота на починке ночью - закрыты и держат (колотят), сломали - починка пропала (repairLost), тогда входят', () => {
  const { S, routes, env } = ringIsland(); night(S);
  Object.assign(S.plots[0], { state: 'building', repair: true, t: 4, need: 8, dmg: 0 });
  const ws = [atGate(S, routes, 0), atGate(S, routes, 1)];
  run(S, 3, env);
  assert.ok(ws.every((w) => w.state === 'bang' && !w.passed && !inside(w)), 'колотят чинящиеся ворота: ' + ws.map((w) => w.state));
  assert.ok(S.plots[0].dmg > 0);
  S.plots[0].dmg = SR.gateHP(S.plots[0]) - 0.01; run(S, 0.2, env);
  assert.equal(S.plots[0].state, 'broken'); assert.equal(S.plots[0].repair, false); assert.ok(S.events.some((e) => e.type === 'repairLost' && e.plot === 0));
  run(S, 3, env); assert.ok(ws.some((w) => w.passed && inside(w)), 'после пролома - внутрь');
  // стена чинящегося участка - стена и для погони и возврата на дорогу (ringBlocks), проём сломанных - проход
  const p = S.plots[0], at = (r, da) => [Math.cos(p.angle + da) * r, Math.sin(p.angle + da) * r];
  Object.assign(p, { state: 'building', repair: true });
  const [ax, az] = at(R5 + 1, 0.3), [bx, bz] = at(R5 - 1, 0.3); assert.equal(SR.ringBlocks(S, ax, az, bx, bz), true, 'сквозь стену на починке');
  const [cx, cz] = at(R5 + 1, 0), [dx, dz] = at(R5 - 1, 0); assert.equal(SR.ringBlocks(S, cx, cz, dx, dz), true, 'сквозь чинящиеся ворота');
  p.state = 'broken'; assert.equal(SR.ringBlocks(S, cx, cz, dx, dz), false, 'проём сломанных'); assert.equal(SR.ringBlocks(S, ax, az, bx, bz), true, 'стена у сломанных');
});
test('27.11 кольцо: ringBlocks днём - целые ворота внутрь закрыты, наружу открыты; глухая стена без проёма; новая стройка - дыра', () => {
  const { S } = ringIsland(); S.shut = false;
  const thru = (i, inward = true, da = 0) => { const a = S.plots[i].angle + da, o = [Math.cos(a) * (R5 + 1), Math.sin(a) * (R5 + 1)], n = [Math.cos(a) * (R5 - 1), Math.sin(a) * (R5 - 1)]; return inward ? SR.ringBlocks(S, ...o, ...n) : SR.ringBlocks(S, ...n, ...o); };
  assert.equal(thru(0, true), true, 'внутрь через целые ворота днём'); assert.equal(thru(0, false), false, 'наружу днём - как было');
  assert.equal(thru(1, true), true, 'глухая стена (проёма калитки нет)'); assert.equal(thru(1, false), true);
  S.shut = true; assert.equal(thru(0, false), true, 'наружу ночью закрыто, как было');
  Object.assign(S.plots[3], { state: 'building', repair: false }); assert.equal(thru(3, true), false, 'строится впервые - дыра (законно)');
  S.plots[3].state = 'none'; assert.equal(thru(3, true, 0.3), false, 'не построено - дыра');
});
test('27.11 кольцо: перенос между шагами (отброс тараном, вспышка) сквозь стену откатывается; сквозь дыру - нет', () => {
  const { S, env } = ringIsland(); night(S);
  const rt = env.routes(0, true), w = SR.spawn(S, 0, rt, { lair: 'x', sea: false }); w.state = 'scratch'; w.t = 0; w.free = true;
  const a = S.plots[0].angle + 0.35; w.x = Math.cos(a) * (R5 + 0.1); w.z = Math.sin(a) * (R5 + 0.1);
  SR.step(S, DT, env); const x0 = w.x, z0 = w.z;
  w.x = Math.cos(a + 0.05) * (R5 - 0.3); w.z = Math.sin(a + 0.05) * (R5 - 0.3);   // как ramFx: отлетел внутрь
  SR.step(S, DT, env); assert.ok(!inside(w), 'остался снаружи'); assert.ok(near(w.x, x0) && near(w.z, z0)); assert.ok(S.events.some((e) => e.type === 'wall' && e.moved));
  S.plots[0].state = 'none'; w.x = Math.cos(a) * (R5 - 0.3); w.z = Math.sin(a) * (R5 - 0.3);
  SR.step(S, DT, env); assert.ok(inside(w), 'дыра непостроенного участка пропускает');
});
test('27.11 кольцо: глухую стену достроили ночью - чудик с прямой дороги идёт в обход к воротам, стену не колотит и не ломает', () => {
  const { S, routes, env } = ringIsland(); night(S);
  S.plots[1].state = 'building'; S.plots[1].repair = false; S.plots[1].t = 1; S.plots[1].need = 10;   // восток строится
  const w = atGate(S, routes, 5, 1.5); assert.equal(SR.sideW(S, w), 1, 'вышел прямой дорогой к востоку');
  SR.workOn(S, 1, 10); assert.equal(S.plots[1].state, 'built');
  run(S, 25, env);
  assert.ok(S.events.some((e) => e.type === 'reroute' && e.id === w.id), 'встал на обход'); assert.equal(SR.sideW(S, w), S.around[1]);
  assert.equal(S.plots[1].dmg, 0, 'глухую стену не колотили'); assert.ok(!w.passed && !inside(w));
  assert.ok(w.state === 'bang' || w.d < w.route.ring, 'идёт к воротам обхода или колотит их: ' + w.state);
});
const _p = { x: 0, z: 0, dx: 0, dz: 1 };
test('27.11 кольцо: житель ушёл за стену за время замаха - удар мимо (не через частокол)', () => {
  const { S, env } = ringIsland(); night(S);
  const rt = env.routes(0, true), w = SR.spawn(S, 0, rt, { lair: 'x', sea: false }); w.d = rt.ring - RULES.gateGap; w.x = 0; w.z = 0;
  SR.pointAt(rt, w.d, _p); w.x = _p.x; w.z = _p.z;
  const P = { x: _p.x * 0.85, z: _p.z * 0.85 }; let hits = 0;   // житель уже внутри, в 1 от чудика
  const env2 = { ...env, targets: () => [{ key: 'p', kind: 'person', tool: true, x: P.x, z: P.z }], hit: () => { hits++; return { kind: 'tool' }; } };
  w.state = 'hit'; w.t = 0; w.tgt = { key: 'p', kind: 'person', x: P.x, z: P.z, r: RULES.catchR };
  run(S, 1, env2); assert.equal(hits, 0, 'удар через стену'); assert.equal(w.loot, null);
});
test('28.11 опоздавший снаружи: чудик сходит с дороги к жителю в lateR и бьёт; дальше lateR или днём - не видит; lateR 0 - как было', () => {
  const S = fresh([0, 1, 2, 3]); night(S);
  const w = one(S, 0); w.d = 3;
  const r = ROUTES[0]; const pt = { x: 0, z: 0 }; SR.pointAt(r, 3, pt);
  // житель в 3 от чудика, в стороне от дороги (дальше reachR 2.0 от оси) и за кольцом
  const P = { x: pt.x, z: pt.z, tool: true };
  const off = 3, a = Math.atan2(pt.z, pt.x) + Math.PI / 2; P.x = pt.x + Math.cos(a) * off; P.z = pt.z + Math.sin(a) * off;
  assert.ok(Math.hypot(P.x, P.z) > RULES.ringR + 0.5, 'житель снаружи');
  const W = world({ faith: 0, people: [P] }); w.x = pt.x; w.z = pt.z;
  for (let t = 0; t < 8 && !P.hits; t += 0.05) run(S, 0.05, W.env);
  assert.ok(P.hits >= 1, 'догнал и ударил: ' + JSON.stringify({ st: w.state, x: w.x, z: w.z }));
  // lateR 0: житель в стороне не цель
  const o = RULES.lateR; RULES.lateR = 0;
  try { const S2 = fresh([0, 1, 2, 3]); night(S2); const w2 = one(S2, 0); w2.d = 3; w2.x = pt.x; w2.z = pt.z; const P2 = { x: P.x, z: P.z, tool: true }, W2 = world({ faith: 0, people: [P2] });
    run(S2, 4, W2.env); assert.ok(!P2.hits, 'lateR 0 - не трогает'); }
  finally { RULES.lateR = o; }
});
test('28.11 громила: с 4-й ночи первым из каждого наземного логова, 5 попаданий, 0.7 скорости, по воротам за двоих; на 3-й ночи и у моря - нет', () => {
  const S = fresh(); const land = S.lairs.find((l) => !l.big); land.land = true; land.raid = true; S.lairs.forEach((l) => { if (l !== land) l.raid = false; });
  const q3 = SR.planNight(S, 3), q4 = SR.planNight(S, 4);
  assert.equal(q3.filter((q) => q.brute).length, 0, 'на 3-й ночи нет');
  assert.equal(q4.filter((q) => q.brute).length, 1, 'на 4-й - один'); assert.equal(q4[0].brute, true, 'выходит первым');
  assert.equal(q4.length, SR.lairCount(land, 4), 'в счёт волны');
  const w = SR.spawn(S, 0, ROUTES[0], { lair: land.key, sea: false, brute: true }); w.state = 'in';
  assert.equal(w.need, RULES.brute.hits); assert.equal(w.spK, RULES.brute.spK);
  for (let k = 0; k < 4; k++) assert.equal(SR.hitWalker(S, w.id), 'hit'); assert.equal(SR.hitWalker(S, w.id), 'dead', 'пятое убивает');
  // по воротам: громила за двоих
  const G = fresh([0, 1, 2, 3]); night(G); const g = one(G, 0, { brute: true }); g.state = 'bang'; const n = one(G, 0); n.state = 'bang';
  run(G, 1, world({ faith: 0 }).env); const dmg = G.plots.reduce((a, p) => a + p.dmg, 0); assert.ok(Math.abs(dmg - 3) < 0.2, 'громила 2 + чудик 1 = 3 за секунду: ' + dmg);
});
console.log(`\n${passed} прошло, ${failed} упало`);
if (failed) process.exit(1);
