// Проверка поправки 3.6 "Карта острова: локации и условия" (решения Лёши 22:06) на голом node: node game/tests/locs.test.mjs
// Правила мест - src/econ-rules.js (жители, работы, грузы), цена подъёма и полуциферблат - src/locs-rules.js,
// раскладка - src/layout.js и src/terrain.js. Жителей водит moveStraight - по прямой со скоростями правил.
import assert from 'node:assert/strict';
import * as E from '../src/econ-rules.js';
import * as LR from '../src/locs-rules.js';
import { RULES as SIEGE } from '../src/siege-rules.js';
import { LAY, EAST_SAWMILL, CAMP_MEADOW, LAIR_W_FOREST, OUTER_OFF, SHOAL_ON } from '../src/layout.js';
const CK = CAMP_MEADOW ? 'spring' : 'forestE';   // земля лагеря на 4 места (раунд 4, п. 5: Олений луг; было - Восточный лес)
import { REGIONS, PATHS, withAll, height } from '../src/terrain.js';

const { RULES } = E;
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e.stack || e.message || e).split('\n').slice(0, 4).join('\n     ')); }
}
const DT = 1 / 10, CYC = RULES.dayS + RULES.duskS + RULES.nightS;
const phaseOf = (t) => (t < RULES.dayS ? 'day' : t < RULES.dayS + RULES.duskS ? 'dusk' : 'night');
// идёт время с секунды суток from (по умолчанию - где сейчас); возвращает, где остановились
function run(S, sec, from = S.dayT) { let t = from; for (let k = 0; k < Math.round(sec / DT); k++) { t += DT; const T = t % CYC; E.step(S, DT, { dayT: T, phase: phaseOf(T) }); E.moveStraight(S, DT); } return t % CYC; }
// до секунды суток at (через ночь, если надо)
const until = (S, at) => run(S, ((at - S.dayT) % CYC + CYC) % CYC);
const CORE = Array.from({ length: 6 }, (_, i) => { const a = i / 6 * Math.PI * 2; return { kind: 'core', land: 'village', x: Math.cos(a) * 3.7, z: Math.sin(a) * 3.7 }; });
const FAR = Object.fromEntries(LAY.plots.far.map((b) => [b.kind, b]));
// бэклог: Отмель (В6 теста руками 5): при SHOAL_ON = false площадки корабля в раскладке нет - правила разбора корабля
// проверяем на той же площадке, записанной здесь (место из layout.js до выключения)
const WRECK_OFF = { key: 'shoal', kind: 'wreck', x: -8.75, z: -14.05, r: 1.25, store: { x: -7.45, z: -13.45 }, rack: null, work: { x: -7.9, z: -13.55 } };
const fp = (b) => ({ kind: b.kind, land: b.key, x: b.x, z: b.z, rot: 0, store: b.store, rack: b.rack, work: b.work, far: true, meadow: b.meadow || null });
const PLOTS = [...CORE,
  { kind: 'fishery', land: 'beach', x: -3.2, z: 7.2, store: { x: -1.1, z: 6.6 }, rack: { x: -0.3, z: 7.3 }, work: { x: -2.5, z: 8.4 } },
  fp(FAR.rye), fp(FAR.oakmill), fp(FAR.stand), fp(FAR.wreck || WRECK_OFF)];
const FISH = 6, RYE = 7, OAK = 8, STAND = 9, WRECK = 10;
const ALL = { village: true, forestE: true, forestW: true, beach: true, east: true, pond: true, stones: true, tree: true, spring: true, shoal: true };
const fresh = (lands = ALL, extra = {}) => E.createState({ plots: PLOTS, tent: { x: -0.8, z: -8.45 }, fire: { x: 0, z: 0 }, totem: { x: -1, z: 2.4 }, totem0: { x: -1.5, z: -6.2 },
  camps: LAY.camps, meadows: [{ x: 6, z: 4, r: 1.5 }], berry: LAY.berry, lands, ...extra });
