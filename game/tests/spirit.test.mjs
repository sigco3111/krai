// Проверка правил духа (src/spirit-rules.js) на голом node: node game/tests/spirit.test.mjs
// Первая часть - сам дух (ход, кошелёк, дань, слоты, удар, земля), вторая - вместе с правилами ночи (siege-rules.js: погоня,
// стены, монета после удара) и дня (econ-rules.js с S.spirit: тачка без веры, дань у костра, костёр не тушат).
import assert from 'node:assert/strict';
import * as P from '../src/spirit-rules.js';
import * as SR from '../src/siege-rules.js';
import * as E from '../src/econ-rules.js';
import * as DRt from '../src/defense-rules.js';

const { SPIRIT } = P;
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e.stack || e.message || e).split('\n').slice(0, 4).join('\n     ')); }
}
const DT = 1 / 30;
const spirit = (n = 10, x = 0, z = 0) => P.createSpirit({ x, z, wallet: { n } });

test('числа (спецификация 4.0, прогон баланса 26.11; удар 2 с 3-й ночи - довод 26.11): шаг 0.40 < чудик 0.45, погоня 1.0 < бег 1.5; бег 12 с; кошелёк 40; оплата 0.35 с; удар 1-2-3 по ночам', () => {
  assert.ok(SPIRIT.walk < SR.RULES.speed && SPIRIT.chase.speed < SPIRIT.run && SPIRIT.walk < SPIRIT.chase.speed);
  assert.deepEqual([SPIRIT.walk, SPIRIT.run, SPIRIT.stamina, SPIRIT.regenWalk, SPIRIT.regenStand, SPIRIT.wallet, SPIRIT.payEvery], [0.4, 1.5, 12, 10, 5, 40, 0.35]);
  assert.deepEqual([1, 2, 3, 4, 6, 7, 12].map((n) => P.knockOf(n)), [1, 1, 1, 1, 1, 1, 1]); assert.equal(P.knockOf(2, true), 3, 'большое логово +2');   // перенос Kingdom 26.11: удар 1 очко в любую ночь (было 1-2-3 и +1)
  assert.deepEqual([SPIRIT.chase.sight, SPIRIT.chase.lose, SPIRIT.chase.windup, SPIRIT.chase.reach], [6, 9, 0.45, 1.2]);   // 27.11: замах 0.45 (было 1.3)
});
test('флаг SPIRIT_ON в node берётся из SPIRIT_DEFAULT', () => { assert.equal(P.SPIRIT_ON, P.SPIRIT_DEFAULT); });

