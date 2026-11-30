// Проверка правил священного создания (src/sacred-rules.js) на голом node: node game/tests/sacred.test.mjs
// Магическое древо с оленем: место (дальний мыс, не на землях 3.6 и не у логов, дух доходит пешком), вселение за 30 (27.11; было 20),
// ход оленя (шаг, бег, выносливость), таран на бегу (с правилами ночи siege-rules.js), смертельный удар, рассвет, сохранение.
import assert from 'node:assert/strict';
import * as D from '../src/sacred-rules.js';
import * as P from '../src/spirit-rules.js';
import * as SR from '../src/siege-rules.js';
import { REGIONS, levels, regIndex, height, withAll } from '../src/terrain.js';
import { LAY } from '../src/layout.js';
import { landCost, isFar } from '../src/locs-rules.js';

const { SACRED } = D, { SPIRIT } = P;
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e.message || e).split('\n').join('\n     ')); }
}
const DT = 0.05;
const spirit = (n = 0, x = 0, z = 0) => P.createSpirit({ x, z, wallet: { n } });

// ---------------------------------------------------------------- место
// Поиск пути по суше (шаг сетки 0.25) с поднятыми землями lands: длина кратчайшего пути от костра до точки, Infinity - не дойти
function walk(lands, to) {
  const s = levels.slice(); levels.fill(0); for (const k of lands) levels[regIndex(k)] = 1;
  try {
    const S = 0.25, X0 = -26, Z0 = -21, W = Math.round(52 / S), H = Math.round(42 / S), land = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) land[j * W + i] = height(X0 + i * S, Z0 + j * S) >= SPIRIT.landY ? 1 : 0;
    const idx = (x, z) => Math.round((z - Z0) / S) * W + Math.round((x - X0) / S), D0 = new Float64Array(W * H).fill(Infinity), t = idx(to.x, to.z);
    const B = new Map(), push = (d, i) => { const k = Math.floor(d * 8); if (!B.has(k)) B.set(k, []); B.get(k).push([d, i]); };
    D0[idx(0, 0)] = 0; push(0, idx(0, 0));
    while (B.size) {
      const k = Math.min(...B.keys()), arr = B.get(k); B.delete(k);
      for (const [d, i] of arr) {
        if (d > D0[i]) continue; if (i === t) return d;
        const x = i % W, z = (i / W) | 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const nx = x + dx, nz = z + dz; if (nx < 0 || nz < 0 || nx >= W || nz >= H) continue; const j = nz * W + nx; if (!land[j]) continue;
          const nd = d + Math.hypot(dx, dz) * S; if (nd < D0[j]) { D0[j] = nd; push(nd, j); }
        }
      }
    }
    return Infinity;
  } finally { for (let i = 0; i < s.length; i++) levels[i] = s[i]; }
}
const R36 = ['stones', 'tree', 'spring', 'shoal'];   // земли поправки 3.6: Ржаной дол, Старая роща, Олений луг, Отмель

test('место: Мыс Древа - своя дальняя земля (подъём 4) за Водопоем, без логова, не на землях 3.6 и не у логов и Глухого лагеря', () => {
  const r = REGIONS.find((q) => q.key === SACRED.land); assert.ok(r, 'земля есть');
  assert.equal(r.need, 'pond'); assert.ok(isFar(r.key)); assert.equal(landCost(r.key), 4);
  assert.ok(!LAY.lairs.some((l) => l.key === r.key), 'своего логова нет');
  const T = D.SPOT.tree;
  for (const l of LAY.lairs) assert.ok(Math.hypot(l.x - T.x, l.z - T.z) > 9, 'до логова ' + l.key + ' больше 9');
  for (const k of [...R36, 'forestE', 'forestW', 'pond', 'beach', 'east', 'village']) { const q = REGIONS.find((g) => g.key === k); assert.ok(Math.hypot(q.x - T.x, q.z - T.z) > q.r + 3, 'не на земле ' + k); }
  const camp = LAY.camps.find((c) => c.key === 'forestE' || c.key === 'spring'); assert.ok(Math.hypot(camp.x - T.x, camp.z - T.z) > 20, 'далеко от Глухого лагеря');
  assert.ok(Math.hypot(T.x, T.z) > 21, 'дальний край острова: ' + Math.hypot(T.x, T.z).toFixed(1));
  withAll(() => { for (const p of [T, D.SPOT.sign, D.SPOT.graze]) assert.ok(height(p.x, p.z) > 0.35, 'на суше'); });
  const s = levels.slice(); levels.fill(0); levels[regIndex('village')] = 1; levels[regIndex('pond')] = 1;
  try { assert.ok(height(T.x, T.z) < 0, 'пока мыс не поднят - Древо в море'); } finally { for (let i = 0; i < s.length; i++) levels[i] = s[i]; }
});
test('место: дух доходит пешком по суше - путь от костра 22-28 ед. (Долина, Водопой, Мыс); без мыса не дойти', () => {
  const L = walk(['village', 'pond', 'sacred'], D.SPOT.sign);
  const f = LAY.farRoads.find((q) => q.key === 'sacred').full; let road = Math.hypot(...f[0]); for (let i = 1; i < f.length; i++) road += Math.hypot(f[i][0] - f[i - 1][0], f[i][1] - f[i - 1][1]);
  assert.ok(L >= 22 && L <= 28, 'путь ' + L.toFixed(1)); console.log('     путь по суше от костра до знака: ' + L.toFixed(1) + ' напрямик, ' + road.toFixed(1) + ' по дороге Водопоя и ветке');
  assert.equal(walk(['village', 'pond'], D.SPOT.sign), Infinity, 'без мыса не дойти');
  assert.ok(walk(['village', 'pond', 'sacred'], D.SPOT.tree) < Infinity, 'до Древа тоже');
});

