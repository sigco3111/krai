// Проверка правил обороны (src/defense-rules.js) на голом node: node game/tests/defense.test.mjs
// Первая часть - придуманный остров (4 стороны, прямые дороги, как в siege.test.mjs) вместе с ночью (siege-rules.js) и
// экономикой дня (econ-rules.js: сторожа - жители с рогаткой); вторая - настоящий остров (рельеф, дороги, логова layout.js).
import assert from 'node:assert/strict';
import * as D from '../src/defense-rules.js';
import * as SR from '../src/siege-rules.js';
import * as E from '../src/econ-rules.js';
import { PATHS, height, levels, regIndex } from '../src/terrain.js';
import { LAY } from '../src/layout.js';

const { RULES } = D;
SR.RULES.dawnBurn = true;   // эти проверки - о правиле 7 (на рассвете бегут и сгорают); с 26.11 оно под флагом dawnBurn, новое поведение - kingdom.test.mjs
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e.stack || e.message || e).split('\n').slice(0, 5).join('\n     ')); }
}
const DT = 1 / 20;
// 27.11: проверки старого похода - вылазка (sortieOn), сбор "ждём всех" (gatherAll), поход ночью (raidNight) выключены,
// удар защитника - старый 1.3 с. Новое поведение - проверки "27.11 ..." ниже
function oldRaid(fn) { const o = [RULES.raid.sortieOn, RULES.raid.gatherAll, E.RULES.raidNight, RULES.raid.defWind]; RULES.raid.sortieOn = false; RULES.raid.gatherAll = false; E.RULES.raidNight = false; RULES.raid.defWind = 1.3; try { fn(); } finally { [RULES.raid.sortieOn, RULES.raid.gatherAll, E.RULES.raidNight, RULES.raid.defWind] = o; } }

// ---- придуманный остров: стороны 0-3 по осям (восток, юг, запад, север), дороги 2k и 2k+1 - сторона k, длина 12.
// Ворота в 5.0 на оси; башня у ворот - внутри, сбоку на 1.0; доп. башня - на дороге в 9.0, сбоку на 1.0.
// Логова: A - на суше (дороги 0, 1), B - под водой (2), C - большое (4), D - под водой (6, 7)
const ANG = [0, 1, 2, 3].map((i) => i * Math.PI / 2), SIDE = [0, 0, 1, 1, 2, 2, 3, 3];
const LAIRS = [{ key: 'A', roads: [0, 1] }, { key: 'B', roads: [2] }, { key: 'C', roads: [4], sea: true }, { key: 'D', roads: [6, 7] }];
const ax = (a, r, s = 0) => ({ x: +(Math.cos(a) * r - Math.sin(a) * s).toFixed(3), z: +(Math.sin(a) * r + Math.cos(a) * s).toFixed(3) });
const GATES = ANG.map((a) => ({ ...ax(a, 5), tower: ax(a, 4.55, 1.0) }));
const FAR = ANG.map((a, i) => ({ side: i, road: 2 * i, ...ax(a, 9, 1.0) }));
const ROUTES = Array.from({ length: 8 }, (_, i) => { const a = ANG[SIDE[i]]; return SR.makeRoute([[Math.cos(a) * 12, Math.sin(a) * 12], [0, 0]]); });
const env = (ES) => ({ routes: (l) => ROUTES[l], targets: () => E.nightTargets(ES), take: (t) => E.nightTake(ES, t), hit: (t) => E.nightHit(ES, t), canDouse: () => E.canDouse(ES) });
const CORE = Array.from({ length: 6 }, (_, i) => { const a = i / 6 * Math.PI * 2 + 0.3; return { kind: 'core', land: 'village', x: Math.cos(a) * 3.7, z: Math.sin(a) * 3.7 }; });
// мир: n сторожей у костра, вера faith, ворота built; день dayN
function world({ guards = 2, faith = 5, built = [], day = 1 } = {}) {
  const ES = E.createState({ plots: CORE, fire: { x: 0, z: 0 }, totem: { x: -1, z: 2.4 }, tent: { x: -2, z: -2 }, lands: { village: true }, faith: { n: faith, ripe: 0 } }, { ...E.RULES, startPeople: guards + 1 });
  ES.day = day;
  const P = ES.people.filter((p) => p.kind === 'peasant');
  P.slice(0, guards).forEach((p, i) => { p.role = 'guard'; p.tool = 'sling'; p.x = Math.cos(i) * 1.5; p.z = Math.sin(i) * 1.5; p.task = null; });
  P.slice(guards).forEach((p) => { p.role = 'carpenter'; p.tool = 'hammer'; p.x = -1.6; p.z = 0.3; p.task = null; });
  const S = SR.createState(ANG, SIDE, { lairs: LAIRS }); S.plots.forEach((p) => { p.land = true; }); S.night = day - 1;
  built.forEach((i) => { S.plots[i].state = 'built'; S.plots[i].level = 1; });
  const DS = D.createDefense({ gates: GATES, far: FAR }); DS.towers.forEach((t) => { if (t.kind === 'far') t.dry = true; });
  return { ES, S, DS, env: env(ES), dayT: 10, phase: 'day' };
}
const PH = (t) => (t < 150 ? 'day' : t < 170 ? 'dusk' : 'night');
// шаг всего мира: день (экономика) - оборона - ночь - ходьба жителей
function tick(W, dt = DT) {
  W.dayT += dt; if (W.dayT >= 270) W.dayT -= 270;
  const ph = PH(W.dayT);
  if (ph === 'day') { if (W.S.isNight) SR.dawn(W.S); W.began = false; if (W.dayT >= 75 && W.S.drawn !== W.S.night + 1) SR.noonDraw(W.S); }
  else if (!W.began && W.dayT >= 170 - SR.RULES.emergeS) { W.began = true; SR.beginNight(W.S); }
  W.phase = ph;
  E.step(W.ES, dt, { dayT: W.dayT, phase: ph });
  D.step(W.DS, W.S, W.ES, dt, W.env);
  SR.step(W.S, dt, W.env);
  E.moveStraight(W.ES, dt);
}
const run = (W, sec) => { for (let t = 0; t < sec - 1e-9; t += DT) tick(W); };
const at = (W, t) => { while (Math.abs(W.dayT - t) > DT / 2) tick(W); };
const guards = (W) => W.ES.people.filter((p) => p.role === 'guard');
// жребий руками: кто идёт и где знаки
function draw(W, raid, sign = raid) { W.S.drawn = W.S.night + 1; for (const l of W.S.lairs) { l.raid = raid.includes(l.key); l.sign = sign.includes(l.key); } }
// один чудик на дороге lane сразу шагающим, d - пройдено от выхода
const one = (W, lane, d = 0, opt = { lair: 'B', sea: true }) => { const w = SR.spawn(W.S, lane, ROUTES[lane], opt); w.state = 'in'; w.d = d; return w; };