const peasants = (S) => S.people.filter((p) => p.kind === 'peasant');
const tramps = (S) => S.people.filter((p) => p.kind === 'tramp');
const kids = (S) => S.people.filter((p) => p.decor === 'kid');
// плотники: n жителей с молотом (без плотницкой - для проверок работ)
function carpenters(S, n) { const out = []; for (const p of peasants(S)) if (out.length < n && !p.role) { p.role = 'carpenter'; p.tool = 'hammer'; out.push(p); } return out; }
// поставить постройку готовой с работником (инструмент уже взят)
function staffed(S, plot, type, role = RULES.racks[type] && RULES.racks[type].role) {
  S.wallet.n += 100; assert.equal(E.order(S, plot, type), 'ok', type);
  const b = S.buildings.at(-1); E.finishNow(S, b.id);
  if (role) { const p = peasants(S).find((q) => !q.role); p.role = role; p.tool = b.rack.tool; p.work = b.id; b.worker = p.id; p.task = null; p.x = b.workPos.x; p.z = b.workPos.z; }
  return b;
}
const addPeasants = (S, n) => { const t = S.buildings[0]; for (let i = 0; i < n; i++) { const p = { id: S.ids++, kind: 'peasant', decor: null, role: null, tool: null, home: t.id, work: null, camp: -1, slot: -1, x: 0.5 * i, z: 1, task: null, goal: null, arrived: true, seq: 0, bag: 0 }; S.people.push(p); } };