test('ход: шаг 0.40 ед./с, бег 1.5; 12 с бега - выдохся: 3 с идёт 0.30 и не бежит, потом бег с накопленным', () => {
  const sp = spirit();
  for (let t = 0; t < 1 - 1e-9; t += DT) P.move(sp, 1, 0, false, DT);
  assert.ok(Math.abs(sp.x - 0.4) < 1e-6, 'шаг ' + sp.x);
  const x0 = sp.x; for (let t = 0; t < 1 - 1e-9; t += DT) P.move(sp, 1, 0, true, DT);
  assert.ok(Math.abs(sp.x - x0 - 1.5) < 1e-6, 'бег');
  for (let t = 0; t < 11.05; t += DT) P.move(sp, 1, 0, true, DT);
  assert.ok(sp.tired && sp.stamina < 0.2, 'выдохся за 12 с бега');
  const x1 = sp.x; for (let t = 0; t < 1 - 1e-9; t += DT) P.move(sp, 1, 0, true, DT); assert.ok(Math.abs(sp.x - x1 - 0.3) < 1e-6, 'выдохся: 0.30 ' + (sp.x - x1));
  for (let t = 0; t < 2.1; t += DT) P.move(sp, 1, 0, false, DT);
  assert.ok(!sp.tired && sp.stamina > 0.5 && sp.stamina < 5, 'через 3 с снова может бежать с накопленным: ' + sp.stamina);
  const sp2 = spirit(); sp2.stamina = 0; for (let t = 0; t < 8; t += DT) P.move(sp2, 0, 0, false, DT); assert.ok(sp2.stamina > 11.9, 'стоя - полная за 5 с (здесь 8)');
  const sp3 = spirit(); sp3.stamina = 0; for (let t = 0; t < 8; t += DT) P.move(sp3, 1, 0, false, DT); assert.ok(Math.abs(sp3.stamina - 9.6) < 0.05, 'шагом - 8/10 полной за 8 с');
});
test('ход: через воду нельзя, вдоль берега скользит; частокол - только в проёме ворот, ворота для духа открыты всегда', () => {
  const land = (x) => x < 1;   // вода с x >= 1
  const sp = spirit(0, 0.9, 0);
  P.move(sp, 1, 0, false, 1, (x, z) => land(x, z)); assert.equal(sp.x, 0.9, 'в воду не зашёл');
  P.move(sp, 1, 1, false, 1, (x, z) => land(x, z)); assert.equal(sp.x, 0.9); assert.ok(sp.z > 0.2, 'скользит по z');
  const plots = SR.makePlots([0, Math.PI / 2, Math.PI, Math.PI * 1.5]); plots.forEach((p) => { p.land = true; p.state = 'built'; });
  assert.ok(P.wallBlocks(4, 1.5, 6, 1.5, plots, 5), 'через стену нельзя');
  assert.ok(!P.wallBlocks(4, 0, 6, 0, plots, 5), 'в проёме ворот можно');
  plots[0].state = 'none'; assert.ok(!P.wallBlocks(4, 1.5, 6, 1.5, plots, 5), 'непостроенный участок проходим');
});

test('дань: сверх предела - лишнее назад (на землю); дух берёт по очку раз в 0.12 с в 1.4 ед.', () => {
  const s = P.makeSource('saw', 1, 0, 8);
  assert.equal(P.addTribute(s, 3), 0); assert.equal(P.addTribute(s, 7), 2); assert.equal(s.n, 8);
  const sp = spirit(0, 3, 0);
  assert.equal(P.collect(sp, [s], 1).length, 0, 'далеко');
  sp.x = 0; const got = P.collect(sp, [s], 0.5);
  assert.equal(got.length, 4); assert.equal(s.n, 4); assert.equal(sp.wallet.n, 4);
});
test('кошелёк 40: полный - дань остаётся в здании', () => {
  const s = P.makeSource('f', 0, 0, 14); s.n = 14; const sp = spirit(37);
  P.collect(sp, [s], 5); assert.equal(sp.wallet.n, 40); assert.equal(s.n, 11);
});

test('пробел: короткое нажатие - очко на землю; удержание у места - по очку раз в 0.35 с, первое на 0.25 с', () => {
  const sp = spirit(5);
  P.pressDown(sp); P.pressStep(sp, 0.1, null); assert.deepEqual(P.pressUp(sp), ['drop']); assert.equal(sp.wallet.n, 4);
  const place = { key: 'saw', need: 3 }, log = [];
  P.pressDown(sp); for (let t = 0; t < 0.55; t += DT) log.push(...P.pressStep(sp, DT, place));
  assert.deepEqual(log, ['paid'], 'за 0.55 с - одно очко'); assert.equal(P.paid(sp, 'saw'), 1);
  for (let t = 0; t < 0.8; t += DT) log.push(...P.pressStep(sp, DT, place));
  assert.deepEqual(log, ['paid', 'paid', 'done']); assert.deepEqual(P.pressUp(sp), [], 'долгое нажатие не бросает');
  assert.equal(sp.wallet.n, 1);
  assert.equal(P.settle(sp, 'saw', true), 0); assert.equal(P.paid(sp, 'saw'), 0); assert.equal(sp.wallet.n, 1);
});
test('слоты: отпустил раньше - внесённое остаётся, доплатить можно потом; не хватило - "empty"', () => {
  const sp = spirit(2), place = { key: 'mill', need: 4 };
  assert.equal(P.payOne(sp, place), 'paid'); assert.equal(P.payOne(sp, place), 'paid'); assert.equal(P.payOne(sp, place), 'empty');
  assert.equal(P.paid(sp, 'mill'), 2); sp.wallet.n = 5;
  assert.equal(P.payOne(sp, place), 'paid'); assert.equal(P.payOne(sp, place), 'done'); assert.equal(sp.wallet.n, 3);
});
test('слоты: покупка не прошла - очки назад в кошелёк, что не влезло - на землю; место пропало - всё на землю', () => {
  const sp = spirit(0), place = { key: 'x', need: 3 }; sp.wallet.n = 3;
  P.payOne(sp, place); P.payOne(sp, place); P.payOne(sp, place); sp.wallet.n = 39;
  assert.equal(P.settle(sp, 'x', false), 2); assert.equal(sp.wallet.n, 40);
  sp.wallet.n = 1; P.payOne(sp, { key: 'y', need: 5 }); assert.equal(P.forfeit(sp, 'y'), 1); assert.equal(P.paid(sp, 'y'), 0);
});