test('числа (перенос Kingdom): выстрел раз в 2.5 с, дальность 3.5 и 5 с башни; башня 6 веры (27.11: было 3), 20 с; поход 5 веры (27.11: было 2), до 4, логово 38 / 72, защитник 10 попаданий (тест руками 7, Б1: было 4, Б7: было 7) и 8 с; добыча 6; месть x1.5', () => {
  assert.deepEqual([RULES.reload, RULES.range, RULES.towerRange, RULES.tower.cost, RULES.tower.s], [2.5, 3.5, 5, 6, 20]);
  const r = RULES.raid; assert.deepEqual([r.cost, r.squad, r.hp, r.hpBig, r.defHits, r.defKnock, r.loot], [5, 4, 38, 72, 10, 8, 6]);
  assert.equal(SR.RULES.revengeK, 1.5);
  assert.deepEqual([3, 6, 9, 12].map((N) => D.defEvery(false, N)), [11, 8, 6, 6]); assert.equal(D.defEvery(true, 3), 9);   // п. 31 списка Лёши 12:11: защитник чаще
});
test('Б1 (тест руками 5): стража пополам по всем построенным воротам, как в Kingdom; нечётный - где больше знаков; первый лучник - на башню', () => {
  const W = world({ guards: 5, built: [0, 1] });
  draw(W, ['B']);   // знак только у стороны 1
  let P = D.planPosts(W.DS, W.S, W.ES), by = (s) => Object.values(P).filter((q) => q.side === s).length;
  assert.deepEqual([by(0), by(1)], [2, 3], 'пятеро: 2 и 3, нечётный - на сторону со знаком');
  draw(W, ['D']); P = D.planPosts(W.DS, W.S, W.ES);   // знак там, где ворот нет: всё равно на ворота, не к костру
  assert.ok(Object.values(P).every((q) => q.kind === 'gate'));
  const sp = guards(W).slice(0, 2); sp.forEach((p) => { p.tool = 'spear'; });   // два копейщика - по одному на ворота
  P = D.planPosts(W.DS, W.S, W.ES); assert.deepEqual(sp.map((p) => P[p.id].side).sort(), [0, 1]);
  assert.deepEqual([0, 1].map((s) => Object.values(P).filter((q) => q.side === s).length).sort(), [2, 3]);
  W.DS.towers[0].state = 'built'; P = D.planPosts(W.DS, W.S, W.ES);
  assert.equal(Object.values(P).filter((q) => q.kind === 'tower').length, 1, 'башня у ворот 0 - первому лучнику стороны 0');
  W.S.plots.forEach((p) => { p.state = 'none'; }); P = D.planPosts(W.DS, W.S, W.ES);
  assert.ok(Object.values(P).every((q) => q.kind === 'fire'), 'ворот нет - все у костра');
});
test('посты (до теста руками 5, halves = false): поровну по построенным воротам сторон со знаками; сторона без ворот сторожей не получает; ворот нет - все у костра', () => {
  const R = { ...RULES, halves: false };
  const W = world({ guards: 3, built: [0, 1] });
  draw(W, ['A', 'B', 'D']);   // A - сторона 0 (две дороги), B - сторона 1, D - сторона 3 (ворот нет)
  let P = D.planPosts(W.DS, W.S, W.ES, R);
  assert.deepEqual(Object.values(P).map((q) => q.kind + q.side).sort(), ['gate0', 'gate0', 'gate1'], 'сторона 0 - два, сторона 1 - один, сторона 3 - никого');
  draw(W, ['D']); P = D.planPosts(W.DS, W.S, W.ES, R);
  assert.ok(Object.values(P).every((q) => q.kind === 'fire'), 'знаки только там, где ворот нет - у костра');
  // башня у ворот - первому, башня второй земли - второму
  draw(W, ['A']); W.DS.towers[0].state = 'built'; W.DS.towers[4].state = 'built'; P = D.planPosts(W.DS, W.S, W.ES, R);
  assert.deepEqual(Object.values(P).map((q) => q.kind), ['tower', 'far', 'gate']);
});
test('колокол: сторожа бегут прямо на свои посты (посты считаются днём по знакам)', () => {
  const W = world({ guards: 2, built: [0, 1] });
  at(W, 76); draw(W, ['A', 'B']); at(W, 150.5);
  const G = guards(W); assert.ok(G.every((p) => p.task.type === 'post'), JSON.stringify(G.map((p) => p.task)));
  run(W, 12); assert.ok(G.every((p) => p.arrived), 'к ночи на местах');
  assert.deepEqual(G.map((p) => W.ES.posts[p.id].side).sort(), [0, 1]);
});
test('стрельба: раз в 6 с по чудику в 3 ед. от ворот; третье попадание убивает, добыча падает; дальше 3 - не стреляют', () => {
  const W = world({ guards: 1, built: [0] }); at(W, 76); draw(W, ['A']); at(W, 166.5); run(W, 2);
  const g = guards(W)[0]; assert.equal(W.ES.posts[g.id].kind, 'gate'); assert.ok(g.arrived);
  W.S.queue = [];   // своих чудиков не выпускаем
  const far = one(W, 0, 12 - 5 - 3.6); far.speed = 0; run(W, 8); assert.equal(far.hits, 0, 'в 3.6 от ворот не достать');
  const w = one(W, 1, 12 - 5 - 2.2); w.loot = { kind: 'faith' }; w.state = 'out';   // уходит с добычей, в 2.2 от ворот
  w.speed = 0; let t = 0; while (w.state !== 'dead' && t < 30) { tick(W); t += DT; }
  assert.equal(w.state, 'dead'); assert.ok(t > RULES.reload && t < 2 * RULES.reload + 2, 'два выстрела за ' + t.toFixed(1) + ' с');   // второе попадание убивает (перенос Kingdom)
  assert.equal(W.S.ground.length, 1, 'добыча лежит на земле');
});
test('с башни: дальность 4.5, и рогатку у сторожа на башне не выбить (чудик внутри берёт инструмент у другого)', () => {
  const W = world({ guards: 2, faith: 0, built: [0] }); W.DS.towers[0].state = 'built';
  at(W, 76); draw(W, ['A']); at(W, 166.5); run(W, 8); W.S.queue = [];
  const [tw, gr] = guards(W).sort((a, b) => (W.ES.posts[a.id].kind === 'tower' ? -1 : 1));
  assert.equal(W.ES.posts[tw.id].kind, 'tower'); assert.equal(W.ES.posts[gr.id].kind, 'gate');
  const w = one(W, 1, 12 - 5 - 3.9); w.speed = 0; run(W, 4); assert.ok(w.hits >= 1, 'с башни достаёт 3.9 от ворот (4.46 от башни)');
  const T = E.nightTargets(W.ES); assert.equal(T.find((q) => q.p === tw.id).safe, true); assert.equal(T.find((q) => q.p === gr.id).safe, false);
});
test('пролом: сторожа тихих ворот бегут к костру и стреляют внутри; сторожа атакованных и пробитых остаются', () => {
  const W = world({ guards: 3, faith: 9, built: [0, 1, 3] }); at(W, 76); draw(W, ['A', 'B', 'D']); at(W, 166.5); run(W, 8); W.S.queue = []; W.S.walkers = [];   // логова теперь выпускают пачкой с первых секунд - своих чудиков убираем
  const bySide = (s) => guards(W).find((p) => W.ES.posts[p.id].side === s);
  const g0 = bySide(0), g1 = bySide(1), g3 = bySide(3);
  one(W, 7, 12 - 5 - 0.6); W.S.walkers.at(-1).speed = 0;   // колотит у ворот 3 (атакованы, но целы)
  W.S.plots[0].state = 'broken'; const t0 = one(W, 0, 12 - 5 + 0.2); t0.lair = 'A';   // ворота 0 сломаны, чудик уже в проходе
  run(W, 1);
  assert.ok(W.S.breach[0], 'сторона 0 пробита');
  assert.equal(W.ES.posts[g1.id].kind, 'fire', 'тихие ворота 1 - к костру'); assert.equal(W.ES.posts[g3.id].kind, 'gate', 'атакованные 3 - на месте');
  assert.equal(W.ES.posts[g0.id].kind, 'gate', 'пробитые 0 - на месте, стреляют в проход');
  // тест руками 6, Б2 (hitSteps): чудик забирает лук у сторожа и убегает с ним - в него успевают попасть хотя бы раз
  run(W, 25); assert.ok(t0.hits >= (SR.RULES.hitSteps ? 1 : 2) || t0.state === 'dead', 'по чудику внутри стреляют: ' + t0.hits);
});
test('сторона без ворот = пробитая: чудик прошёл - сторожа тихих ворот бегут к костру', () => {
  const W = world({ guards: 2, faith: 9, built: [0, 1] }); at(W, 76); draw(W, ['A', 'B', 'D']); at(W, 166.5); run(W, 8); W.S.queue = []; W.S.walkers = [];
  one(W, 6, 12 - 5 - 0.3); run(W, 2); assert.ok(W.S.breach[3]);
  assert.ok(guards(W).every((p) => W.ES.posts[p.id].kind === 'fire'), JSON.stringify(W.ES.posts));
});
test('башни строят плотники: 6 веры, 20 с работы; у ворот - только при воротах; доп. башня - на поднятой земле', () => {
  const W = world({ guards: 0, faith: 10, built: [0] }); W.DS.towers[5].dry = false;
  assert.equal(D.orderTower(W.DS, W.S, W.ES, 1), 'nogate'); assert.equal(D.orderTower(W.DS, W.S, W.ES, 5), 'closed');
  assert.equal(D.orderTower(W.DS, W.S, W.ES, 0), 'nogate2', 'Б3: башня у ворот - после ворот ур. 2'); W.S.plots[0].level = 2;
  assert.equal(D.orderTower(W.DS, W.S, W.ES, 0), 'ok'); assert.equal(W.ES.wallet.n, 10 - RULES.tower.cost); assert.equal(W.DS.towers[0].state, 'building');
  run(W, 17); assert.equal(W.DS.towers[0].state, 'building', 'на 17-й секунде ещё строится (с дорогой)');
  run(W, 25); assert.equal(W.DS.towers[0].state, 'built');
  assert.equal(D.orderTower(W.DS, W.S, W.ES, 0), 'no'); W.ES.wallet.n = RULES.tower.cost - 1;
  W.DS.outerDone = false; assert.equal(D.orderTower(W.DS, W.S, W.ES, 4), 'noouter', 'Б3: дальняя башня - после всех зданий у стен'); W.DS.outerDone = true; assert.equal(D.orderTower(W.DS, W.S, W.ES, 4), 'nofaith');
});
test('доп. башня на второй земле стреляет по чудикам на дороге своей стороны, чужие не трогает', () => {
  const W = world({ guards: 2, built: [0] }); W.DS.towers[4].state = 'built';
  at(W, 76); draw(W, ['A']); at(W, 166.5); run(W, 14); W.S.queue = [];
  const fg = guards(W).find((p) => W.ES.posts[p.id].kind === 'far'); assert.ok(fg && fg.arrived);
  const mine = one(W, 0, 12 - 9 - 1), other = one(W, 2, 12 - 9); mine.speed = 0; other.speed = 0;
  run(W, 14); assert.ok(mine.hits >= 2, 'свой: ' + mine.hits); assert.equal(other.hits, 0);
});
test('поход: нельзя на логово под водой, непоказавшееся, ночью, без сторожей, без веры; большое - пока живы малые', () => {
  const W = world({ guards: 0, faith: 1 }); const A = W.S.lairs[0];
  assert.equal(D.canRaid(W.DS, W.S, W.ES, 'B'), 'sea'); A.land = true; assert.equal(D.canRaid(W.DS, W.S, W.ES, 'A'), 'hidden');
  A.shown = true; assert.equal(D.canRaid(W.DS, W.S, W.ES, 'A'), 'noguards');
  W.ES.people[0].role = 'guard'; W.ES.people[0].tool = 'sling'; assert.equal(D.canRaid(W.DS, W.S, W.ES, 'A'), 'nofaith');
  assert.equal(D.canRaid(W.DS, W.S, W.ES, 'C'), 'smalls'); W.ES.wallet.n = RULES.raid.cost + 3;
  assert.equal(D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 }), 'ok'); assert.equal(W.ES.wallet.n, 3);
  assert.equal(D.canRaid(W.DS, W.S, W.ES, 'A'), 'busy');
});
// отряд из n сторожей на малое логово A в день day: сколько секунд осады до разорения (или null), сколько рогаток выбито
function siege(n, day, limit = 140) {
  const W = world({ guards: n, faith: 5, day }); const A = W.S.lairs[0]; A.land = true; A.shown = true;
  assert.equal(D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 }), 'ok');
  let t = 0, t0 = -1; const f0 = W.ES.wallet.n;
  while (t < limit + 40 && !A.cleared && W.DS.raid) { tick(W); t += DT; if (t0 < 0 && W.DS.raid && W.DS.raid.state === 'siege') t0 = t; if (t0 >= 0 && t - t0 > limit) break; }
  return { W, A, s: A.cleared ? +(t - t0).toFixed(1) : null, lost: n - guards(W).length, faith: W.ES.wallet.n - f0, raid: W.DS.raid };
}
test('осада: 4 сторожа на малое логово в день 3 берут его около 37 с (правило 41), логово рушится, +6 веры (27.11: старый поход - флаги выключены)', () => oldRaid(() => {
  const r = siege(4, 3); console.log('     4 сторожа, день 3: ' + r.s + ' с осады, рогаток выбито ' + r.lost);
  assert.ok(r.s !== null && r.s > 25 && r.s < 60, String(r.s)); assert.equal(r.A.cleared, true); assert.equal(r.faith, 6); assert.equal(r.raid, null);
  assert.ok(r.W.ES.people.filter((p) => p.role === 'guard').every((p) => p.task.type !== 'raid'), 'отряд вернулся к делам');
}));
test('осада: 3 и 2 лучника без копейщиков за день не берут (тест руками 7, Б1: защитник 10 попаданий; было - 3 брали за минуту)', () => {
  const r3 = siege(3, 3), r2 = siege(2, 3, 120);
  console.log('     3 сторожа: ' + r3.s + ' с, выбито ' + r3.lost + '; 2 сторожа: ' + r2.s + ', выбито ' + r2.lost);
  assert.equal(r3.s, null); assert.ok(r3.lost >= 2); assert.equal(r2.s, null);
});
test('защитник: держит 6 попаданий; если его не отогнали за 9 с - выбивает рогатку, сторож идёт домой крестьянином', () => {
  const W = world({ guards: 1, faith: 5, day: 3 }); const A = W.S.lairs[0]; A.land = true; A.shown = true;
  D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 });
  let t = 0; while (t < 120 && W.DS.raid) { tick(W); t += DT; }
  const p = W.ES.people.find((q) => q.role === null && q.kind === 'peasant' && !q.tool && q.id <= 2);
  assert.ok(p, 'один сторож без рогатки'); assert.equal(W.DS.raid, null, 'поход сорван: в отряде нет рогаток'); assert.equal(A.cleared, false);
});
// проверка 26.11: подсказка "Защитник логова выбил рогатку" осталась от рогатки - теперь событие несёт, что выбито (лук или копьё)
test('защитник выбивает оружие: в событии knock - что выбито (копьё у копейщика), житель без оружия', () => {
  const W = world({ guards: 1, faith: 5, day: 3 }); const A = W.S.lairs[0]; A.land = true; A.shown = true;
  W.ES.people.find((q) => q.role === 'guard').tool = 'spear';
  const ev = RULES.spear.every; RULES.spear.every = 2.5;   // с уколом раз в 1 с (перенос Kingdom) копейщик один успевает отогнать защитника; проверка - о том, что выбивают
  D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 });
  let t = 0; while (t < 120 && W.DS.raid) { tick(W); t += DT; }
  RULES.spear.every = ev;
  const k = W.DS.events.find((e) => e.type === 'knock');
  assert.ok(k, 'защитник выбил оружие'); assert.equal(k.tool, 'spear'); assert.equal(E.byId(W.ES, k.p).tool, null);
});
test('неудача по колоколу: отряд бросает осаду, логово к утру целое, плата не возвращается (27.11: старый поход - флаги выключены)', () => oldRaid(() => {
  const W = world({ guards: 4, faith: RULES.raid.cost + 3, day: 3 }); const A = W.S.lairs[0]; A.land = true; A.shown = true;
  W.dayT = 120; D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 }); assert.equal(W.ES.wallet.n, 3);
  run(W, 31); assert.equal(W.DS.raid, null); assert.equal(A.cleared, false); assert.ok(W.ES.wallet.n <= 3);
  assert.ok(guards(W).every((p) => p.task.type !== 'raid'));
}));
test('успех: дороги логова молчат; следующей ночью месть - идут все оставшиеся, x1.15 (27.11: старый поход - флаги выключены)', () => oldRaid(() => {
  const r = siege(4, 3), S = r.W.S;
  assert.equal(S.revenge, S.night + 1); SR.noonDraw(S, S.night + 1);
  assert.ok(S.lairs.filter((l) => !l.cleared).every((l) => l.raid && l.sign), 'идут все оставшиеся');
  const q = SR.planNight(S, S.night + 1);
  assert.ok(!q.some((x) => x.lair === 'A'), 'разорённое молчит');
  const N = S.night + 1, want = Math.round(SR.lairCount({ big: true }, N) * SR.RULES.revengeK);
  assert.equal(q.filter((x) => x.lair === 'C').length, want, 'большое шлёт x1.15');
}));
test('победа: разорены все 6 (здесь 4); большое - только после малых (27.11: старый поход - флаги выключены)', () => oldRaid(() => {
  const W = world({ guards: 8, faith: 20, day: 4 }); guards(W).slice(0, 2).forEach((p) => { p.tool = 'spear'; });   // тест руками 7, Б1: большое - отрядом со строем (было 4 сторожа)
  for (const k of ['A', 'B', 'D']) { const l = W.S.lairs.find((q) => q.key === k); l.cleared = true; }
  W.S.lairs.find((q) => q.key === 'A').cleared = false; const A = W.S.lairs[0]; A.land = true; A.shown = true;
  assert.equal(D.canRaid(W.DS, W.S, W.ES, 'C'), 'smalls');
  D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 }); let t = 0; while (t < 150 && W.DS.raid) { tick(W); t += DT; }
  assert.equal(A.cleared, true); assert.equal(W.DS.won, false);
  W.dayT = 5; assert.equal(D.canRaid(W.DS, W.S, W.ES, 'C'), 'ok');
  D.startRaid(W.DS, W.S, W.ES, 'C', { x: -12, z: 0 }, { x: -10, z: 0 }); t = 0; while (t < 150 && W.DS.raid) { tick(W); t += DT; }
  assert.equal(W.S.lairs.find((q) => q.key === 'C').cleared, true); assert.equal(W.DS.won, true); console.log('     большое логово 6 лучниками и 2 копейщиками: ' + t.toFixed(0) + ' с с выхода');
}));
test('сохранение: башни (и строящиеся - как готовые), разорённые и показавшиеся логова', () => {
  const W = world({}); W.DS.towers[2].state = 'built'; W.DS.towers[5].state = 'building';
  const d = JSON.parse(JSON.stringify(D.serialize(W.DS))); assert.deepEqual(d, { v: 1, towers: [2, 5] });
  const X = D.createDefense({ gates: GATES, far: FAR }); D.deserialize(X, d); assert.deepEqual(X.towers.filter((t) => t.state === 'built').map((t) => t.id), [2, 5]);
  W.S.lairs[0].cleared = true; W.S.lairs[3].shown = true; const s = SR.serialize(W.S); assert.deepEqual([s.cleared, s.shown], [['A'], ['D']]);
  const T = SR.createState(ANG, SIDE, { lairs: LAIRS }); SR.deserialize(T, s); assert.equal(T.lairs[0].cleared, true); assert.equal(T.lairs[3].shown, true);
});