// ---------------------------------------------------------------- раскладка и цены
test('раскладка: в Восточном лесу нет лесопилки; Глухой лагерь в чаще за логовом - 3 места, пополнение 135 с', () => {
  assert.equal(EAST_SAWMILL, false);
  assert.ok(!LAY.plots.build.some((b) => b.key === 'forestE'), 'места лесопилки Восточного леса нет');
  const c = LAY.camps.find((q) => q.key === CK), l = LAY.lair('forestE');
  assert.equal(c.n, 3); assert.ok(!c.refill, "28.11: своего срока нет - действует RULES.campRefill (135 с)");
  if (CAMP_MEADOW) { const st = LAY.plots.far.find((b) => b.kind === 'stand'); assert.ok(Math.hypot(c.x - st.x, c.z - st.z) < 0.8, 'на месте засидки Оленьего луга'); assert.ok(!LAY.camps.some((q) => q.key === 'forestE'), 'в Восточном лесу лагеря нет'); }
  else { assert.ok(Math.hypot(c.x - 11.6, c.z + 11.2) < 0.01, 'около (11.6, -11.2)'); assert.ok(Math.hypot(c.x, c.z) > Math.hypot(l.x, l.z), 'дальше логова от костра'); }
});
test('раскладка: кружки у стен - одно поле (ЮВ, 39 градусов), бывшее поле СЗ - под дом', () => {
  const f = LAY.plots.outer.filter((q) => q.kind === 'field');
  assert.equal(f.length, 1); assert.equal(f[0].deg, 39);
  const nw = LAY.plots.outer.find((q) => q.deg === -147); if (OUTER_OFF.includes(-147)) assert.equal(nw, undefined, 'Б8 теста руками 5: дом на западе выключен'); else { assert.equal(nw.kind, 'house'); assert.equal(nw.rad, 0.95); }
  assert.deepEqual(RULES.menu.house, ['house'], 'на месте под дом поля нет');
  assert.ok(!RULES.menu.core.includes('field'), 'поле с мельницей - только в ржаных зонах');
});
test('раскладка: дальние земли без логов; ветки дорог - не тропы чудиков (дорог 8); всё на суше', () => {
  for (const k of LR.FAR_LANDS) assert.ok(!LAY.lairs.some((l) => l.key === k), k + ': логова нет');
  assert.equal(LAY.lairs.length, 6, 'логов 6 - победа по-прежнему 6 логов');
  assert.equal(LAY.roads.length, 8); assert.equal(PATHS.length, LAY.roads.reduce((n, l) => n + l.length - 1, 0));
  assert.deepEqual(LAY.plots.far.map((b) => [b.key, b.kind]), [['stones', 'rye'], ['tree', 'oakmill'], ['spring', 'stand'], ...(SHOAL_ON ? [['shoal', 'wreck']] : [])]);
  if (!SHOAL_ON) assert.ok(!LAY.farRoads.some((f) => f.key === 'shoal'), 'Отмель выключена: ветки дороги нет');
  const sh = REGIONS.find((r) => r.key === 'shoal'); assert.ok(sh && Math.hypot(sh.x + 8.5, sh.z + 13.5) < 1.0, 'Отмель около (-8.5, -13.5)');
  assert.ok(!REGIONS.some((r) => /отшельник/i.test(r.name)), 'острова отшельника нет');
  withAll(() => {
    for (const f of LAY.farRoads) for (let k = 1; k < f.full.length; k++) for (let t = 0; t <= 1; t += 0.1) { const [ax, az] = f.full[k - 1], [bx, bz] = f.full[k]; assert.ok(height(ax + (bx - ax) * t, az + (bz - az) * t) > 0.3, f.key + ': дорога по суше'); }
    for (const b of LAY.plots.far) assert.ok(height(b.x, b.z) > 0.25 && height(b.store.x, b.store.z) > 0.3, b.key + ': место на суше');
  });
  const ry = LAY.farRoads.find((f) => f.key === 'stones'), l7 = LAY.roads[7];
  assert.deepEqual(ry.pts[0], l7[l7.length - (LAIR_W_FOREST ? 2 : 1)], 'дорога дола - от конца дороги логова Западного леса (раунд 4, п. 7: от развилки перед логовом)');
  if (LAIR_W_FOREST) { const lw = LAY.lair('forestW'); assert.deepEqual(l7[l7.length - 1], [lw.x, lw.z]); assert.deepEqual(LAY.roads[2][LAY.roads[2].length - 1], [lw.x, lw.z]); assert.ok(Math.hypot(lw.x - ry.pts[0][0], lw.z - ry.pts[0][1]) > 1.8, 'логово не на тропе к долу'); }
  console.log('     путь от костра: ' + LAY.farRoads.map((f) => f.key + ' ' + f.full.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - f.full[i][0], p[1] - f.full[i][1]), Math.hypot(...f.full[0])).toFixed(1)).join(', '));
});
test('цена подъёма: дальние земли 4 веры, ближние с логовом - 1 (решение 22:06, пункт 3)', () => {
  for (const k of ['stones', 'tree', 'spring', 'shoal']) assert.equal(LR.landCost(k), 4, k);
  for (const k of ['village', 'forestE', 'forestW', 'pond', 'beach', 'east']) assert.equal(LR.landCost(k), 1, k);
});
test('полуциферблат: дуга день 150 + закат 20 + ночь 100, колокол на 150-й, солнце днём, луна ночью', () => {
  assert.deepEqual([LR.DIAL.dayS, LR.DIAL.duskS, LR.DIAL.nightS], [SIEGE.dayS, SIEGE.duskS, SIEGE.nightS]);
  const m = LR.dialMarks(); assert.ok(Math.abs(m.bell - 150 / 270) < 1e-9); assert.ok(Math.abs(m.dusk - 170 / 270) < 1e-9);
  assert.deepEqual([LR.dialHand(0).k, LR.dialHand(0).sun, LR.dialHand(0).part], [0, true, 'day']);
  assert.deepEqual([LR.dialHand(155).sun, LR.dialHand(155).part], [true, 'dusk']);
  assert.deepEqual([LR.dialHand(200).sun, LR.dialHand(200).part], [false, 'night']);
  assert.equal(LR.dialHand(270).k, 1);
  const a = LR.dialPoint(0, 100, 60, 50), b = LR.dialPoint(0.5, 100, 60, 50), c = LR.dialPoint(1, 100, 60, 50);
  assert.deepEqual([a.x, a.y, b.x, b.y, c.x, c.y], [50, 60, 100, 10, 150, 60], 'слева направо по верхней дуге');
});