test('удар: выбивает knock очков; пустой кошелёк - дух уничтожен, в первую ночь - гаснет до рассвета; мёртвый не ходит и не берёт', () => {
  const sp0 = spirit(0); assert.equal(P.hit(sp0, 1, { mercy: true }), 'out'); assert.ok(sp0.alive && sp0.out); assert.equal(P.chaseInfo(sp0), null, 'погасшего не ищут');
  assert.equal(P.hit(sp0, 2, { mercy: true }), 'miss'); assert.ok(P.relight(sp0, 1, 2) && !sp0.out && sp0.x === 1);
  const sp = spirit(4);
  assert.deepEqual(P.hit(sp, 1, { knock: 2 }), { dropped: 2 }); assert.deepEqual(P.hit(sp, 1.01, { knock: 3 }), { dropped: 2 }, 'неуязвимости нет, выбивает сколько есть');
  assert.equal(P.hit(sp, 2), 'dead'); assert.ok(!sp.alive);
  assert.ok(!P.move(sp, 1, 0, false, 1)); const s = P.makeSource('a', 0, 0, 5); s.n = 5; assert.equal(P.collect(sp, [s], 1).length, 0);
  assert.equal(P.scatter(0, 0, 3, 7).length, 3);
});
test('земля: дух втягивает с 1.0 ед.; своё брошенное - не раньше 1.6 с; груз - по цене, если влезает целиком; лежащее не исчезает', () => {
  const sp = spirit(0), G = [{ id: 1, loot: { kind: 'faith' }, x: 0.2, z: 0, noPick: 5, t0: 0 }, { id: 2, loot: { kind: 'tool', tool: 'saw' }, x: 0, z: 0.1 }, { id: 3, loot: { kind: 'orb' }, x: 3, z: 0, t0: 0 }];
  assert.equal(P.pickGround(sp, G, 1).length, 0, 'своё брошенное и инструмент - нет');
  assert.equal(P.pickGround(sp, G, 6).length, 1); assert.equal(sp.wallet.n, 1);
  const val = (g) => (g.loot.kind === 'cargo' ? 3 : P.isCoin(g) ? 1 : 0), C = [{ id: 4, loot: { kind: 'cargo', cargo: 'logs' }, x: 0.5, z: 0 }];
  sp.wallet.n = 38; assert.equal(P.pickGround(sp, C, 9, SPIRIT, val).length, 0, '3 не влезает в 2');
  sp.wallet.n = 30; P.pickGround(sp, C, 9, SPIRIT, val); assert.equal(sp.wallet.n, 33);
  assert.equal(P.expire(G, 1e6), 0, 'не исчезает (Д19)');
});
test('недоплата (Д16): ждёт, пока дух в 2 ед.; ушёл - через 3 с высыпается; места нет - сразу', () => {
  const sp = spirit(5), pl = { key: 'saw', need: 3 }; P.payOne(sp, pl); P.payOne(sp, pl);
  let d = 1.5; const run = (sec) => { let out = []; for (let t = 0; t < sec - 1e-9; t += DT) out = out.concat(P.underpayStep(sp, DT, () => d)); return out; };
  assert.equal(run(10).length, 0); d = 2.5; assert.equal(run(2.9).length, 0); const o = run(0.2); assert.deepEqual(o, [{ key: 'saw', n: 2 }]);
  P.payOne(sp, { key: 'x', need: 2 }); assert.deepEqual(P.underpayStep(sp, DT, () => Infinity), [{ key: 'x', n: 1 }]);
});