// ---- настоящий остров: ворота держатся чаще со сторожами
const lines = SR.joinPaths(PATHS);
function island(up) {
  levels.fill(0); levels[regIndex('village')] = 1; up.forEach((k) => { levels[regIndex(k)] = 1; });
  const sea = lines.map((l) => SR.laneRoute(l, height, SR.RULES, false)), land = lines.map((l) => SR.laneRoute(l, height, SR.RULES, true));
  return (lane, fromLair) => (fromLair ? land[lane] : sea[lane]);
}
test('остров: места башен - у каждых ворот внутри кольца, доп. башни - у дорог сторон в 10.4 от костра', () => {
  const X = D.createDefense(); assert.equal(X.towers.length, 8);
  for (const t of X.towers.slice(0, 4)) assert.ok(Math.hypot(t.x, t.z) < SR.RULES.ringR && Math.hypot(t.x - X.gates[t.side].x, t.z - X.gates[t.side].z) < 1.75)   // Б3 теста руками 5: место в 1.5 от оси дороги (было 1.0 - под крышей ворот ур. 2);
  for (const t of X.towers.slice(4)) assert.ok(Math.abs(Math.hypot(t.x, t.z) - 10.4) < 0.6, t.id);
});
test('КРИТЕРИЙ: ночь 3, ворота на сторонах со знаками - с 3 сторожами ворота ломают реже и уносят меньше, чем без них', () => {
  const up = ['forestE', 'east'], routes = island(up);
  const res = { 0: { broken: 0, stolen: 0, killed: 0, nights: 0 }, 3: { broken: 0, stolen: 0, killed: 0, nights: 0 } };
  for (const n of [0, 3]) for (let seed = 1; seed <= 24; seed++) {
    const ES = E.createState({ plots: CORE, fire: { x: 0, z: 0 }, totem: { x: -1, z: 2.4 }, tent: { x: 0, z: -2 }, lands: { village: true }, faith: { n: 8, ripe: 0 } }, { ...E.RULES, startPeople: n + 1 });
    ES.people.filter((p) => p.kind === 'peasant').forEach((p, i) => { if (i < n) { p.role = 'guard'; p.tool = 'sling'; } else { p.role = 'carpenter'; p.tool = 'hammer'; } p.x = 0.5; p.z = 1; p.task = null; });
    const S = SR.createState(LAY.ring1.gates.map((g) => Math.atan2(g.z, g.x)), LAY.ring1.sideOf, { seed }); S.plots.forEach((p) => { p.land = true; });
    up.forEach((k) => SR.setLairLand(S, k, true, { old: true })); S.night = 2;
    SR.noonDraw(S, 3);
    for (const l of S.lairs) if (l.sign) for (const r of l.roads) { const p = S.plots[S.sideOf[r]]; p.state = 'built'; p.level = 1; }
    const DS = D.createDefense(), W = { ES, S, DS, env: { routes, targets: () => E.nightTargets(ES), take: (t) => E.nightTake(ES, t), hit: (t) => E.nightHit(ES, t), canDouse: () => E.canDouse(ES) }, dayT: 140, phase: 'day' };
    run(W, 30 + SR.RULES.nightS + 15);
    res[n].broken += S.plots.filter((p) => p.state === 'broken').length; res[n].stolen += S.last ? S.last.stolen : 0; res[n].nights++;
    res[n].killed += S.walkers.filter((w) => w.state === 'dead' || (w.state === 'gone' && w.hits >= 3)).length;
  }
  const f = (r) => `ломают ворот ${(r.broken / r.nights).toFixed(2)} за ночь, уносят ${(r.stolen / r.nights).toFixed(2)}, убито ${(r.killed / r.nights).toFixed(1)}`;
  console.log('     без сторожей: ' + f(res[0]) + '\n     3 сторожа:    ' + f(res[3]));
  assert.ok(res[3].broken < res[0].broken, 'ворота держатся чаще'); assert.ok(res[3].killed > 0);
});