// ---------------------------------------------------------------- Глухой лагерь
test('Глухой лагерь: 3 бродяги с подъёмом леса, найм 1 вера, место занимается через 135 с (28.11)', () => {
  const S = fresh({ village: true, [CK]: true }); addPeasants(S, 0); S.buildings[0].type = 'house';
  const c = S.camps.find((q) => q.key === CK); assert.equal(tramps(S).filter((p) => p.camp === c.id).length, 3);
  const f0 = S.wallet.n, t = tramps(S).find((p) => p.camp === c.id); assert.equal(E.hire(S, t.id), 'ok'); assert.equal(S.wallet.n, f0 - 1);
  run(S, 134, 10); assert.equal(c.slots.filter((x) => x !== null).length, 2, '134 с - место ещё пустое');
  run(S, 1.5); assert.equal(c.slots.filter((x) => x !== null).length, 3, '135 с - бродяга вернулся');
});
test('нанятый, пойманный чудиком за воротами, - снова бродяга, вера за найм пропала; дошедший до кольца - житель', () => {
  const S = fresh({ village: true, [CK]: true }); S.buildings[0].type = 'house';
  const t = tramps(S)[0]; E.hire(S, t.id); const p = E.byId(S, t.id);
  assert.equal(p.newHire, true); const n0 = E.residents(S), f0 = S.wallet.n;
  E.step(S, DT, { dayT: 151, phase: 'dusk' });   // колокол: он ещё в лесу
  assert.equal(E.nightHit(S, { p: p.id }), null);
  assert.equal(p.kind, 'tramp', 'сразу бродяга, без второго удара'); assert.equal(E.residents(S), n0 - 1); assert.equal(S.wallet.n, f0);
  // дошёл до деревни - обычный житель: от одного удара бродягой не становится
  const S2 = fresh({ village: true, [CK]: true }); S2.buildings[0].type = 'house';
  const t2 = tramps(S2)[0]; E.hire(S2, t2.id); const p2 = E.byId(S2, t2.id); p2.x = 1; p2.z = 1; run(S2, 0.5, 10);
  assert.equal(p2.newHire, false); E.nightHit(S2, { p: p2.id }); assert.equal(p2.kind, 'peasant');
});