// ---------------------------------------------------------------- тело
test('олень быстрее духа: шаг 0.6, бег 1.8, выносливость 4 с (27.11, было 7), потом выдохся; остальные правила духа те же', () => {
  const B = D.bodyRules(SPIRIT);
  assert.deepEqual([B.walk, B.run, B.stamina, B.regenWalk, B.regenStand], [SACRED.walk, SACRED.run, SACRED.stamina, SACRED.regenWalk, SACRED.regenStand]);
  assert.equal(B.wallet, SPIRIT.wallet); assert.equal(B.payR, SPIRIT.payR); assert.deepEqual(B.chase, SPIRIT.chase);
  assert.ok(B.walk > SPIRIT.walk && B.run > SPIRIT.run, 'быстрее духа');
  assert.ok(B.walk < SPIRIT.chase.speed && B.run > SPIRIT.chase.speed, 'шагом от погони не уйти, бегом - уйти');
  const sp = spirit(5); sp.stamina = B.stamina;
  P.move(sp, 1, 0, false, 1, null, B); assert.ok(Math.abs(sp.x - 0.6) < 1e-9, 'шаг ' + sp.x);
  for (let t = 0; t < 1 - 1e-9; t += DT) P.move(sp, 1, 0, true, DT, null, B); assert.ok(Math.abs(sp.x - 2.4) < 1e-6, 'бег ' + sp.x);
  for (let t = 0; t < B.stamina - 1 + 0.2; t += DT) P.move(sp, 1, 0, true, DT, null, B);
  assert.ok(sp.tired && !sp.running, 'за ' + B.stamina + ' с выдохся');
});

// ---------------------------------------------------------------- вселение
test('вселение: мыс в море - нельзя; олень пасётся - 30 у знака, дух перетекает в оленя; уже в олене - знака нет', () => {
  const d = D.createDeer(), sp = spirit(25); sp.stamina = 3;
  assert.equal(D.canPossess(d, false), 'noland'); assert.equal(D.canPossess(d, true), 'ok'); assert.equal(SACRED.cost, 30);   // 27.11 Лёша: 30 (было 20)
  assert.ok(D.possess(d, sp)); assert.equal(d.state, 'merge'); assert.equal(sp.stamina, SACRED.stamina, 'свежая выносливость оленя');
  assert.ok(D.ridden(d)); assert.equal(D.canPossess(d, true), 'ridden'); assert.equal(D.possess(d, sp), false);
  let ev = null; for (let t = 0; t < SACRED.mergeS + DT; t += DT) ev = D.step(d, DT) || ev;
  assert.equal(ev, 'ridden'); assert.equal(d.state, 'ridden');
});