// ---- с правилами ночи: придуманный остров, кольцо R = 5, одна прямая дорога с востока
const ANG = [0, Math.PI / 2, Math.PI, Math.PI * 1.5], SIDE = [0, 1, 2, 3];
const route = SR.makeRoute([[14, 0], [0, 0]]);
function nightWith(sp, built = []) {
  const S = SR.createState(ANG, SIDE, { lairs: [{ key: 'A', roads: [0] }] }); S.plots.forEach((p) => { p.land = true; });
  built.forEach((i) => { S.plots[i].state = 'built'; S.plots[i].level = 1; });
  S.isNight = true; S.nightT = 0; S.shut = true; S.breach = S.plots.map(() => false); S.queue = [];
  const log = [];
  const env = { routes: () => route, targets: () => [], take: () => null, hit: () => null, canDouse: () => false,
    spirit: () => P.chaseInfo(sp),
    hitSpirit: () => { const r = P.hit(sp, S.nightT); log.push(r); if (r && r.dropped) for (const q of P.scatter(sp.x, sp.z, r.dropped, log.length)) S.ground.push({ id: S.groundId++, loot: { kind: 'faith' }, x: q.x, z: q.z }); } };
  return { S, env, log };
}
const walkerAt = (S, d) => { const w = SR.spawn(S, 0, route, {}); w.state = 'in'; w.d = d; w.x = 14 - d; w.z = 0; return w; };
const runN = (S, env, sec, each) => { for (let t = 0; t < sec - 1e-9; t += DT) { SR.step(S, DT, env); if (each) each(); } };

test('погоня: чудик видит духа снаружи на 6 ед. - сходит с дороги, бежит 1.05, бьёт; выбитое очко хватает и уносит', () => {
  const sp = spirit(3, 9, 3), { S, env, log } = nightWith(sp, [0]);
  const w = walkerAt(S, 1);   // в 13 от костра, до духа 5
  runN(S, env, 1); assert.ok(w.free && w.chasing, 'погнался'); assert.equal(w.speed, SPIRIT.chase.speed);
  runN(S, env, 8, () => { if (w.loot) return; });
  assert.ok(log.some((r) => r && r.dropped === 1), 'ударил');
  runN(S, env, 3);
  assert.ok((w.loot && w.loot.kind === 'faith') || S.stolen === 1, 'несёт или уже унёс очко (с добычей уходит 1.6): ' + w.state); assert.equal(sp.wallet.n, 2);
});
test('бег уводит от погони, шаг - нет: стоя или шагом дух теряет очки, бегом уходит', () => {
  const run = (useRun) => { const sp = spirit(5, 8, 0), { S, env, log } = nightWith(sp, [0]); walkerAt(S, 4);   // чудик в 2 от духа
    runN(S, env, 10, () => P.move(sp, 0, 1, useRun, DT)); return log.length; };
  assert.ok(run(false) >= 1, 'шагом догнал'); assert.equal(run(true), 0, 'бегом не догнал');
});
test('стены держат: дух внутри кольца, чудик снаружи - не гонится, колотит ворота; пролом - идёт прямо к духу', () => {
  const sp = spirit(3, 3, 0.5), { S, env, log } = nightWith(sp, [0]);
  const w = walkerAt(S, 6);   // в 8 от костра, до духа 5
  runN(S, env, 10); assert.ok(!w.chasing && w.state === 'bang', 'стоит у ворот: ' + w.state); assert.equal(log.length, 0);
  S.plots[0].state = 'broken';   // ворота сломаны
  w.state = 'in'; runN(S, env, 8); assert.ok(log.length >= 1, 'после пролома ударил духа');
});
test('удар при пустом кошельке - дух уничтожен', () => {
  const sp = spirit(0, 9, 1), { S, env, log } = nightWith(sp, [0]); walkerAt(S, 2);
  runN(S, env, 8); assert.ok(log.includes('dead')); assert.ok(!sp.alive);
  assert.equal(P.chaseInfo(sp), null, 'мёртвого не ищут');
});