// ---------------------------------------------------------------- Ржаной дол
test('Ржаной дол: мельница - только после расчистки валунов; расчистка 2 веры, 60 с одного плотника, 40 с двумя', () => {
  const S = fresh(); addPeasants(S, 2);
  assert.equal(E.canOrder(S, RYE, 'mill'), 'stones', 'валуны: мельницу не поставить');
  assert.deepEqual(E.menu(S, RYE).map((m) => [m.type, m.cost]), [['clear', 2], ['mill', 8]]);
  const f0 = S.wallet.n; assert.equal(E.order(S, RYE, 'clear'), 'ok'); assert.equal(S.wallet.n, f0 - 2);
  assert.equal(E.canOrder(S, RYE, 'clear'), 'max', 'одна расчистка');
  const j = E.plotJob(S, RYE); assert.equal(j.need, 60);
  carpenters(S, 1); const at = S.plots[RYE];
  peasants(S).filter((p) => p.role === 'carpenter').forEach((p) => { p.x = at.x; p.z = at.z; });
  run(S, 59, 5); assert.ok(!S.plots[RYE].cleared); run(S, 1.5); assert.ok(S.plots[RYE].cleared, 'один плотник - 60 с');
  const S2 = fresh(); addPeasants(S2, 2); E.order(S2, RYE, 'clear'); carpenters(S2, 2).forEach((p) => { p.x = at.x; p.z = at.z; });
  run(S2, 40.5, 5); assert.ok(S2.plots[RYE].cleared, 'два плотника - 40 с');
  assert.equal(E.canOrder(S2, RYE, 'mill'), 'ok');
});
test('Ржаной дол: работа расчистки сохраняется; плотники уходят заранее, чтобы успеть к воротам; утром доделывают', () => {
  const S = fresh(); addPeasants(S, 2); E.order(S, RYE, 'clear'); const at = S.plots[RYE];
  const [c] = carpenters(S, 1); c.x = at.x; c.z = at.z;
  const leave = RULES.dayS + RULES.duskS - (Math.hypot(at.x, at.z) * RULES.roadK / RULES.runSpeed + RULES.farHomeMargin);
  run(S, 50, 100); const w = E.plotJob(S, RYE).work; assert.ok(Math.abs(w - (leave - 100)) < 1.5, 'работали до ' + leave.toFixed(0) + '-й: ' + w.toFixed(1));
  assert.notEqual(c.task.type, 'build', 'к колоколу плотник уже идёт домой'); assert.ok(Math.abs(c.goal.speed - RULES.runSpeed) < 1e-9, 'бегом');
  run(S, 19.5); assert.ok(Math.hypot(c.x, c.z) < 5.5, 'у ворот до их закрытия (170-я): ' + Math.hypot(c.x, c.z).toFixed(1));
  run(S, 120); assert.equal(E.plotJob(S, RYE).work, w, 'ночью работа стоит, но не пропадает');
  run(S, 80); assert.ok(S.plots[RYE].cleared, 'утром доделали');
});
test('Ржаной дол: мельница 8, коса 2; 6 мешков муки на 80-й, если жнец пришёл до 50-й; телега на 6, 0.30, 36 веры', () => {
  const S = fresh(); addPeasants(S, 1); S.plots[RYE].cleared = true;
  const b = staffed(S, RYE, 'mill'); assert.deepEqual([RULES.build.mill.cost, E.toolCost('scythe')], [8, 2]);
  assert.equal(E.cartCap(b), 6); const reaper = E.byId(S, b.worker);
  until(S, 0); run(S, 0.2); reaper.x = b.workPos.x; reaper.z = b.workPos.z; run(S, 2);   // пришёл утром
  assert.ok(b.dawnOk); until(S, 79.9); assert.equal(b.store, 0); run(S, 0.3);
  assert.equal(b.cart.state, 'moving', 'урожай - сразу в телегу'); assert.equal(b.cart.n, 6);
  assert.equal(reaper.task.type, 'cartOut'); assert.ok(Math.abs(reaper.goal.speed - 0.30) < 1e-9, 'телега тянется 0.30');
  const f0 = S.wallet.n, eta = Math.hypot(reaper.x, reaper.z) / 0.30; run(S, eta + 2); assert.ok(S.dayT < 150, 'телега у костра до колокола: ' + S.dayT.toFixed(1));
  assert.equal(S.wallet.n - f0, 36, 'мешок муки 6 веры');
  // опоздал к утру - урожая в этот день нет
  const S2 = fresh(); addPeasants(S2, 1); S2.plots[RYE].cleared = true; const b2 = staffed(S2, RYE, 'mill'), r2 = E.byId(S2, b2.worker);
  r2.x = 0; r2.z = 0; r2.task = null; run(S2, 0.2, 0);
  assert.equal(r2.task.type, 'work'); r2.goal.speed = 0.1; until(S2, 90); assert.ok(!b2.dawnOk && b2.store === 0, 'жнец не успел - урожая нет');
});
test('Ржаной дол ночью: мука на складе мельницы цела (ветка без логова), брошенная на дороге телега - добыча', () => {
  const S = fresh(); addPeasants(S, 1); S.plots[RYE].cleared = true; const b = staffed(S, RYE, 'mill');
  b.store = 6; const keys = E.nightTargets(S).map((t) => t.kind + ':' + t.b);
  assert.ok(!keys.includes('store:' + b.id), 'склад дальней постройки не цель');
  b.cart.state = 'dropped'; b.cart.n = 6; b.cart.x = -10; b.cart.z = 0;
  const c = E.nightTargets(S).find((t) => t.kind === 'cart'); assert.ok(c); assert.deepEqual(E.nightTake(S, c), { kind: 'cargo', cargo: 'flour' });
  assert.equal(E.groundValue({ kind: 'cargo', cargo: 'flour' }), 6);
});