// ---------------------------------------------------------------- таран
// чудик на свободной земле (как сошедший с дороги в погоне); S - минимум, что нужно siege-rules.js hitWalker
const night = (ws) => ({ walkers: ws.map((w, i) => ({ id: i + 1, state: 'in', hits: 0, free: true, d: 0, ...w })), events: [], ground: [], groundId: 1 });
const rider = (x = 0, z = 0) => { const d = D.createDeer(), sp = spirit(5, x, z); D.mount(d, sp); sp.vx = SACRED.run; sp.vz = 0; sp.running = true; return { d, sp }; };
const need = SR.RULES.hitsToKill;
test('таран: на бегу чудик впереди в 0.9 - отлетает на 1.5 без урона (27.11; было 2 попадания); сзади и на шаге - нет', () => {
  const { d, sp } = rider(), S = night([{ x: 0.6, z: 0.1 }, { x: -0.5, z: 0 }, { x: 0.3, z: 1.5 }]);
  const out = D.ram(d, sp, S, 10, SR.hitWalker);
  assert.deepEqual(out.map((o) => o.id), [1], 'только тот, что впереди');
  const w = S.walkers[0];
  assert.equal(w.hits, Math.min(SACRED.ram.hits, need)); assert.equal(out[0].res, SACRED.ram.hits === 0 ? 'push' : need <= SACRED.ram.hits ? 'dead' : 'hit');   // 27.11: hits 0 - только отброс
  assert.ok(Math.abs(Math.hypot(out[0].to.dx, out[0].to.dz) - SACRED.ram.push) < 1e-9, 'отброс 1.5'); assert.ok(out[0].to.dx > 0, 'вперёд по ходу');
  assert.equal(S.walkers[1].hits, 0, 'сзади не таранит'); assert.equal(S.walkers[2].hits, 0, 'дальше 0.9 - нет');
  assert.equal(D.ram(d, sp, S, 10.5, SR.hitWalker).length, 0, 'одного не чаще раза в 1 с');
  if (SACRED.ram.hits > 0 && need > SACRED.ram.hits) { const o2 = D.ram(d, sp, S, 11.1, SR.hitWalker); assert.equal(o2[0].res, 'dead', 'второй таран добивает'); assert.equal(S.walkers[0].state, 'dead'); }
  if (SACRED.ram.hits === 0) { const o2 = D.ram(d, sp, S, 11.1, SR.hitWalker); assert.notEqual(S.walkers[0].state, 'dead', 'таран не убивает (27.11)'); }
  { const r2 = rider(), S2 = night([{ x: 0.6, z: 0.1 }]); const st0 = r2.sp.stamina; D.ram(r2.d, r2.sp, S2, 50, SR.hitWalker); assert.ok(Math.abs((st0 - r2.sp.stamina) - SACRED.ram.stam) < 1e-9, 'отброс съедает выносливость'); }
  const walkSp = rider(); walkSp.sp.running = false; assert.equal(D.ram(walkSp.d, walkSp.sp, night([{ x: 0.5, z: 0 }]), 1, SR.hitWalker).length, 0, 'шагом не таранит');
  const wild = D.createDeer(); assert.equal(D.ramTargets(wild, sp, S.walkers, 99).length, 0, 'без духа олень не таранит');
});
test('таран: замах на оленя срывается, чудик с дороги сходит; отброс не выносит в море и за частокол', () => {
  const { d, sp } = rider(), S = night([{ x: 0.5, z: 0, state: 'hit', tgt: { kind: 'spirit' } }, { x: 0.4, z: 0.4, state: 'in', free: false, d: 3.2 }]);
  D.ram(d, sp, S, 1, SR.hitWalker);
  if (need > SACRED.ram.hits) {
    assert.equal(S.walkers[0].state, 'in'); assert.equal(S.walkers[0].tgt, null, 'удара не будет');
    assert.ok(S.walkers[1].free && S.walkers[1].backD === 3.2, 'сошёл с дороги, помнит, где');
  }
  const ok = (x) => x < 0.9;   // за x = 0.9 - вода
  const to = D.pushTo({ x: 0.5, z: 0 }, sp, ok); assert.ok(to.x < 0.9 && to.x > 0.5, 'отлетел короче: ' + to.x.toFixed(2));
  assert.deepEqual(D.pushTo({ x: 0.5, z: 0 }, sp, () => false), { x: 0.5, z: 0, dx: 0, dz: 0 });
});
test('таран с правилами ночи: олень бегом сквозь чудика на дороге - чудик отброшен (27.11: без урона, было бит); бег 1.5 уводит от погони 0.8', () => {
  const ANG = [0, Math.PI / 2, Math.PI, Math.PI * 1.5], route = SR.makeRoute([[14, 0], [0, 0]]);
  const S = SR.createState(ANG, [0, 1, 2, 3], { lairs: [{ key: 'A', roads: [0] }] }); S.plots.forEach((p) => { p.land = true; });
  S.isNight = true; S.nightT = 0; S.shut = true; S.breach = S.plots.map(() => false); S.queue = [];
  const d = D.createDeer(), sp = spirit(3, 7, 0.0); D.mount(d, sp); const B = D.bodyRules(SPIRIT); let hits = 0;
  const env = { routes: () => route, targets: () => [], take: () => null, hit: () => null, canDouse: () => false, spirit: () => P.chaseInfo(sp, B), hitSpirit: () => { hits++; } };
  const w = SR.spawn(S, 0, route, {}); w.state = 'in'; w.d = 4; w.x = 10; w.z = 0;   // в 3 от оленя, на его пути
  let rammed = 0;
  // 27.11: замах 0.45 - уставший (без выносливости) олень шагом от погони не уходит, это честно; проверяем бег до усталости
  for (let t = 0; t < 6 && !sp.tired; t += DT) { P.move(sp, 1, 0, true, DT, null, B); SR.step(S, DT, env); for (const r of D.ram(d, sp, S, t, SR.hitWalker)) { rammed++; const q = S.walkers.find((x) => x.id === r.id); if (q) { q.x += r.to.dx; q.z += r.to.dz; } } }   // 27.11: отброс как в игре (siege.js ведёт за pushS) - иначе при замахе 0.45 чудик бьёт с места
  assert.ok(rammed >= 1 && (SACRED.ram.hits === 0 ? w.hits === 0 && w.state !== 'dead' : w.hits >= 1), 'таран был: ' + rammed + ', попаданий ' + w.hits); assert.equal(hits, 0, 'на бегу олень не получил удара');
});