// ---- с правилами дня: S.spirit
const PLOTS = [{ kind: 'core', land: 'village', x: 3.7, z: 0 }, { kind: 'sawmill', land: 'village', x: 6, z: -6, store: { x: 5.4, z: -5.6 }, rack: { x: 6.8, z: -5.8 }, work: { x: 6, z: -5.4 } }];
test('день с духом: тачка у костра веры не даёт; сумка охотника - дань у костра (событие tribute); костёр не тушат', () => {
  const S = E.createState({ plots: PLOTS, lands: { village: true } }); S.spirit = true;
  S.wallet.n = 10; E.order(S, 1, 'sawmill'); const b = S.buildings.find((q) => q.type === 'sawmill'); E.finishNow(S, b.id);
  const p = S.people[0]; p.task = { type: 'cartOut', b: b.id }; b.cart.n = 3; b.cart.by = p.id; const n0 = S.wallet.n;
  E.arrive(S, p.id); assert.equal(S.wallet.n, n0, 'груз без веры');
  p.bag = 2; p.task = { type: 'deposit' }; S.events.length = 0; E.arrive(S, p.id);
  assert.equal(S.wallet.n, n0); const ev = S.events.find((e) => e.type === 'tribute'); assert.ok(ev && ev.n === 2 && ev.at === 'fire');
  S.wallet.n = 0; S.wallet.ripe = 0; assert.equal(E.canDouse(S), false);
  assert.ok(!E.nightTargets(S).some((t) => t.kind === 'faith'), 'веры у костра нет - она у духа');
});
test('день с духом: удар чудика по жителю с инструментом - сразу бродяга', () => {
  const S = E.createState({ plots: PLOTS, lands: { village: true }, camps: [{ key: 'village', n: 2, x: 8, z: 8 }] }); S.spirit = true;
  const p = S.people[0]; p.role = 'guard'; p.tool = 'bow';
  const loot = E.nightHit(S, { p: p.id }); assert.equal(loot.tool, 'bow'); assert.equal(p.kind, 'tramp');
});