// ---------------------------------------------------------------- Старая роща
test('Старая роща: дубовая лесопилка 4, пила 2; колода раз в 15 с, колода 6 веры, тачка на 3 - 18 за ходку', () => {
  const S = fresh(); addPeasants(S, 1); const b = staffed(S, OAK, 'oakmill');
  assert.deepEqual([RULES.build.oakmill.cost, b.rack.tool, E.toolCost('saw'), E.cartCap(b)], [4, 'saw', 2, 3]);
  const w = E.byId(S, b.worker); w.x = b.workPos.x; w.z = b.workPos.z; run(S, 1, 5);
  run(S, 15); assert.equal(b.store, 1, 'колода за 15 с'); run(S, 30);
  assert.equal(b.cart.state, 'moving'); assert.equal(b.cart.n, 3);
  const f0 = S.wallet.n; run(S, 60); assert.equal(S.wallet.n - f0, 18);
});

// ---------------------------------------------------------------- Олений луг
test('Олений луг: засидка 2 веры - олени (3 на лугу); первый свободный лучник охотится на оленя, тушу несёт 0.36, +3 веры', () => {
  const S = fresh(); addPeasants(S, 2); S.meadows = []; S.hares.length = 0;   // зайцев нет: считаем только оленя
  for (const p of peasants(S).slice(0, 2)) { p.role = 'guard'; p.tool = 'bow'; }
  assert.equal(S.deer.length, 0); staffed(S, STAND, 'stand', null); assert.equal(RULES.build.stand.cost, 2);
  assert.equal(S.deer.length, 3); for (const p of peasants(S)) p.task = null;
  run(S, 0.2, 5); const hunters = peasants(S).filter((p) => p.task && p.task.type === 'hunt' && p.task.deer);
  assert.equal(hunters.length, 1, 'на оленя - один охотник');
  const h = hunters[0], f0 = S.wallet.n; h.x = h.task.hare.x + 0.5; h.z = h.task.hare.z; run(S, RULES.deer.aim + 1);
  assert.equal(h.task.type, 'haul'); assert.ok(Math.abs(h.goal.speed - 0.36) < 1e-9); assert.equal(S.deer.length, 2);
  run(S, Math.hypot(h.x, h.z) / 0.36 + 1); assert.equal(S.wallet.n - f0, 3, 'туша у костра - 3 веры');
});
test('дальние земли под вечер: работник дальней постройки и охотник за оленем уходят домой так, чтобы успеть к воротам', () => {
  const S = fresh(); addPeasants(S, 2); const b = staffed(S, OAK, 'oakmill'), w = E.byId(S, b.worker); w.x = b.workPos.x; w.z = b.workPos.z;
  staffed(S, STAND, 'stand', null); const g = peasants(S).find((p) => !p.role); g.role = 'guard'; g.tool = 'bow'; g.task = null; S.meadows = []; S.hares.length = 0;
  run(S, 1, 100); assert.equal(w.task.type, 'work'); assert.ok(g.task.type === 'hunt' && g.task.deer);
  run(S, 49); assert.ok(E.farLate(S, b.workPos)); assert.notEqual(w.task.type, 'work', 'лесоруб ушёл'); assert.ok(!(g.task.type === 'hunt' && g.task.deer), 'за оленем под вечер не идут');
  until(S, RULES.dayS + RULES.duskS); assert.ok(Math.hypot(w.x, w.z) < 5.5, 'лесоруб у ворот к их закрытию: ' + Math.hypot(w.x, w.z).toFixed(1));
});
test('Олений луг: олень отрастает 1 за 75 с до 3; по колоколу туша падает на землю, утром её несут дети', () => {
  const S = fresh(); addPeasants(S, 1); staffed(S, STAND, 'stand', null);
  S.deer.splice(0, 2); run(S, 74, 5); assert.equal(S.deer.length, 1); run(S, 1.5); assert.equal(S.deer.length, 2);
  const g = peasants(S)[0]; g.role = 'guard'; g.tool = 'bow'; g.carry = { kind: 'cargo', cargo: 'deer' }; g.task = { type: 'haul' }; g.x = 12; g.z = -1;
  E.bell(S); assert.equal(g.carry, null); assert.ok(S.ground.some((q) => q.loot.cargo === 'deer'), 'туша лежит у дороги');
});

