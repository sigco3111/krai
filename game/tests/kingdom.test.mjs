// Проверка правил переноса Kingdom (2026-11-26_kingdom-transfer.md) на голом node: node game/tests/kingdom.test.mjs
// Ворот двое (обход вдоль стены с калиткой), уровни ворот, пачки логов, месть с одной стороны, удар по духу (оглушение
// и пауза), чудик с добычей, рассвет без сгорания (флаг), прочность чудика большого логова.
import assert from 'node:assert/strict';
import * as SR from '../src/siege-rules.js';
import * as DR from '../src/defense-rules.js';
import { SPIRIT } from '../src/spirit-rules.js';
import { SACRED } from '../src/sacred-rules.js';
import { LAY } from '../src/layout.js';

const { RULES } = SR;
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e.stack || e.message || e).split('\n').slice(0, 4).join('\n     ')); }
}
const DT = 1 / 30;
const run = (S, sec, env) => { for (let t = 0; t < sec - 1e-9; t += DT) SR.step(S, DT, env); };

// придуманный остров: стороны 0 (восток, +x), 1 (юг, +z), 2 (запад), 3 (север); дороги 2k и 2k+1 - сторона k, длина 12.
// Ворота - стороны 1 и 3; стороны 0 и 2 - стена с калиткой: обход 0 -> 3, 2 -> 1
const ANG = [0, 1, 2, 3].map((i) => i * Math.PI / 2), SIDE = [0, 0, 1, 1, 2, 2, 3, 3], AROUND = [3, -1, 1, -1];
const LAIRS = [{ key: 'A', roads: [0, 1] }, { key: 'B', roads: [2] }, { key: 'C', roads: [6], sea: true }, { key: 'D', roads: [4, 5] }];
const GATE = ANG.map((a) => ({ x: Math.cos(a) * 5, z: Math.sin(a) * 5 }));
const line = (lane, L = 12) => { const a = ANG[SIDE[lane]]; return [[Math.cos(a) * 1.8, Math.sin(a) * 1.8], [Math.cos(a) * L, Math.sin(a) * L]]; };
const direct = (lane) => SR.makeRoute([[0, 0], ...line(lane)].reverse());
const around = (lane) => { const s = SIDE[lane], rt = SR.makeRoute(SR.aroundLine(line(lane), GATE[AROUND[s]]).reverse()); rt.side = AROUND[s]; return rt; };
const fresh = (built = []) => { const S = SR.createState(ANG, SIDE, { lairs: LAIRS, around: AROUND }); S.plots.forEach((p) => { p.land = true; }); built.forEach((i) => { S.plots[i].state = 'built'; S.plots[i].level = 1; }); return S; };
const routes = (S) => (lane) => (SR.goesAround(S, lane) ? around(lane) : direct(lane));
const night = (S) => { S.isNight = true; S.nightT = 0; S.shut = true; S.breach = S.plots.map(() => false); S.queue = []; };
const one = (S, lane, rt, opt = {}) => { const w = SR.spawn(S, lane, rt, opt); w.state = 'in'; return w; };