// ---------------------------------------------------------------- кузня: лук и копьё (решение Лёши 21:51, пункты 12, 19, 22)
test('копейщик: пост у самого проёма изнутри (не на башне), колет сквозь закрытые ворота того, кто их колотит', () => {
  const W = world({ guards: 2, built: [0] }); const [a, b] = guards(W); b.tool = 'spear';
  W.DS.towers[0].state = 'built'; draw(W, ['A']);
  const P = D.planPosts(W.DS, W.S, W.ES);
  assert.equal(P[a.id].kind, 'tower', 'лучник - на башню'); assert.equal(P[b.id].kind, 'gate'); assert.ok(P[b.id].spear);
  const g = GATES[0], q = P[b.id]; assert.ok(Math.hypot(q.x, q.z) < Math.hypot(g.x, g.z), 'внутри кольца'); assert.ok(Math.hypot(q.x - g.x, q.z - g.z) < 0.6, 'у самого проёма');
  at(W, 150); run(W, 25);
  assert.equal(b.task.type, 'post'); assert.ok(b.arrived, 'копейщик на посту');
  W.S.queue = []; const w = one(W, 0, ROUTES[0].ring - SR.RULES.gateGap); w.state = 'bang'; w.x = 12 - w.d; w.z = 0; W.S.shut = true;
  let t = 0; while (w.hits === 0 && t < 10) { tick(W); t += DT; }
  assert.ok(w.hits > 0, 'копьё достало колотящего'); assert.ok(t < D.RULES.spear.every + D.RULES.spear.aimS + 0.5, 'за ' + t.toFixed(1) + ' с');
});
test('лучник у ворот стреляет из-за стены на 3.5, раз в 3 с; копейщик дальше 1.3 не достаёт', () => {
  const W = world({ guards: 2, built: [0] }); const [a, b] = guards(W); b.tool = 'spear'; draw(W, ['A']);
  at(W, 150); run(W, 25);
  W.S.queue = []; const w = one(W, 0, 12 - 5 - 3.1); w.state = 'bang'; w.x = 12 - w.d; w.z = 0; W.S.shut = true;   // стоит в 3.1 от ворот
  const hits = []; let t = 0; while (t < 8) { const h = w.hits; tick(W); t += DT; if (w.hits > h) hits.push(+t.toFixed(1)); }
  assert.ok(hits.length >= 2, 'лучник попал ' + hits.length + ' раза: ' + hits); assert.ok(hits[1] - hits[0] < 3.3, 'раз в 3 с: ' + hits);
  assert.ok(!W.DS.aims.some((x) => x.p === b.id && x.weapon === 'spear'), 'копейщик не замахивается на дальнего');
});
test('Б7 (тест руками 5): защитник идёт на ближнего воина и бьёт - лук выбит с одного удара, копьё держит два; малый отряд проигрывает', () => {
  const go = (n, spear = false) => {
    const W = world({ guards: n, faith: 5, day: 3 }); const A = W.S.lairs[0]; A.land = true; A.shown = true;
    if (spear) guards(W).forEach((p) => { p.tool = 'spear'; });
    D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 });
    let t = 0; const ev = []; while (t < 140 && W.DS.raid) { tick(W); t += DT; ev.push(...W.DS.events.filter((e) => e.type === 'knock' || e.type === 'knockHit' || e.type === 'defSwing')); W.DS.events.length = 0; }
    return { ev, cleared: A.cleared };
  };
  const a2 = go(2); assert.equal(a2.cleared, false, 'два лучника логово не берут'); assert.ok(a2.ev.some((e) => e.type === 'knock' && e.tool !== 'spear'), 'лук выбит');
  assert.ok(!a2.ev.some((e) => e.type === 'knockHit'), 'лук - с одного удара');
  const every = RULES.spear.every; RULES.spear.every = 99;   // копейщик не колет: проверка - сколько ударов держит копьё
  try { const s1 = go(1, true); const k = s1.ev.find((e) => e.type === 'knock'); assert.ok(k && k.tool === 'spear'); assert.ok(s1.ev.findIndex((e) => e.type === 'knockHit') < s1.ev.indexOf(k), 'сначала удар без выбивания'); }
  finally { RULES.spear.every = every; }
});