// ---------------------------------------------------------------- Отмель
test('Отмель: корабль разбирают только в отлив (до 75-й), 3 части по 25 с; прилив уносит недоделанную часть', () => {
  const S = fresh(); addPeasants(S, 2); const at = S.plots[WRECK].work;
  assert.deepEqual(E.menu(S, WRECK).map((m) => [m.type, m.cost, m.ok]), [['wreck', 0, true]]);
  assert.equal(E.order(S, WRECK, 'wreck'), 'ok'); carpenters(S, 1).forEach((p) => { p.x = at.x; p.z = at.z; });
  run(S, 25.5, 30); assert.equal(S.plots[WRECK].parts, 1, 'часть за 25 с');
  run(S, 10); assert.ok(E.plotJob(S, WRECK).work > 5); run(S, 15); assert.equal(E.plotJob(S, WRECK).work, 0, '75-я секунда: прилив - работа пропала');
  assert.equal(E.plotJob(S, WRECK).builders.length, 0, 'плотники ушли'); run(S, 20); assert.equal(E.plotJob(S, WRECK).work, 0, 'после прилива не работают');
});
test('Отмель: с части - 4 обломка по 1 вере (несут дети); после последней рыбакам корзина раз в 40 с вместо 60', () => {
  const S = fresh(); addPeasants(S, 3); E.order(S, WRECK, 'wreck'); const at = S.plots[WRECK].work;
  carpenters(S, 2).forEach((p) => { p.x = at.x; p.z = at.z; });
  run(S, 18, 1); assert.equal(S.plots[WRECK].parts, 1, 'два плотника - 17 с на часть');
  assert.equal(S.ground.filter((g) => g.loot.cargo === 'debris').length, 4); assert.equal(E.groundValue(S.ground[0].loot), 1);
  run(S, 36); assert.equal(S.plots[WRECK].parts, 3); assert.equal(S.boat, true); assert.equal(E.plotJob(S, WRECK), null);
  assert.equal(E.canOrder(S, WRECK, 'wreck'), 'max', 'разбирать больше нечего');
  const fs = staffed(S, FISH, 'fishery'), w = E.byId(S, fs.worker); w.x = fs.workPos.x; w.z = fs.workPos.z; run(S, 1);
  const t0 = S.dayT; let t = 0; while (fs.store === 0 && t < 70) { run(S, 0.5); t += 0.5; } assert.ok(t >= 39 && t <= 41, 'улов за 40 с: ' + t + ' (с ' + t0 + ')');
});

// ---------------------------------------------------------------- ягодник
test('Ягодник мыса (фон): при 2 домах за день 4 корзины, их носят дети, корзина 1 вера', () => {
  const S = fresh({ village: true, east: true }); addPeasants(S, 1);
  run(S, 60, 1); assert.equal(S.berry.ripe, 0, 'палатка - домов нет, ягод нет');
  for (const k of [0, 1]) { S.wallet.n += 2; E.order(S, k, 'house'); E.finishNow(S, S.buildings.at(-1).id); }
  run(S, 0.5); assert.equal(kids(S).length, RULES.decor.perHouse ? 4 : 1, 'Ж5: по 2 ребёнка в доме (носит ягоды один - на каждый второй дом)');
  const f0 = S.wallet.n; run(S, 89, 1); assert.equal(S.berry.today, 3); run(S, 60); assert.equal(S.berry.today, 4, 'за день - 4');
  const fromKids = S.wallet.n - f0; assert.ok(fromKids >= 3 && fromKids <= 4, 'дети принесли корзины: ' + fromKids);
  until(S, 0); run(S, 1); assert.equal(S.berry.today, 0, 'новый день - новые ягоды');
});

console.log('\n' + passed + ' прошло, ' + failed + ' упало');
if (failed) process.exitCode = 1;