test('раскладка: ворот двое - север и юг; восток и запад - стена с калиткой, обход к северу и к югу; на ворота по 3 логова', () => {
  assert.deepEqual(LAY.ring1.around, [-1, 0, -1, 2]);
  const S = SR.createState(LAY.ring1.gates.map((g) => Math.atan2(g.z, g.x)), LAY.ring1.sideOf, { around: LAY.ring1.around });
  assert.deepEqual(S.plots.map((p) => !!p.wicket), [false, true, false, true]);
  S.plots.forEach((p) => { p.state = 'built'; p.level = 1; });
  const by = [0, 0, 0, 0]; for (const l of LAY.lairs) by[SR.gateSide(S, l.roads[0])]++;
  assert.deepEqual(by, [3, 0, 3, 0]);
});
test('обход: от ворот по дуге в 0.45 от кольца до своей дороги; в кольцо маршрут входит у ворот, а не у калитки', () => {
  const l = SR.aroundLine(line(0), GATE[3]);
  assert.deepEqual(l[l.length - 1], [12, 0]); assert.ok(Math.hypot(l[1][0] - GATE[3].x, l[1][1] - GATE[3].z) < 1e-9, 'вторая точка - ворота');
  const arc = l.slice(2, -1); assert.ok(arc.length >= 3); for (const p of arc) assert.ok(Math.abs(Math.hypot(p[0], p[1]) - (RULES.ringR + RULES.aroundGap)) < 1e-6, 'дуга на 5.45');
  const rt = around(0), p = SR.pointAt(rt, rt.ring);
  assert.ok(Math.hypot(p.x - GATE[3].x, p.z - GATE[3].z) < 0.05, 'вход в кольцо - у ворот севера'); assert.equal(rt.side, 3);
  assert.ok(rt.len > direct(0).len + 6, 'обход длиннее прямой дороги на четверть круга');
});
test('куда идёт чудик: стена с калиткой не построена - в дыру своей стороны; построена - в обход к воротам', () => {
  const S = fresh([1, 3]);
  assert.equal(SR.gateSide(S, 0), 0); assert.equal(SR.goesAround(S, 0), false);
  S.plots[0].state = 'built';
  assert.equal(SR.gateSide(S, 0), 3); assert.equal(SR.goesAround(S, 0), true);
  assert.equal(SR.gateSide(S, 6), 3, 'у стороны с воротами обхода нет'); assert.equal(SR.isWicket(S, 0), true); assert.equal(SR.isWicket(S, 3), false);
});
test('обход в деле: чудик с восточной дороги доходит до северных ворот и колотит их; ломаются северные, калитка цела', () => {
  const S = fresh([0, 1, 2, 3]); night(S); const env = { routes: routes(S), targets: () => [] };
  const w = one(S, 0, env.routes(0)); assert.equal(w.side, 3); assert.equal(SR.sideW(S, w), 3);
  run(S, (w.route.ring) / RULES.speed + 1, env);
  assert.equal(w.state, 'bang'); assert.ok(Math.hypot(w.x - GATE[3].x, w.z - GATE[3].z) < 0.6, 'стоит у северных ворот');
  run(S, RULES.gateHP + 1, env);
  assert.equal(S.plots[3].state, 'broken'); assert.equal(S.plots[0].state, 'built'); assert.ok(S.breach[3] && !S.breach[0]);
});
test('уровни ворот: 100 / 200 / 400 чудико-секунд, цена 1 / 6 / 12 (27.11: было 1 / 3 / 5), работа 10 / 20 / 30 с; калитку не улучшают; уровень в сохранении', () => {
  assert.deepEqual([RULES.gateHP, RULES.gateHP2, RULES.gateHP3, RULES.cost, RULES.cost2, RULES.cost3, RULES.buildS2, RULES.buildS3, RULES.gateMax], [100, 200, 400, 1, 6, 12, 20, 30, 3]);
  const S = fresh([0, 3]), F = { n: RULES.cost2 + RULES.cost3 + 1 }, pay = (n) => { if (F.n < n) return false; F.n -= n; return true; };
  assert.equal(SR.canUpgrade(S, 0), false, 'калитка'); assert.equal(SR.canBuild(S, 0), false);
  assert.equal(SR.canUpgrade(S, 3), true); assert.equal(SR.canBuild(S, 3), true); assert.equal(SR.buildCost(S, 3), RULES.cost2);
  assert.equal(SR.startBuild(S, 3, pay), 'ok'); assert.equal(F.n, RULES.cost3 + 1); assert.equal(S.plots[3].state, 'built', 'пока строят, ворота стоят'); assert.equal(SR.gateHP(S.plots[3]), 100);
  assert.equal(SR.startBuild(S, 3, pay), 'no', 'второй раз, пока строят, нельзя');
  SR.workUp(S, 3, 19.9); assert.equal(S.plots[3].level, 1); SR.workUp(S, 3, 0.2); assert.equal(S.plots[3].level, 2); assert.equal(SR.gateHP(S.plots[3]), 200);
  assert.equal(SR.buildCost(S, 3), RULES.cost3); assert.equal(SR.startBuild(S, 3, pay), 'ok'); SR.workUp(S, 3, 30); assert.equal(S.plots[3].level, 3); assert.equal(SR.gateHP(S.plots[3]), 400);
  assert.equal(SR.canUpgrade(S, 3), false); assert.equal(SR.startBuild(S, 3, pay), 'no'); assert.equal(F.n, 1);
  S.isNight = true; S.plots[3].level = 1; assert.equal(SR.canUpgrade(S, 3), false, 'ночью нельзя'); S.isNight = false; S.plots[3].level = 3;
  const S2 = fresh(); SR.deserialize(S2, JSON.parse(JSON.stringify(SR.serialize(S)))); assert.equal(S2.plots[3].level, 3); assert.equal(S2.plots[0].level, 1);
});
test('волна: логово выпускает своих пачкой за burstS (28.11: 5 с, было 12); первая ночь - по одному; рост по ночам линейный', () => {
  const S = fresh(); S.lairs.forEach((l) => { l.raid = true; }); S.lairs[0].land = true;
  const q = SR.planNight(S, 5);
  for (const l of S.lairs) { const t = q.filter((x) => x.lair === l.key).map((x) => x.t); assert.equal(t.length, SR.lairCount(l, 5)); assert.ok(Math.max(...t) - Math.min(...t) <= RULES.burstS + 1e-9, l.key); assert.ok(Math.min(...t) >= 0 && Math.max(...t) < RULES.spawnS); }
  assert.equal(SR.lairCount({ big: true }, 1), 1);
  const big = [5, 6, 7, 8].map(   // 28.11: после разгона (ночи 2-4 в ramp), иначе при raidK 2.0 ступени расходятся
    (n) => SR.lairCount({ big: true }, n)); assert.ok(big[1] - big[0] === big[3] - big[2] || Math.abs((big[1] - big[0]) - (big[3] - big[2])) <= 1, 'ровный рост: ' + big);
  assert.ok(SR.lairCount({ big: true }, 5) > SR.lairCount({ land: true }, 5) && SR.lairCount({ land: true }, 5) > SR.lairCount({}, 5));
});
test('месть с одной стороны: мстят логова тех же ворот, что и разорённое, x1.5; остальные тянут жребий; нет таких - все', () => {
  assert.equal(RULES.revengeK, 1.5);
  const S = fresh([0, 1, 2, 3]); S.lairs[0].land = true; S.lairs[3].land = true;
  // ворота севера (3): A (обход с востока) и C; ворота юга (1): B и D (обход с запада)
  S.lairs[2].cleared = true; S.revenge = 3; S.revengeSide = 3;
  assert.deepEqual(SR.revengeLairs(S).map((l) => l.key), ['A']);
  SR.noonDraw(S, 3); assert.ok(S.lairs[0].raid && S.lairs[0].sign);
  const q = SR.planNight(S, 3); assert.equal(q.filter((x) => x.lair === 'A').length, Math.round(SR.lairCount(S.lairs[0], 3) * 1.5));
  for (const k of ['B', 'D']) { const l = S.lairs.find((x) => x.key === k), n = q.filter((x) => x.lair === k).length; assert.ok(n === 0 || n === SR.lairCount(l, 3), k + ' - без надбавки'); }
  S.lairs[0].cleared = true; assert.deepEqual(SR.revengeLairs(S).map((l) => l.key), ['B', 'D'], 'у ворот мести никого - мстят все оставшиеся');
  const O = SR.createState(ANG, SIDE, { lairs: LAIRS }); O.revenge = 2; assert.equal(SR.revengeLairs(O).length, 4, 'без обходов - как раньше, все');
});
test('удар по духу: 1 очко в любую ночь; после удара чудик оглушён 1.5 с и 16 с к духу не идёт', () => {
  assert.deepEqual(SPIRIT.knock, [[1, 1]]); assert.equal(SPIRIT.knockBig, 2); assert.deepEqual([SPIRIT.chase.stun, SPIRIT.chase.again], [1.5, 16]);
  const S = fresh([1, 3]); night(S); let hits = 0;
  const sp = { alive: true, x: 9, z: 0.3, ...SPIRIT.chase };
  const env = { routes: routes(S), targets: () => [], spirit: () => sp, hitSpirit: () => { hits++; } };
  const w = one(S, 0, direct(0)); w.d = 3; run(S, 4, env);
  assert.equal(hits, 1, 'ударил'); assert.ok(w.calmT > 0);
  run(S, 6, env); assert.equal(hits, 1, 'второй раз не бьёт');
  assert.ok(Math.hypot(w.x - sp.x, w.z - sp.z) > 2, 'ушёл по своим делам');
});
test('чудик с добычей уходит 1.6 - быстрее бега духа; вернулся в логово - снова идёт шагом 0.9 (28.11: было 0.75)', () => {
  assert.equal(RULES.lootSpeed, 1.6); assert.ok(RULES.lootSpeed > SPIRIT.run); assert.equal(RULES.speed, 0.9);
  const S = fresh([1, 3]); night(S); const F = { n: 1 };
  const env = { routes: routes(S), targets: () => (F.n > 0 ? [{ key: 'faith', kind: 'faith', x: 0, z: 0 }] : []), take: () => { if (F.n <= 0) return null; F.n--; return { kind: 'faith' }; } };
  const w = one(S, 0, direct(0), { sea: false }); run(S, 12 / RULES.speed + 2, env);
  assert.ok(w.loot || S.stolen === 1, 'взял'); if (w.loot) assert.equal(w.speed, 1.6);
  run(S, 12 / 1.6 + 3, env); assert.equal(S.stolen, 1); assert.equal(w.speed, RULES.speed, 'за новым - шагом');
});
test('рассвет: dawnBurn true - бегут и сгорают (как было); false (сейчас) - остаются, берут добычу и уходят, новые не выходят', () => {
  assert.equal(RULES.dawnBurn, false);   // решение Лёши 26.11 11:07: пока не горят
  const R1 = { ...RULES, dawnBurn: true };
  const mk = () => { const S = fresh([1, 3]); night(S); S.night = 2; const F = { n: 1 }; const env = { routes: routes(S), targets: () => (F.n > 0 ? [{ key: 'faith', kind: 'faith', x: 0, z: 0 }] : []), take: () => { if (F.n <= 0) return null; F.n--; return { kind: 'faith' }; } }; return { S, env, w: one(S, 0, direct(0)) }; };
  const A = mk(); SR.dawn(A.S, R1); assert.equal(A.w.state, 'flee'); for (let t = 0; t < RULES.burnAfter + 0.5; t += DT) SR.step(A.S, DT, A.env, R1); assert.ok(['burn', 'gone', 'dive'].includes(A.w.state));
  const R2 = RULES, B = mk(); B.S.queue = [{ t: 0, lane: 2, lair: 'B' }]; SR.dawn(B.S, R2);
  assert.equal(B.w.state, 'in'); assert.equal(B.S.queue.length, 0);
  for (let t = 0; t < 40; t += DT) SR.step(B.S, DT, B.env, R2);
  assert.equal(B.S.stolen, 1, 'унёс веру днём'); assert.ok(['dive', 'gone'].includes(B.w.state), 'и ушёл совсем: ' + B.w.state);
});
test('прочность: чудик - 2 попадания, чудик большого логова - 3; таран оленя не ранит, только отбрасывает, отброс - 0.6 с выносливости из 4 (27.11: было 2 попадания, выносливость 7)', () => {
  assert.deepEqual([RULES.hitsToKill, RULES.hitsBig], [2, 3]); assert.deepEqual([SACRED.ram.hits, SACRED.ram.stam, SACRED.stamina], [0, 0.6, 4]);
  const S = fresh(); night(S);
  const a = one(S, 0, direct(0)), b = one(S, 6, direct(6), { big: true });
  assert.equal(SR.hitWalker(S, a.id), 'hit'); assert.equal(SR.hitWalker(S, a.id), 'dead');
  assert.equal(SR.hitWalker(S, b.id), 'hit'); assert.equal(SR.hitWalker(S, b.id), 'hit'); assert.equal(SR.hitWalker(S, b.id), 'dead');
});
test('оборона: выстрел раз в 2.5 с, копьё раз в 1 с; поход - логово 38 / 72, защитник 10 попаданий (тест руками 7, Б1: было 4 - отряд собирается и бьёт издали; Б7 теста руками 5: было 7)', () => {
  assert.deepEqual([DR.RULES.reload, DR.RULES.spear.every, DR.RULES.raid.hp, DR.RULES.raid.hpBig, DR.RULES.raid.defHits], [2.5, 1, 38, 72, 10]);
});
console.log(`\n${passed} прошло, ${failed} упало`);
if (failed) process.exit(1);