// ---------------------------------------------------------------- бумеранг (28.11)
const walker = (id, x, z, state = 'in') => ({ id, x, z, state, hits: 0 });
const boomRun = (sp, ws, sec, hit, on = true) => { const ev = []; for (let t = 0; t < sec - 1e-9; t += DT) ev.push(...P.boomStep(sp, DT, ws, hit, SPIRIT, on)); return ev; };
test('бумеранг, числа: вполсилы лучника, бросок раз в 2.5 с (как выстрел лучника), дальность 3.0 меньше лучника с земли', () => {
  assert.equal(P.BOOM_ON, true);
  assert.deepEqual([SPIRIT.boom.hit, SPIRIT.boom.every, SPIRIT.boom.range], [0.5, 2.5, 3]);
  assert.equal(SPIRIT.boom.every, DRt.RULES.reload); assert.ok(SPIRIT.boom.range < DRt.RULES.range);
  assert.ok(2 * SPIRIT.boom.range / SPIRIT.boom.speed + SPIRIT.boom.windS < SPIRIT.boom.every, 'успевает вернуться до следующего броска');
});
test('бумеранг: кидает в ближнего в дальности, попадает раз, возвращается; дальше 3.0 - не кидает', () => {
  const sp = spirit(), hits = [], ws = [walker(1, 2.5, 0), walker(2, 1.5, 0), walker(3, 0, 5)];
  const ev = boomRun(sp, ws, 2.4, (id, k) => { hits.push([id, k]); return 'hit'; });
  assert.deepEqual(ev.map((e) => e.type), ['wind', 'throw', 'hit', 'catch']);
  assert.deepEqual(hits, [[2, 0.5]], 'ближний, вполсилы');
  assert.equal(sp.boom.fly, null);
  const far = spirit(); assert.deepEqual(boomRun(far, [walker(3, 0, 3.2)], 3, () => 'hit'), []); assert.ok(far.boom.calm > 2.9);
});
test('бумеранг: бросок раз в 2.5 с; обычного чудика (2 попадания лучника) валят 4 броска, большого (3) - 6', () => {
  for (const [big, n] of [[false, 4], [true, 6]]) {
    const S = SR.createState([0, Math.PI]), w = { id: 7, x: 2, z: 0, state: 'in', hits: 0, need: big ? SR.RULES.hitsBig : 0, loot: null }; S.walkers.push(w);
    const sp = spirit(), hit = (id, k) => SR.hitWalker(S, id, SR.RULES, k);
    const ev = boomRun(sp, S.walkers, 2.5 * n, hit), th = ev.filter((e) => e.type === 'throw'), hh = ev.filter((e) => e.type === 'hit');
    assert.equal(th.length, n, 'бросков ' + th.length); assert.equal(hh.length, n);
    assert.deepEqual(hh.map((e) => e.res), [...Array(n - 1).fill('hit'), 'dead']); assert.equal(w.state, 'dead');
    assert.deepEqual(boomRun(sp, S.walkers, 3, hit).filter((e) => e.type === 'throw'), [], 'в убитого не кидает');
  }
});
test('бумеранг: попадание лучника по-прежнему целое - два убивают', () => {
  const S = SR.createState([0, Math.PI]), w = { id: 1, x: 2, z: 0, state: 'in', hits: 0, need: 0, loot: null }; S.walkers.push(w);
  assert.equal(SR.hitWalker(S, 1), 'hit'); assert.equal(w.hits, 1); assert.equal(SR.hitWalker(S, 1), 'dead');
});
test('бумеранг: кидает на бегу, догоняет убегающего духа; ход духа не меняется', () => {
  const a = spirit(), b = spirit(), ws = [walker(1, -2, 0)], ev = [];
  for (let t = 0; t < 2 - 1e-9; t += DT) { P.move(a, 1, 0, true, DT); P.move(b, 1, 0, true, DT); ev.push(...P.boomStep(a, DT, ws, () => 'hit')); }
  assert.deepEqual(ev.map((e) => e.type), ['wind', 'throw', 'hit', 'catch']); assert.equal(a.x, b.x, 'бег тот же');
});
test('бумеранг: цель пропала в полёте - возвращается без попадания; на замахе - бросок не тратится', () => {
  const sp = spirit(), ws = [walker(1, 3, 0)]; let n = 0;
  const ev = []; for (let t = 0; t < 2; t += DT) { const e = P.boomStep(sp, DT, ws, () => { n++; return 'hit'; }); ev.push(...e); if (e.some((q) => q.type === 'throw')) ws[0].state = 'dive'; }
  assert.deepEqual(ev.map((e) => e.type), ['wind', 'throw', 'catch']); assert.equal(n, 0);
  const s2 = spirit(), w2 = [walker(1, 2, 0)]; P.boomStep(s2, DT, w2, null); assert.ok(s2.boom.wind); w2[0].state = 'dead'; P.boomStep(s2, DT, w2, null);
  assert.equal(s2.boom.wind, null); assert.equal(s2.boom.cool, 0);
});
test('бумеранг: защитника логова и вылезающего не трогает; погасший и мёртвый дух, дух в олене - не кидают', () => {
  for (const st of ['defend', 'emerge', 'dive', 'dead', 'gone']) assert.deepEqual(boomRun(spirit(), [walker(1, 1, 0, st)], 1, () => 'hit'), [], st);
  const out = spirit(); out.out = true; assert.deepEqual(boomRun(out, [walker(1, 1, 0)], 1, () => 'hit'), []);
  const dead = spirit(); dead.alive = false; assert.deepEqual(boomRun(dead, [walker(1, 1, 0)], 1, () => 'hit'), []);
  assert.deepEqual(boomRun(spirit(), [walker(1, 1, 0)], 1, () => 'hit', false), [], 'в олене');
});
test('бумеранг: face - ближний в дальности (дух смотрит на него); никого 3 с - calm, бумеранг на спину', () => {
  const sp = spirit(), ws = [walker(1, 2, 0), walker(2, 0, 1)];
  P.boomStep(sp, DT, ws, null); assert.equal(sp.boom.face, 2); assert.equal(sp.boom.calm, 0);
  ws.length = 0; boomRun(sp, ws, 4, null); assert.equal(sp.boom.face, 0); assert.ok(sp.boom.calm >= SPIRIT.boom.calmS);
});
test('28.11 охота-истукан, FULL_HINT: "полно - пора собрать" - дань у предела или лесопилка встала; куча у истукана - предел store.fire', () => {
  const s = P.makeSource('b1', 0, 0, 12); assert.equal(P.brim(s), false, 'пусто - не полно');
  assert.equal(P.addTribute(s, 9), 0); assert.equal(P.brim(s), false); assert.equal(P.addTribute(s, 6), 3, 'сверх предела - на землю'); assert.equal(P.brim(s), true, 'у предела');
  s.n = 11; assert.equal(P.brim(s), false, 'забрал очко - уже не полно');
  // лесопилка с духом: встаёт на spiritStop грузах (2 вязанки = 6 очков) - полно, хотя до SPIRIT.store.sawmill (12) далеко
  const S = E.createState({ plots: PLOTS, lands: { village: true } }); S.spirit = true; S.wallet.n = 10; E.order(S, 1, 'sawmill'); const b = S.buildings.find((q) => q.type === 'sawmill'); E.finishNow(S, b.id);
  const stop = E.RULES.spiritStop.sawmill, w = P.makeSource('b' + b.id, 0, 0, SPIRIT.store.sawmill); w.n = 6; b.store = Math.ceil(w.n / 3);
  assert.equal(P.brim(w, stop, b.store), true, 'лесопилка встала - полно'); w.n = 3; b.store = 1; assert.equal(P.brim(w, stop, b.store), false);
  assert.equal(SPIRIT.store.fire, 10, 'стопка у истукана - до 10 очков'); const f = P.makeSource('fire', 0, 0, SPIRIT.store.fire); P.addTribute(f, 10); assert.equal(P.brim(f), true);
});
test('28.11 охота-истукан: с духом охотник у истукана - дань "fire" (стопка над истуканом), не в кошелёк', () => {
  assert.equal(E.HUNT_TOTEM, true);
  const S = E.createState({ plots: PLOTS, lands: { village: true }, totem: { x: -1, z: 2.4 } }); S.spirit = true;
  const p = S.people[0]; p.role = 'guard'; p.tool = 'bow'; p.bag = 2; p.game = 2; p.task = null;
  E.step(S, 0.1, { dayT: 30, phase: 'day' }); assert.equal(p.task.type, 'idol'); assert.deepEqual([p.goal.x, p.goal.z], [-1, 2.4]);
  const n0 = S.wallet.n; S.events.length = 0; E.arrive(S, p.id);
  assert.equal(S.wallet.n, n0, 'не в кошелёк - в стопку'); const ev = S.events.find((e) => e.type === 'tribute'); assert.ok(ev && ev.n === 2 && ev.at === 'fire');
});

console.log(`\n${passed} прошло, ${failed} упало`);
if (failed) process.exit(1);