test('Б9 (тест руками 5): у построенной башни свой дозорный - днём на ней же стреляет зайцев в сумку, в делёж пополам не идёт', () => {
  const W = world({ guards: 3, built: [0, 1] }); W.DS.towers[0].state = 'built'; W.S.plots[0].level = 2;
  const t = W.DS.towers[0]; W.ES.hares.push({ x: t.x + 2, z: t.z + 1, by: 0, id: 9001 }, { x: t.x + 9, z: t.z, by: 0, id: 9002 });
  run(W, 25);
  const id = W.DS.watch[0], p = E.byId(W.ES, id);
  assert.ok(p, 'дозорный есть'); assert.equal(p.task.type, 'post'); assert.ok(Math.hypot(p.x - t.x, p.z - t.z) < 0.05, 'стоит на башне');
  assert.equal(p.bag, 1, 'заяц в 2.2 от башни - в сумке'); assert.ok(W.ES.hares.some((h) => h.id === 9002), 'дальний заяц цел');
  draw(W, ['A']); const P = D.planPosts(W.DS, W.S, W.ES);
  assert.equal(P[id], undefined, 'дозорный не в дележе'); assert.deepEqual([0, 1].map((s) => Object.values(P).filter((q) => q.side === s).length), [1, 1]);
});

test('Б9 (ревью): все лучники в дозоре - поход noguards и allOnWatch (spirit.js показывает тост); свободный воин есть - не дозор', () => {
  const W = world({ guards: 1, built: [0, 1] }); guards(W).forEach((p) => { p.tool = 'bow'; }); W.DS.towers[0].state = 'built';
  run(W, 1); const l = W.S.lairs.find((q) => q.key === 'A'); l.land = true; l.shown = true;
  assert.equal(D.canRaid(W.DS, W.S, W.ES, 'A'), 'noguards'); assert.equal(D.allOnWatch(W.DS, W.ES), true);
  // тест руками 7, Б1: у каждых построенных ворот (здесь двое) остаётся один воин - двое свободных не идут, тост тот же
  const cs = W.ES.people.filter((p) => p.role === 'carpenter').slice(0, 1); while (cs.length < 3) { const p = { ...cs[0], id: 900 + cs.length }; W.ES.people.push(p); cs.push(p); }
  cs.slice(0, 2).forEach((c) => { c.role = 'guard'; c.tool = 'spear'; c.task = null; });
  assert.equal(D.allOnWatch(W.DS, W.ES), true, 'двое свободных - оба у ворот'); assert.equal(D.canRaid(W.DS, W.S, W.ES, 'A'), 'noguards');
  const c = cs[2]; c.role = 'guard'; c.tool = 'spear'; c.task = null;
  assert.equal(D.allOnWatch(W.DS, W.ES), false); assert.equal(D.canRaid(W.DS, W.S, W.ES, 'A'), 'ok', 'правило то же: свободный копейщик сверх ворот - поход можно');
  assert.equal(D.raidSquad(W.DS, W.S, W.ES).length, 1);
  const W2 = world({ guards: 0 }); assert.equal(D.allOnWatch(W2.DS, W2.ES), false, 'воинов нет вовсе - причина другая (купи лук)');
});