// ---------------------------------------------------------------- смертельный удар и рассвет
test('смертельный удар: пустой кошелёк - олень падает и растворяется, дух выходит живым; следующий удар - уже по духу', () => {
  const d = D.createDeer(), sp = spirit(0); D.mount(d, sp); sp.stamina = 1;
  assert.equal(D.lethal(d, 2, sp, SPIRIT), false, 'с очками - бьют как духа');
  assert.ok(D.lethal(d, 0, sp, SPIRIT)); assert.equal(d.state, 'dying'); assert.ok(sp.alive); assert.equal(sp.stamina, SPIRIT.stamina, 'дух со свежей выносливостью');
  assert.equal(D.lethal(d, 0, sp, SPIRIT), false, 'второй удар оленем не забрать');
  assert.equal(P.hit(sp, 1, { knock: 1 }), 'dead', 'второй удар - по духу');
  let ev = null; for (let t = 0; t < SACRED.dieS + DT; t += DT) ev = D.step(d, DT) || ev; assert.equal(ev, 'gone');
  assert.equal(D.canPossess(d, true), 'gone');
  assert.equal(D.lethal(D.createDeer(), 0, sp, SPIRIT), false, 'без вселения олень удар не берёт');
});
test('гибель оленя: вспышка отбрасывает чудиков рядом без попаданий, их замах срывается - дух успевает убежать', () => {
  const sp = spirit(0), S = night([{ x: 0.5, z: 0, state: 'hit', tgt: { kind: 'spirit' } }, { x: 0, z: -0.9 }, { x: 3, z: 0 }]);
  const out = D.burst(sp, S);
  assert.deepEqual(out.map((o) => o.id), [1, 2], 'только ближние');
  assert.ok(Math.abs(Math.hypot(out[0].to.dx, out[0].to.dz) - SACRED.burst.push) < 1e-9 && out[0].to.dx > 0, 'от духа на 1.5');
  assert.equal(S.walkers[0].state, 'in'); assert.equal(S.walkers[0].hits, 0, 'без попаданий');
});
test('рассвет: погибший олень снова пасётся у Древа через рассвет, цена та же', () => {
  const d = D.createDeer(), sp = spirit(0); D.mount(d, sp); D.lethal(d, 0, sp, SPIRIT); D.step(d, SACRED.dieS + 0.1);
  assert.equal(D.dawnStep(d), SACRED.backDawns <= 1); assert.equal(d.state, SACRED.backDawns <= 1 ? 'wild' : 'gone');
  while (d.state !== 'wild') D.dawnStep(d);
  assert.equal(D.canPossess(d, true), 'ok'); assert.equal(D.dawnStep(d), false, 'живого оленя рассвет не трогает');
  const sp2 = spirit(SACRED.cost); assert.ok(D.possess(d, sp2)); assert.equal(d.possessed, 1);
});
test('сохранение: дух в олене / олень ждёт рассвета / пасётся; сохранение от другой раскладки не читается', () => {
  const d = D.createDeer(), sp = spirit(0); D.mount(d, sp);
  const o = JSON.parse(JSON.stringify(D.serialize(d))); assert.deepEqual([o.ridden, o.gone], [true, false]);
  const d2 = D.createDeer(); assert.ok(D.deserialize(d2, o)); assert.equal(d2.state, 'ridden');
  D.lethal(d, 0, sp, SPIRIT); const g = D.serialize(d), d3 = D.createDeer(); D.deserialize(d3, g); assert.equal(d3.state, 'gone'); assert.equal(d3.wait, SACRED.backDawns);
  assert.equal(D.deserialize(D.createDeer(), { ...o, tree: [0, 0] }), false); assert.equal(D.deserialize(D.createDeer(), null), false);
  const w = D.createDeer(); D.deserialize(w, D.serialize(D.createDeer())); assert.equal(w.state, 'wild');
});

console.log(`\n${passed} прошло, ${failed} упало`);
if (failed) process.exit(1);