test('Б1 (тест руками 7): в поход - все свободные, кроме дозорных и одного у каждых ворот (остаётся лучник); allIn = false - до 4, как было', () => {
  const W = world({ guards: 9, built: [0, 1] }); guards(W).slice(0, 2).forEach((p) => { p.tool = 'spear'; }); guards(W).slice(2).forEach((p) => { p.tool = 'bow'; });
  W.S.plots[0].level = 2; W.DS.towers[0].state = 'built'; run(W, 1);   // башня - дозорный
  const sq = D.raidSquad(W.DS, W.S, W.ES), w = new Set(Object.values(W.DS.watch));
  assert.equal(sq.length, 9 - 1 - 2, 'девять: дозорный и двое у ворот остаются'); assert.ok(sq.every((p) => !w.has(p.id)));
  assert.equal(sq.filter((p) => p.tool === 'spear').length, 2, 'копейщики идут, у ворот остаются лучники');
  assert.equal(D.raidSquad(W.DS, W.S, W.ES, { ...RULES, raid: { ...RULES.raid, allIn: false } }).length, 4);
});
test('Б1 (тест руками 7): сбор у точки на дороге, осада - когда собрались все; строй: копейщики впереди, лучники за ними на 1.4, без копейщиков - на 4.5 (27.11: старый поход - флаги выключены)', () => oldRaid(() => {
  const W = world({ guards: 6, faith: 20, day: 3 }); const A = W.S.lairs[0]; A.land = true; A.shown = true;
  guards(W).slice(0, 2).forEach((p) => { p.tool = 'spear'; });
  guards(W).forEach((p, k) => { p.x = -1 - k * 1.5; p.z = 0; });   // разбросаны: дойдут не вместе
  assert.equal(D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 }), 'ok');
  const r = W.DS.raid, Q = RULES.raid; assert.ok(Math.abs(r.rally.x - (12 - Q.gatherD)) < 1e-6, 'сбор в gatherD от логова');
  let t = 0, ev = []; while (t < 60 && r.state !== 'siege') { tick(W); t += DT; ev.push(...W.DS.events.map((e) => e.type)); W.DS.events.length = 0; if (r.state === 'go') assert.ok(!W.S.walkers.some((q) => q.state === 'defend'), 'пока собираются - защитника нет'); }
  assert.equal(r.state, 'siege'); assert.ok(ev.indexOf('gathered') >= 0 && ev.indexOf('gathered') < ev.indexOf('siege'));
  const P = r.squad.map((id) => E.byId(W.ES, id)), dl = (p) => Math.hypot(p.x - 12, p.z);
  assert.ok(P.every((p) => p.arrived), 'осада - когда все на местах');
  const sp = P.filter((p) => p.tool === 'spear').map(dl), bw = P.filter((p) => p.tool !== 'spear').map(dl);
  assert.ok(Math.max(...sp) < Math.min(...bw) - 1.2 + 1e-6, 'копейщики впереди: ' + sp.map((v) => v.toFixed(2)) + ' / ' + bw.map((v) => v.toFixed(2)));
  // без копейщиков - лучники на bowFar
  const W2 = world({ guards: 4, faith: 20, day: 3 }); const A2 = W2.S.lairs[0]; A2.land = true; A2.shown = true;
  D.startRaid(W2.DS, W2.S, W2.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 }); assert.ok(Object.values(W2.DS.raid.form).every((q) => Math.abs(Math.hypot(q.x - 12, q.z) - Q.bowFar) < 1e-6));
  // ждут не дольше gatherMax: один застрял далеко - через gatherMax идут без него
  const W3 = world({ guards: 4, faith: 20, day: 3 }); const A3 = W3.S.lairs[0]; A3.land = true; A3.shown = true;
  D.startRaid(W3.DS, W3.S, W3.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 }); const lag = E.byId(W3.ES, W3.DS.raid.squad[0]); lag.x = -60;
  t = 0; while (t < Q.gatherMax + 1 && W3.DS.raid.state === 'go') { tick(W3); t += DT; }
  assert.equal(W3.DS.raid.state, 'form'); assert.ok(t >= Q.gatherMax - DT && t < Q.gatherMax + DT, String(t));
}));
test('Б1 (тест руками 7): защитник идёт на ближнего копейщика, к лучникам - пока копейщики с копьём стоят - нет; лучники бьют его издали (27.11: старый поход - флаги выключены)', () => oldRaid(() => {
  const W = world({ guards: 6, faith: 20, day: 6 }); const A = W.S.lairs[0]; A.land = true; A.shown = true;
  guards(W).slice(0, 2).forEach((p) => { p.tool = 'spear'; });
  D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 });
  const swings = [], lands = []; let t = 0;
  while (t < 140 && W.DS.raid) { tick(W); t += DT; for (const e of W.DS.events) { if (e.type === 'defSwing') swings.push(E.byId(W.ES, e.p).tool); if (e.type === 'land' && e.walker) lands.push(e); } W.DS.events.length = 0; }
  assert.equal(A.cleared, true); assert.ok(swings.every((x) => x === 'spear'), 'замахи - только на копейщиков: ' + swings); assert.ok(lands.length > 0, 'по защитнику попадали');
  assert.equal(guards(W).length, 6, 'без потерь');
}));
test('Б1 (тест руками 7): баланс похода - 6 лучников берут малое логово без потерь, 4 лучника и 2 копейщика - тоже; 4 лучника без копейщиков в день 3 - берут (по дням 3-6 - 60%, см. прогон b-tools/tune-pt7.mjs)', () => {
  const go = (bows, spears, day) => {
    const W = world({ guards: bows + spears, faith: 20, day }); const A = W.S.lairs[0]; A.land = true; A.shown = true;
    guards(W).slice(0, spears).forEach((p) => { p.tool = 'spear'; });
    D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 }); let t = 0; while (t < 140 && W.DS.raid) { tick(W); t += DT; }
    return { cleared: A.cleared, lost: bows + spears - guards(W).length };
  };
  for (const d of [3, 6]) { const a = go(6, 0, d), b = go(4, 2, d); assert.ok(a.cleared && a.lost <= 2, '6 лучников, день ' + d + ': ' + JSON.stringify(a)); assert.ok(b.cleared && b.lost <= 2, '4+2, день ' + d + ': ' + JSON.stringify(b)); }
  assert.equal(go(4, 0, 3).cleared, true, '4 лучника в день 3 - берут');
});
test('Б2 (тест руками 7): пополам с дозорным - 6 лучников и 2 копейщика с башней у ворот 0 - 4 и 4; лук ночью - 5 и 4; флаг выключен - 5 и 3 (было)', () => {
  const W = world({ guards: 8, built: [0, 1] }); guards(W).slice(0, 2).forEach((p) => { p.tool = 'spear'; }); guards(W).slice(2).forEach((p) => { p.tool = 'bow'; });
  W.S.plots[0].level = 2; W.DS.towers[0].state = 'built';
  draw(W, ['A']); at(W, 120);   // знак у стороны 0 (у башни): как было, нечётный шёл туда же - 5 и 3; на делёж не влияет
  const per = () => [0, 1].map((s) => Object.values(W.ES.posts).filter((q) => q.side === s).length);
  assert.ok(Object.values(W.ES.posts).some((q) => q.watch), 'дозорный на башне');
  assert.deepEqual(per(), [4, 4], 'днём на ночь');
  at(W, 200); assert.deepEqual(per(), [4, 4], 'ночью');
  const c = W.ES.people.find((p) => p.role === 'carpenter'); c.role = 'guard'; c.tool = 'bow'; c.task = null; run(W, 0.2);
  assert.deepEqual(per().sort(), [4, 5], 'лук ночью');
  // флаг выключен (как было): дозорный вне дележа, 8 воинов стоят 5 и 3
  c.tool = null; c.role = null; run(W, 0.2);
  const P = D.planPosts(W.DS, W.S, W.ES, { ...RULES, halvesWatch: false }), wt = Object.values(W.ES.posts).find((q) => q.watch);
  const old = [0, 1].map((s) => Object.values(P).filter((q) => q.side === s).length + (wt.side === s ? 1 : 0));
  assert.ok(Math.abs(old[0] - old[1]) >= 2, 'как было: ' + old);
});
test('Б2 ночью (ревью): сторожа выбили, лук купили ночью - новичку сторона, где меньше стражи, и свободное место; двух в одной точке нет', () => {
  const W = world({ guards: 4, built: [0, 1] }); guards(W).forEach((p) => { p.tool = 'bow'; });
  draw(W, ['A', 'B']); at(W, 200);
  const spots = () => Object.values(W.ES.posts).map((q) => q.x.toFixed(2) + ',' + q.z.toFixed(2)), per = () => [0, 1].map((s) => Object.values(W.ES.posts).filter((q) => q.side === s).length);
  assert.deepEqual(per(), [2, 2]);
  const g = guards(W).find((p) => W.ES.posts[p.id].side === 0); g.tool = null; g.role = null; g.task = null; run(W, 0.2);
  assert.deepEqual(per(), [1, 2], 'выбит сторож стороны 0');
  const c = W.ES.people.find((p) => p.role === 'carpenter'); c.role = 'guard'; c.tool = 'bow'; c.task = null; run(W, 0.2);
  assert.equal(W.ES.posts[c.id] && W.ES.posts[c.id].side, 0, 'новичок - на сторону, где стражи меньше');
  assert.equal(new Set(spots()).size, spots().length, 'двух в одной точке нет: ' + spots().join(' '));
  assert.deepEqual(per(), [2, 2]); assert.equal(c.task.type, 'post');
  // ещё двое ночью - каждый на свободное место
  const extra = W.ES.people.filter((p) => p.kind === 'peasant' && p.role !== 'guard').slice(0, 1);
  for (const p of [...extra, E.byId(W.ES, g.id)]) { p.role = 'guard'; p.tool = 'bow'; p.task = null; }
  run(W, 0.2); assert.equal(new Set(spots()).size, spots().length, 'и после ещё двоих: ' + spots().join(' '));
  assert.ok(Math.abs(per()[0] - per()[1]) <= 1, 'поровну: ' + per());
});

// ---------------------------------------------------------------- 27.11: вылазка, сбор "ждём всех", поход ночью
const raidWorld = (bows, spears, day = 3) => { const W = world({ guards: bows + spears + 1, faith: 30, day, built: [0] }); const A = W.S.lairs[0]; A.land = true; A.shown = true; guards(W).slice(0, spears).forEach((p) => { p.tool = 'spear'; }); return { W, A }; };
test('27.11 вылазка: флаги и числа - LAIR_SORTIE, RAID_NIGHT, удар защитника 0.45 (было 1.3), волна 2 + 1 на 4 воина, потолок 4 (и на большом)', () => {
  assert.equal(D.LAIR_SORTIE, true); assert.equal(D.RAID_NIGHT, true); assert.equal(E.RAID_NIGHT, true); assert.equal(RULES.raid.defWind, 0.45);
  assert.deepEqual([D.sortieN(false, 2), D.sortieN(false, 4), D.sortieN(false, 10), D.sortieN(true, 4), D.sortieN(true, 10)], [2, 3, 4, 3, 4]);
});
test('27.11 вылазка: отряд из 10 на малом логове - защитники выходят сразу с началом осады волной из 4, потом снова, пока логово живо; со старым флагом - не больше одного', () => {
  const runIt = () => {
    const { W, A } = raidWorld(7, 3); assert.equal(D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 }), 'ok'); assert.equal(W.DS.raid.squad.length, 10, 'в отряде 10 (у ворот остаётся 1)');
    let t = 0, siegeT = -1, firstDef = -1, maxAt = 0, defs = 0; const evs = [];
    while (t < 140 && W.DS.raid) { tick(W); t += DT; for (const e of W.DS.events) { evs.push(e); if (e.type === 'siege') siegeT = t; if (e.type === 'defender') { defs++; if (firstDef < 0) firstDef = t; } } W.DS.events.length = 0; maxAt = Math.max(maxAt, W.S.walkers.filter((w) => w.state === 'defend').length); }
    return { A, siegeT, firstDef, maxAt, defs, evs };
  };
  const a = runIt();
  assert.ok(a.siegeT > 0 && Math.abs(a.firstDef - a.siegeT) < 0.01, 'первые защитники - в начале осады: ' + a.siegeT.toFixed(1) + ' / ' + a.firstDef.toFixed(1));
  assert.ok(a.maxAt >= 3, 'разом выходят несколько: ' + a.maxAt); assert.ok(a.defs >= 4, 'за поход защитников: ' + a.defs);
  assert.ok(a.evs.some((e) => e.type === 'sortie' && e.n === 4), 'волна из 4'); assert.ok(a.A.cleared, '10 воинов берут малое');
  const o = [RULES.raid.sortieOn, RULES.raid.defWind]; RULES.raid.sortieOn = false; RULES.raid.defWind = 1.3;
  try { const b = runIt(); assert.ok(b.maxAt <= 1, 'было: один защитник: ' + b.maxAt); assert.ok(b.defs <= 1, 'было: за поход ' + b.defs); } finally { [RULES.raid.sortieOn, RULES.raid.defWind] = o; }
});
test('27.11 сбор: ждут всех, кто идёт, - дальний воин дошёл позже 25 с, осада со всеми; выбитый по дороге не держит', () => {
  const { W } = raidWorld(6, 0); guards(W)[0].x = -20; guards(W)[0].z = 0;   // охотился за деревней с другой стороны
  assert.equal(D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 }), 'ok'); const r = W.DS.raid;
  assert.ok(r.squad.includes(guards(W)[0].id) || r.squad.length === 6, 'дальний в отряде');
  assert.ok(r.gatherCap > RULES.raid.gatherMax, 'потолок сбора по пути дальнего: ' + r.gatherCap.toFixed(1));
  let t = 0, g = null; while (t < 120 && r.state === 'go') { tick(W); t += DT; for (const e of W.DS.events) if (e.type === 'gathered') g = e; W.DS.events.length = 0; }
  assert.ok(g && g.n === g.of && g.of === r.squad.length, 'собрались все: ' + JSON.stringify(g)); assert.ok(g.t > RULES.raid.gatherMax, 'дольше старых 25 с: ' + g.t);
  // выбитый по дороге: из отряда выпал, сбор его не ждёт
  const { W: W2 } = raidWorld(4, 0); guards(W2)[0].x = -40; D.startRaid(W2.DS, W2.S, W2.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 });
  const lag = E.byId(W2.ES, W2.DS.raid.squad.find((id) => E.byId(W2.ES, id).x < -30)); assert.ok(lag); E.disarm(W2.ES, lag.id);
  t = 0; while (t < 40 && W2.DS.raid.state === 'go') { tick(W2); t += DT; }
  assert.notEqual(W2.DS.raid.state, 'go', 'без выбитого собрались за ' + t.toFixed(1) + ' с'); assert.ok(t < 30);
});
test('27.11 поход ночью: колокол поход не обрывает - отряд бьёт логово и ночью, посты его не дёргают; чудики логова у устья дерутся с отрядом', () => {
  const { W, A } = raidWorld(7, 3); draw(W, ['A']); at(W, 120);
  assert.equal(D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 }), 'ok'); const sq = W.DS.raid.squad.slice();
  A.hits0 = 0; let bellFail = false, nightSeen = false, nightDef = 0, posted = 0, hitMax = 0;
  W.DS.raid.need = 400;   // логово крепкое: осада идёт и после колокола
  let nightT = 0;   // 28.11: ночью 10 с похода хватает (плотная волна к концу 110 с может отряд обезоружить)
  for (let t = 0; t < 110 && W.DS.raid && nightT < 10; t += DT) {
    if (W.S.isNight) nightT += DT;
    tick(W); for (const e of W.DS.events) { if (e.type === 'raidFail' && e.why === 'bell') bellFail = true; if (e.type === 'nightDef') nightDef++; } W.DS.events.length = 0;
    if (W.DS.raid) hitMax = Math.max(hitMax, W.DS.raid.hits);
    if (W.S.isNight && W.DS.raid) { nightSeen = true; posted = Math.max(posted, sq.filter((id) => { const p = E.byId(W.ES, id); return p && p.task && p.task.type === 'post'; }).length); }
  }
  assert.ok(!bellFail, 'колокол не обрывает поход'); assert.ok(nightSeen, 'поход идёт ночью'); assert.equal(posted, 0, 'посты на ночь отряд не дёргают');
  assert.ok(sq.every((id) => { const p = E.byId(W.ES, id); return !p || !p.tool || (p.task && p.task.type === 'raid'); }), 'все с оружием - в походе');
  assert.ok(hitMax > 0, 'бьют логово');   // 28.11: волна плотнее (burstS 5) - к концу 110 с отряд могут и обезоружить, поход кончается
  // чудик логова вылез ночью у устья - сначала дерётся с отрядом
  const w = SR.spawn(W.S, 0, ROUTES[0], { lair: 'A', sea: false }); w.state = 'in'; w.d = 1.5; w.x = 10.5; w.z = 0;
  for (let t = 0; t < 1; t += DT) tick(W);
  assert.ok(w.state === 'defend' || w.state === 'dead', 'чудик у устья - защитник: ' + w.state);
  // старый флаг: колокол - неудача
  const o = E.RULES.raidNight; E.RULES.raidNight = false;
  try { const { W: W2 } = raidWorld(4, 0); at(W2, 140); D.startRaid(W2.DS, W2.S, W2.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 }); let f = null; for (let t = 0; t < 15 && !f; t += DT) { tick(W2); f = W2.DS.events.find((e) => e.type === 'raidFail'); } assert.equal(f && f.why, 'bell'); }
  finally { E.RULES.raidNight = o; }
});
test('27.11 поход ночью: обратный путь - строем к своим воротам; чудик на дороге - останавливаются и бьют его, потом входят за ворота (ворота пропускают своих)', () => {
  const { W, A } = raidWorld(4, 2); draw(W, ['A']); at(W, 100);
  D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 }); const r = W.DS.raid;
  for (let t = 0; t < 90 && r.state !== 'siege'; t += DT) tick(W);
  assert.equal(r.state, 'siege'); r.hits = r.need;   // логово рушится
  tick(W); assert.ok(A.cleared); const T = W.DS.ret; assert.ok(T && T.ids.length >= 4, 'отряд идёт домой: ' + (T && T.ids.length)); assert.equal(T.side, 0, 'к воротам стороны логова');
  W.S.walkers.forEach((q) => { if (q.state === 'defend' || q.state === 'dive') q.state = 'gone'; });
  // чудик на дороге между отрядом и воротами
  const w = SR.spawn(W.S, 0, ROUTES[0], { lair: 'A', sea: false }); w.state = 'cheer'; w.d = 4.5; w.x = 7.5; w.z = 0; w.need = 30; w.speed = 0.75;   // 28.11: скорость до ускорения чудиков (0.9) - сцена про бой, не про погоню
  let fight = 0, aimed = 0, home = 0;
  for (let t = 0; t < 8; t += DT) { tick(W); for (const e of W.DS.events) { if (e.type === 'retFight') fight++; if (e.type === 'aim' && e.target.walker === w.id) aimed++; } W.DS.events.length = 0; }
  assert.ok(fight >= 1, 'вступили в бой'); assert.ok(aimed >= 2, 'бьют чудика: ' + aimed); assert.ok(w.hits > 0, 'попадания: ' + w.hits);
  const held = T.ids.map((id) => E.byId(W.ES, id)).filter((p) => p.retHold).length; assert.ok(held >= 1, 'стоят и бьют: ' + held);
  w.state = 'gone';
  for (let t = 0; t < 80 && W.DS.ret; t += DT) { tick(W); home += W.DS.events.filter((e) => e.type === 'retHome').length; W.DS.events.length = 0; }
  assert.equal(W.DS.ret, null, 'дошли'); assert.ok(home >= 4, 'вошли за ворота: ' + home);
  assert.ok(guards(W).filter((p) => p.tool).every((p) => Math.hypot(p.x, p.z) < 5.2 || !(p.task && p.task.type === 'raid')), 'внутри');
  // ворота пропускают своих, пока отряд рядом
  W.DS.ret = { ids: [guards(W)[0].id], side: 0, near: true, spots: {}, t: 0 }; assert.equal(D.letIn(W.DS, 0), true); assert.equal(D.letIn(W.DS, 2), false); W.DS.ret = null;
});
test('27.11 копьё вплотную: копейщики встают у самого холмика (lairR + spGap), по логову бьют только вблизи, издали - подходят; лучники позади', () => {
  const Q = RULES.raid; assert.equal(Q.spClose, true);
  const { W } = raidWorld(4, 2); D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 }); const r = W.DS.raid;
  const P = r.squad.map((id) => E.byId(W.ES, id)), dl = (q) => Math.hypot(q.x - 12, q.z);
  for (const p of P) { const f = r.form[p.id]; if (p.tool === 'spear') assert.ok(Math.abs(dl(f) - (Q.lairR + Q.spGap)) < 1e-6, 'копейщик у холмика: ' + dl(f).toFixed(2)); else assert.ok(dl(f) >= Q.spStand + Q.bowBehind - 1e-6, 'лучник позади: ' + dl(f).toFixed(2)); }
  for (let t = 0; t < 90 && r.state !== 'siege'; t += DT) tick(W);
  assert.equal(r.state, 'siege');
  const sp = P.find((p) => p.tool === 'spear'); sp.x = 12 - 3; sp.z = 0; sp.goal = { x: sp.x, z: sp.z, speed: 0 }; sp.arrived = true; W.DS.cd[sp.id] = 0; W.DS.aims = W.DS.aims.filter((a) => a.p !== sp.id);
  W.S.walkers.forEach((q) => { if (q.state === 'defend') q.state = 'gone'; }); r.defs = []; r.waveT = 99;
  let lairAim = false; for (let t = 0; t < 0.5; t += DT) { tick(W); if (W.DS.aims.some((a) => a.p === sp.id && a.target.lair) && dl(sp) > Q.lairR + Q.spHit + 0.05) lairAim = true; }
  assert.ok(!lairAim, 'издали по логову не бьёт'); assert.ok(dl(sp.goal) <= Q.lairR + Q.spGap + 1e-6, 'идёт к холмику');
  for (let t = 0; t < 8; t += DT) tick(W);
  assert.ok(dl(sp) <= Q.lairR + Q.spHit, 'подошёл: ' + dl(sp).toFixed(2));
});
// 27.11 ревью 8: удар чудика в походе ночью (siege.js hitSteps: econ-rules nightHit { steps }) снимает роль и рогатку, дело
// 'raid' оставалось - колокол и рассвет его не трогают (RAID_NIGHT), житель без оружия стоял у логова и следующий день
test('27.11 ревью 8: выбитый чудиком в походе ночью - не стоит у логова: отпущен из похода и обратного пути, рассвет его не пропускает', () => {
  const { W } = raidWorld(4, 0); draw(W, ['A']); at(W, 120);
  assert.equal(D.startRaid(W.DS, W.S, W.ES, 'A', { x: 12, z: 0 }, { x: 10, z: 0 }), 'ok'); W.DS.raid.need = 4000;
  for (let t = 0; t < 60; t += DT) tick(W);
  assert.ok(W.S.isNight && W.DS.raid, 'поход идёт ночью');
  const id = W.DS.raid.squad[0], p = E.byId(W.ES, id); E.nightHit(W.ES, { p: id }, E.RULES, { steps: true });
  assert.equal(p.tool, null); tick(W);
  assert.ok(!W.DS.raid.squad.includes(id), 'выпал из отряда'); assert.notEqual(p.task && p.task.type, 'raid', 'дело похода снято: ' + (p.task && p.task.type));
  // обратный путь: выбитый по дороге домой - тоже отпущен
  W.DS.raid.hits = W.DS.raid.need; tick(W); const T = W.DS.ret; assert.ok(T && T.ids.length, 'идут домой');
  const q = E.byId(W.ES, T.ids[0]); E.nightHit(W.ES, { p: q.id }, E.RULES, { steps: true }); tick(W);
  assert.ok(!W.DS.ret || !W.DS.ret.ids.includes(q.id)); assert.notEqual(q.task && q.task.type, 'raid', 'дело похода снято на обратном пути');
  // страховка: дело 'raid' без оружия рассвет снимает
  q.task = { type: 'raid' }; E.dawn(W.ES); assert.notEqual(q.task && q.task.type, 'raid', 'рассвет снимает дело похода у безоружного');
});

console.log(`\n${passed} прошло, ${failed} упало`);
if (failed) process.exit(1);
