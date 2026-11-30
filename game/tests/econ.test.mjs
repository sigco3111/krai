// Проверка правил дня (src/econ-rules.js) на голом node: node game/tests/econ.test.mjs
// Остров придуманный: костёр в (0, 0), палатка на севере, 6 площадок деревни, площадка у стен, лесопилка у леса, лагерь бродяг.
// Жителей водит moveStraight - по прямой со скоростями правил; в игре их водит картинка (econ.js + life.js).
import assert from 'node:assert/strict';
import * as E from '../src/econ-rules.js';
import { RULES as SIEGE } from '../src/siege-rules.js';
import { ADULT_SPEED } from '../src/pace.js';

const { RULES } = E;
E.RULES.nightBuild = false;   // эти проверки - о старом правиле "по колоколу стройка стоит"; с 26.11 стройка в городе идёт ночью (флаг nightBuild)
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e.stack || e.message || e).split('\n').slice(0, 4).join('\n     ')); }
}
const DT = 1 / 10;
// идёт день: dayT растёт от from; phase - по суткам siege-rules (день 150, закат 20, ночь 100)
const phaseOf = (t) => (t < RULES.dayS ? 'day' : t < RULES.dayS + RULES.duskS ? 'dusk' : 'night');
function run(S, sec, from = S.dayT) { let t = from; for (let k = 0; k < Math.round(sec / DT); k++) { t += DT; const T = t % (RULES.dayS + RULES.duskS + RULES.nightS); E.step(S, DT, { dayT: T, phase: phaseOf(T) }); E.moveStraight(S, DT); } return t; }
const CORE = Array.from({ length: 6 }, (_, i) => { const a = i / 6 * Math.PI * 2; return { kind: 'core', land: 'village', x: Math.cos(a) * 3.7, z: Math.sin(a) * 3.7 }; });
const PLOTS = [...CORE,
  { kind: 'house', land: 'village', x: 6.4, z: 1 },
  { kind: 'field', land: 'village', x: -6.5, z: 2 },
  { kind: 'sawmill', land: 'forestE', x: 6, z: -9.4, store: { x: 5.4, z: -8.6 }, rack: { x: 6.8, z: -8.8 }, work: { x: 6, z: -8.8 } },
];
const SAW = 8, HOUSE_OUT = 6, FIELD = 7;
const fresh = (lands = { village: true }) => E.createState({ plots: PLOTS, tent: { x: -0.8, z: -8.45 }, fire: { x: 0, z: 0 }, totem: { x: -1, z: 2.4 }, totem0: { x: -1.5, z: -6.2 },
  camps: [{ key: 'forestE', n: 2, x: 9.2, z: -6.7 }], meadows: [{ x: 6, z: 4, r: 1.5 }, { x: -6, z: -3, r: 1.5 }], lands });
const peasants = (S) => S.people.filter((p) => p.kind === 'peasant');
const tramps = (S) => S.people.filter((p) => p.kind === 'tramp');
// дать постройке готового работника: стоит, инструмент куплен и взят
function staffed(S, plot, type) {
  S.wallet.n += 100; assert.equal(E.order(S, plot, type), 'ok');
  const b = S.buildings.at(-1); b.job.work = b.job.need; const c = S.people.find((p) => p.kind === 'peasant' && !p.role);
  c.role = 'carpenter'; run(S, 60, 1); assert.equal(b.state, 'done', type + ' построен');
  return b;
}

test('числа: сутки как у частокола, скорости правила 15, старт 3.5 и прогон 3.4б', () => {
  assert.deepEqual([RULES.dayS, RULES.duskS, RULES.nightS], [SIEGE.dayS, SIEGE.duskS, SIEGE.nightS]);
  assert.equal(RULES.speed, ADULT_SPEED); assert.deepEqual([RULES.cartSpeed, RULES.runSpeed], [0.36, 0.70]);
  assert.deepEqual([RULES.startFaith, RULES.startPeople, RULES.cap.tent, RULES.cap.house, RULES.cargoFaith, RULES.cartMax], [16, 2, 2, 4, 3, 3]);
  assert.deepEqual([RULES.build.house.cost, RULES.build.carpentry.cost, RULES.build.smithy.cost, RULES.build.upgrade.cost, RULES.toolCost, RULES.hireCost], [4, 1, 2, 2, 2, 1]);
  assert.equal(RULES.build.house.first, 2, '27.11: первый дом (онбординг) - 2, дальше 4');
  const S = fresh(); assert.equal(E.costOf(S, 'house'), RULES.build.house.first);
  S.buildings.push({ id: 999, type: 'house', state: 'done' }); assert.equal(E.costOf(S, 'house'), RULES.build.house.cost, 'второй дом - полная цена');
  assert.deepEqual([RULES.prod.sawmill.every, RULES.prod.fishery.n, RULES.hares.max, RULES.hares.regrow], [45, 1, 3, 70]);   // 27.11: было 30, 2, 4, 45
});
test('старт: 16 веры, одна палатка на 2, двое безработных, мест нет', () => {
  const S = fresh({});
  assert.equal(S.wallet.n, 16);
  assert.deepEqual(S.buildings.map((b) => [b.type, b.state]), [['tent', 'done']]);
  assert.equal(peasants(S).length, 2); assert.equal(E.unemployed(S).length, 2);
  assert.equal(E.capacity(S), 2); assert.equal(E.freeBeds(S), 0);
  assert.equal(tramps(S).length, 0, 'лагерь на неподнятой земле пуст');
});
test('до подъёма долины площадки закрыты; после - меню площадки деревни: дом, плотницкая, кузня', () => {
  const S = fresh({});
  assert.equal(E.canOrder(S, 0, 'carpentry'), 'closed');
  E.setLand(S, 'village', true);
  assert.deepEqual(E.menu(S, 0).map((m) => [m.type, m.cost, m.ok]), [['house', 2, true], ['carpentry', 1, true], ['smithy', 2, true]]);
  assert.deepEqual(E.menu(S, HOUSE_OUT).map((m) => m.type), ['house']);
  assert.deepEqual(E.menu(S, FIELD).map((m) => m.type), ['field', 'house']);
  assert.equal(E.canOrder(S, SAW, 'sawmill'), 'closed', 'лесопилка - только на поднятом лесу');
  assert.equal(E.canOrder(S, 0, 'sawmill'), 'no', 'лесопилки нет в меню деревни');
  E.setDry(S, 1, false); assert.equal(E.canOrder(S, 1, 'house'), 'closed', 'площадка у воды');
});
test('найм без места в доме - отказ, вера не списывается', () => {
  const S = fresh({ village: true, forestE: true });
  assert.equal(tramps(S).length, 2, 'в поднятом лесу 2 бродяги');
  const t = tramps(S)[0];
  assert.equal(E.hire(S, t.id), 'nobed'); assert.equal(S.wallet.n, 16); assert.equal(t.kind, 'tramp');
});
test('первую плотницкую строят безработные; стройка без плотника стоит', () => {
  const S = fresh();
  assert.equal(E.order(S, 0, 'carpentry'), 'ok'); assert.equal(S.wallet.n, 15);
  assert.equal(E.order(S, 1, 'carpentry'), 'max', 'плотницкая одна');
  assert.equal(E.order(S, 2, 'house'), 'ok'); assert.equal(S.wallet.n, 13);
  run(S, 40, 1);
  const carp = S.buildings.find((b) => b.type === 'carpentry'), house = S.buildings.find((b) => b.type === 'house');
  assert.equal(carp.state, 'done', 'крестьяне построили плотницкую');
  assert.equal(house.state, 'queued', 'дом без плотника не строится'); assert.equal(house.job.work, 0);
  assert.equal(carp.rack.n, 0); assert.equal(carp.rack.max, 2);
});
test('стройка: 12 с работы одним строителем, двое - быстрее; к стройке не больше двух', () => {
  const S = fresh(); E.order(S, 0, 'carpentry'); const b = S.buildings.at(-1);
  // все уже у площадки: считаем только работу
  for (const p of peasants(S)) { p.x = b.x; p.z = b.z; }
  E.step(S, DT, { dayT: 1, phase: 'day' }); E.moveStraight(S, DT);
  assert.equal(b.job.builders.length, 2);
  let t = 0; while (b.state !== 'done' && t < 20) { E.step(S, DT, { dayT: 2 + t, phase: 'day' }); E.moveStraight(S, DT); t += DT; }
  assert.ok(Math.abs(t - 12 / RULES.twoBuilders) < 0.3, 'двое строят 12 с работы за ' + t.toFixed(1));
});
test('молот: житель берёт его сам и становится плотником; плотник строит дом', () => {
  const S = fresh(); E.order(S, 0, 'carpentry'); run(S, 40, 1);
  const carp = S.buildings.find((b) => b.type === 'carpentry');
  assert.equal(E.buyTool(S, carp.id), 'ok'); assert.equal(carp.rack.n, 1); assert.equal(S.wallet.n, 13);
  run(S, 30);
  const c = S.people.find((p) => p.role === 'carpenter'); assert.ok(c, 'появился плотник'); assert.equal(c.tool, 'hammer'); assert.equal(carp.rack.n, 0);
  assert.equal(E.order(S, 1, 'house'), 'ok');
  run(S, 50);
  const h = S.buildings.find((b) => b.type === 'house'); assert.equal(h.state, 'done', 'плотник построил дом');
  assert.equal(E.capacity(S), 6); assert.equal(E.freeBeds(S), 4);
});
test('стойка: отказ без веры, при полной стойке и при занятой роли постройки', () => {
  const S = fresh(); E.order(S, 0, 'carpentry'); run(S, 40, 1);
  const carp = S.buildings.find((b) => b.type === 'carpentry');
  assert.equal(E.buyTool(S, carp.id), 'ok'); assert.equal(E.buyTool(S, carp.id), 'ok'); assert.equal(E.buyTool(S, carp.id), 'full');
  S.wallet.n = 1; carp.rack.n = 0; assert.equal(E.buyTool(S, carp.id), 'nofaith'); assert.equal(S.wallet.n, 1);
  const S2 = fresh({ village: true, forestE: true }); const saw = staffed(S2, SAW, 'sawmill');
  assert.equal(E.buyTool(S2, saw.id), 'ok'); run(S2, 40); assert.ok(saw.worker, 'у лесопилки работник');
  assert.equal(E.buyTool(S2, saw.id), 'taken', 'второй пилы не продают');
});
test('найм: при свободном месте 1 вера; нанятый сразу берёт висящий инструмент', () => {
  const S = fresh({ village: true, forestE: true });
  const saw = staffed(S, SAW, 'sawmill'); E.order(S, 2, 'house'); run(S, 60); assert.equal(S.buildings.find((b) => b.type === 'house').state, 'done');
  // оба стартовых заняты (один плотник), пилу берёт нанятый
  const other = S.people.find((p) => p.kind === 'peasant' && !p.role); other.role = 'carpenter';
  assert.equal(E.buyTool(S, saw.id), 'ok'); run(S, 2);
  const t = tramps(S)[0], f0 = S.wallet.n;
  assert.equal(E.hire(S, t.id), 'ok'); assert.equal(S.wallet.n, f0 - 1); assert.equal(t.kind, 'peasant'); assert.equal(t.task.type, 'fetch');
  run(S, 30); assert.equal(t.role, 'sawyer'); assert.equal(saw.worker, t.id);
  const t2 = tramps(S)[0]; assert.equal(E.hire(S, t2.id), 'ok'); E.step(S, DT, { dayT: 100, phase: 'day' });
  assert.ok(['pray', 'fire'].includes(t2.task.type), 'без висящего инструмента - к костру или тотему, а не ' + t2.task.type);
});
test('лагерь: бродяга приходит раз в пол суток (135 с), по одному (28.11)', () => {
  const S = fresh({ village: true, forestE: true }); staffed(S, 2, 'house');
  const t = tramps(S)[0]; assert.equal(E.hire(S, t.id), 'ok'); assert.equal(tramps(S).length, 1);
  run(S, 134); assert.equal(tramps(S).length, 1); run(S, 1.5); assert.equal(tramps(S).length, 2);
});
test('работник везёт полную тачку: 3 груза = 9 веры у костра; пока везёт, постройка стоит', () => {
  const S = fresh({ village: true, forestE: true }); const saw = staffed(S, SAW, 'sawmill');
  assert.equal(E.buyTool(S, saw.id), 'ok'); run(S, 60, 2);
  const w = S.people.find((p) => p.role === 'sawyer'); assert.ok(w && w.arrived && w.task.type === 'work');
  // 27.11: вязанка раз в 45 с (было 30). Склад 2 (было 1 и 59 с ожидания): с 45 с две вязанки - тачка ушла бы к вечеру
  const ev = RULES.prod.sawmill.every; saw.prodT = 0; saw.store = 2;
  run(S, ev - 1, 1); assert.equal(saw.store, 2, 'вязанка раз в ' + ev + ' с: за ' + (ev - 1) + ' с ни одной'); assert.equal(w.task.type, 'work');
  run(S, 2); assert.equal(w.task.type, 'cartOut', 'третья вязанка - тачка полна, везёт'); assert.equal(saw.cart.n, 3); assert.equal(saw.store, 0);
  assert.equal(w.goal.speed, RULES.cartRun, 'днём работник с тачкой - лёгким бегом (решение 22:10)');
  const f0 = S.wallet.n; let t = 0;
  while (w.task.type === 'cartOut' && t < 60) { run(S, DT); t += DT; assert.equal(saw.store, 0, 'склад не растёт, пока работник в дороге'); }
  assert.equal(S.wallet.n, f0 + 9, 'у костра 3 груза по 3 веры');
  assert.equal(w.task.type, 'cartBack'); run(S, 40); assert.equal(saw.cart.state, 'parked'); assert.equal(w.task.type, 'work');
});
test('под вечер работник везёт неполную тачку, если осталась одна ходка', () => {
  const S = fresh({ village: true, forestE: true }); const saw = staffed(S, SAW, 'sawmill');
  E.buyTool(S, saw.id); run(S, 60, 2);
  const w = S.people.find((p) => p.role === 'sawyer'); saw.store = 1; saw.prodT = 0;
  const trip = E.tripS(S, saw); assert.ok(trip > 20 && trip < 100, 'ходка ' + trip.toFixed(0));
  run(S, 3, RULES.dayS - trip - 5); assert.equal(w.task.type, 'work', 'до вечера ещё есть время');
  run(S, 3); assert.equal(w.task.type, 'cartOut'); assert.equal(saw.cart.n, 1);
});
test('колокол: тачку бросают на месте с грузом, все бегут в укрытие; утром работник довозит', () => {
  const S = fresh({ village: true, forestE: true }); const saw = staffed(S, SAW, 'sawmill');
  E.buyTool(S, saw.id); run(S, 60, 2);
  const w = S.people.find((p) => p.role === 'sawyer'); saw.store = 3; run(S, 0.2, 100);
  assert.equal(w.task.type, 'cartOut'); run(S, 4);
  const at = { x: w.x, z: w.z };
  E.step(S, DT, { dayT: RULES.dayS + 0.01, phase: 'dusk' });
  assert.equal(saw.cart.state, 'dropped'); assert.equal(saw.cart.n, 3); assert.ok(Math.hypot(saw.cart.x - at.x, saw.cart.z - at.z) < 1e-6, 'тачка стоит, где бросили');
  for (const p of peasants(S)) { assert.equal(p.task.type, 'shelter'); assert.equal(p.goal.speed, RULES.runSpeed); }
  const f0 = S.wallet.n; run(S, 110, RULES.dayS + 0.01); assert.equal(S.wallet.n, f0, 'ночью груз не доезжает');
  assert.equal(saw.cart.state, 'dropped');
  run(S, 1, 0); assert.equal(w.task.type, 'cartPick', 'утром - за брошенной тачкой');
  run(S, 60); assert.equal(S.wallet.n, f0 + 9);
});
test('колокол: стройка и производство стоят до рассвета', () => {
  const S = fresh(); E.order(S, 0, 'carpentry');
  E.step(S, DT, { dayT: 1, phase: 'day' }); run(S, 1.5);
  E.step(S, DT, { dayT: 151, phase: 'dusk' }); const j = S.queue[0], w0 = j.work;
  run(S, 100, 151); assert.equal(j.work, w0); assert.equal(j.builders.length, 0);
});
test('охота: сторож бьёт зайца, при себе до 2 веры; с 2 верами идёт к костру (Ж3: сумка 5 - проверка на старой сумке 2)', () => {
  const bag0 = RULES.hares.bag; RULES.hares.bag = 2; try {
  const S = fresh(); const sm = staffed(S, 0, 'smithy'); assert.equal(sm.rack.max, 4);
  assert.ok(S.hares.length >= 2, 'зайцы есть');
  E.buyTool(S, sm.id); run(S, 30, 2);
  const g = S.people.find((p) => p.role === 'guard'); assert.ok(g); assert.equal(g.tool, 'bow');
  let t = 0; while (g.bag < 2 && t < 120) { run(S, DT); t += DT; }
  assert.equal(g.bag, 2); run(S, DT);
  assert.equal(g.task.type, 'deposit'); assert.deepEqual([g.goal.x, g.goal.z], [0, 0]);
  const f0 = S.wallet.n; t = 0; while (g.task.type === 'deposit' && t < 60) { run(S, DT); t += DT; }
  assert.equal(S.wallet.n, f0 + 2); assert.equal(g.bag, 0);
  } finally { RULES.hares.bag = bag0; }
});
test('28.11 Лёша: сумка охотника - максимум 2 очка; с 1 очком не идёт к костру (обход и охота), с 2 - к костру', () => {
  assert.equal(RULES.hares.bag, 2);
  const S = fresh(); const sm = staffed(S, 0, 'smithy'); E.buyTool(S, sm.id); run(S, 30, 2);
  const g = S.people.find((p) => p.role === 'guard'); g.bag = 1; S.hares.push({ x: 6, z: 4, by: 0, id: S.ids++ }); g.task = null; run(S, DT);
  assert.notEqual(g.task.type, 'deposit', 'с 1 очком - не к костру, обход или охота: ' + g.task.type);
  g.bag = 2; g.task = null; run(S, DT); assert.equal(g.task.type, 'deposit', 'с 2 - к костру');
});
// 28.11 охота-истукан (Лёша 28.11 09:32, econ-rules.js HUNT_TOTEM)
const huntS = () => { const S = fresh(); S.spirit = true; const sm = staffed(S, 0, 'smithy'); S.wallet.n = 20; const cp = peasants(S).find((p) => p.role === 'carpenter'); cp.role = null; cp.task = null;
  E.buyTool(S, sm.id, 'bow'); run(S, 30, 2); const g = S.people.find((p) => p.tool === 'bow'); assert.ok(g, 'лучник'); return { S, g }; };
const toIdol = (S, g, max = 60) => { let t = 0; while (g.task && g.task.type === 'idol' && t < max) { run(S, DT, 40 + t); t += DT; } return t; };
test('28.11 охота-истукан: после 2 уловов за выход охотник бегом несёт дичь к истукану, оставляет очки в стопке над ним и снова охотится', () => {
  assert.equal(E.HUNT_TOTEM, true); assert.equal(RULES.hares.trip, 2);
  const { S, g } = huntS(); S.hares.length = 0; S.hareT = -1e9;
  g.x = 9; g.z = 3; g.game = 1; g.bag = 1; S.drops.push({ id: S.ids++, x: 9.4, z: 3, by: 0, n: 1 }); g.task = null; run(S, DT, 40);
  assert.equal(g.task.type, 'loot', 'сначала подбирает второго зайца'); run(S, 3, 40.1);
  assert.equal(g.game, 2, 'два зайца в руках'); assert.equal(g.bag, 2); assert.equal(g.task.type, 'idol', 'к истукану: ' + g.task.type);
  assert.deepEqual([g.goal.x, g.goal.z], [S.totem.x, S.totem.z], 'истукан деревни - большой тотем (S.totem)'); assert.equal(g.goal.speed, RULES.roleRun, 'бегом');
  S.events.length = 0; toIdol(S, g);
  const tr = S.events.find((e) => e.type === 'tribute'); assert.ok(tr && tr.n === 2 && tr.at === 'fire' && tr.idol, 'очки - дань в стопку (источник "fire" у истукана): ' + JSON.stringify(tr));
  assert.ok(S.events.some((e) => e.type === 'gameIn' && e.n === 2), 'дичь сдана'); assert.equal(g.bag, 0); assert.equal(g.game, 0);
  assert.ok(['patrol', 'hunt', 'watch'].includes(g.task.type), 'снова охота: ' + g.task.type);
});
test('28.11 охота-истукан: дух забрал очки у охотника лично - дичь в руках остаётся, охотник всё равно несёт её к истукану (очков не оставляет); 1 улов - охотится дальше', () => {
  const { S, g } = huntS(); S.hares.length = 0; S.hareT = -1e9;
  g.x = 9; g.z = 3; g.game = 1; g.bag = 1; g.task = null; run(S, DT, 40); assert.notEqual(g.task.type, 'idol', 'с одним уловом - не к истукану: ' + g.task.type);
  g.bag = 0;   // дух подошёл и забрал (spirit.js источник 'h')
  S.drops.push({ id: S.ids++, x: g.x + 0.4, z: g.z, by: 0, n: 1 }); g.task = null; run(S, 3, 41);
  assert.equal(g.game, 2); assert.equal(g.bag, 1, 'в сумке - очко второго зайца'); assert.equal(g.task.type, 'idol');
  g.bag = 0; S.events.length = 0; toIdol(S, g);
  assert.ok(!S.events.some((e) => e.type === 'tribute'), 'очков нет - нечего оставлять'); assert.ok(S.events.some((e) => e.type === 'gameIn'), 'дичь сдана'); assert.equal(g.game, 0);
});
test('28.11 охота-истукан: по колоколу охотник с дичью - на пост (дичь и очки при нём), утром - к истукану; без духа - к костру, как было', () => {
  const { S, g } = huntS(); S.gates = [{ x: 0, z: -4.4 }];
  g.game = 2; g.bag = 2; g.task = null; run(S, DT, 100); assert.equal(g.task.type, 'idol');
  run(S, 1, RULES.dayS + 0.5); assert.ok(['post', 'gate'].includes(g.task.type), 'по колоколу - к посту: ' + g.task.type); assert.equal(g.game, 2); assert.equal(g.bag, 2);
  run(S, 1, 0.5); assert.equal(g.task.type, 'idol', 'утром - к истукану');
  const S2 = fresh(); const sm = staffed(S2, 0, 'smithy'); E.buyTool(S2, sm.id); run(S2, 30, 2);
  const h = S2.people.find((p) => p.role === 'guard'); h.bag = 2; h.game = 2; h.task = null; run(S2, DT); assert.equal(h.task.type, 'deposit', 'без духа - к костру');
  assert.deepEqual(E.campDrop(S2), S2.fire); S2.spirit = true; assert.deepEqual(E.campDrop(S2), S2.totem);
});
test('28.11 охота-истукан: всё, что носят в лагерь (дети - упавшее и ягоды, туша оленя), - к истукану, дань - в стопку над ним', () => {
  const S = fresh(); S.spirit = true; for (const k of [0, 1]) { S.wallet.n += 4; E.order(S, k, 'house'); E.finishNow(S, S.buildings.at(-1).id); } run(S, 0.2);
  S.ground = [{ id: 'g1', loot: { kind: 'cargo', cargo: 'debris' }, x: 3, z: 3 }];
  run(S, 0.2); const kid = S.people.find((p) => p.task && p.task.type === 'gather'); assert.ok(kid, 'ребёнок пошёл за упавшим');
  let t = 0; while (kid.task.type === 'gather' && t < 30) { run(S, DT); t += DT; }
  assert.equal(kid.task.type, 'bring'); assert.deepEqual([kid.goal.x, kid.goal.z], [S.totem.x, S.totem.z], 'несёт к истукану');
  S.events.length = 0; t = 0; while (kid.task.type === 'bring' && t < 30) { run(S, DT); t += DT; }
  assert.ok(S.events.some((e) => e.type === 'tribute' && e.at === 'fire' && e.n === 1), 'дань в стопку');
  // туша оленя: к истукану
  const g = peasants(S)[0]; g.role = 'guard'; g.tool = 'bow'; S.deerOn = true; S.deer = [{ id: S.ids++, x: g.x + 0.3, z: g.z, by: g.id }];
  g.task = { type: 'hunt', hare: S.deer[0], aim: RULES.deer.aim, deer: true }; g.arrived = true; run(S, DT);
  assert.equal(g.task.type, 'haul'); assert.deepEqual([g.goal.x, g.goal.z], [S.totem.x, S.totem.z], 'туша - к истукану');
});
test('тест руками 5, Ж1: лучники днём обходят частокол поодиночке в 3-8 от стены, стоят и смотрят; заяц ближе 4.5 - стреляют с 3; под вечер - к воротам', () => {
  const S = fresh(); S.hares.length = 0; S.haresOn = true; const sm = staffed(S, 0, 'smithy'); S.wallet.n = 20;
  const cp = peasants(S).find((p) => p.role === 'carpenter'); cp.role = null; cp.task = null;
  E.buyTool(S, sm.id, 'bow'); E.buyTool(S, sm.id, 'bow'); S.hareT = -1e9; run(S, 20, 2);
  const A = S.people.filter((p) => p.tool === 'bow'); assert.equal(A.length, 2);
  const P = RULES.patrol, goals = [];
  for (let k = 0; k < 600; k++) { run(S, 0.1); for (const a of A) if (a.task.type === 'patrol') goals.push([a.id, a.goal.x, a.goal.z]); }
  assert.ok(A.every((a) => a.task.type === 'patrol'), 'обход: ' + A.map((a) => a.task.type));
  const rs = goals.map(([, x, z]) => Math.hypot(x, z)); assert.ok(rs.every((r) => r >= RULES.ringR + 1.2 - 1e-6 && r <= RULES.ringR + P.far + 1e-6), 'точки снаружи у стены: ' + Math.min(...rs).toFixed(1) + '..' + Math.max(...rs).toFixed(1));
  assert.ok(new Set(goals.map((g) => g[1].toFixed(2))).size >= 6, 'ходят по разным точкам');
  assert.ok(Math.hypot(A[0].goal.x - A[1].goal.x, A[0].goal.z - A[1].goal.z) >= P.apart - 1e-6, 'не группой');
  const a = A[0]; S.hares.push({ x: a.x + 4, z: a.z, by: 0, id: S.ids++ }); run(S, 0.2);
  assert.equal(a.task.type, 'hunt'); assert.ok(a.task.shoot); assert.ok(Math.hypot(a.goal.x - (a.task.hare.x), a.goal.z - a.task.hare.z) <= P.shoot + 1e-6, 'с дальности выстрела');
  const bag0 = a.bag; run(S, RULES.hares.aim + 8); assert.equal(a.bag, bag0 + 1, 'заяц в сумке');
  run(S, 5, RULES.dayS - P.home + 1); assert.ok(A.every((q) => ['watch', 'deposit'].includes(q.task.type)), 'под вечер у ворот (или несёт сумку к костру): ' + A.map((q) => q.task.type));
});
test('ревью, Ж1: под вечер (patrolLate) лучник с обходом за дальним зайцем не идёт - сразу к воротам', () => {
  const S = fresh(); S.spirit = true; const sm = staffed(S, 0, 'smithy'); S.wallet.n = 20;
  const cp = peasants(S).find((p) => p.role === 'carpenter'); cp.role = null; cp.task = null; S.hares.length = 0; S.haresOn = true; S.hareT = -1e9;
  S.gates = [{ x: 0, z: -4.4 }];
  E.buyTool(S, sm.id, 'bow'); run(S, 20, 61); const a = S.people.find((p) => p.tool === 'bow'); assert.ok(a);
  run(S, 50, 82);
  S.hares.push({ x: 14, z: 14, by: 0, id: S.ids++ });
  run(S, 2, RULES.dayS - RULES.patrol.home + 1);
  assert.equal(a.task.type, 'watch', 'под вечер - у ворот: ' + a.task.type); assert.deepEqual([a.goal.x, a.goal.z], [0, -4.4]);
  assert.ok(S.hares.every((h) => h.by !== a.id), 'заяц за ним не числится');
});
const fresh6 = () => E.createState({ plots: PLOTS, tent: { x: -0.8, z: -8.45 }, fire: { x: 0, z: 0 }, totem: { x: -1, z: 2.4 }, totem0: { x: -1.5, z: -6.2 },
  camps: [], meadows: [{ x: 6, z: 4, r: 1.5 }, { x: -6, z: -3, r: 1.5 }], lands: { village: true }, startPeople: 6 });
test('27.11 охота: лучник охотится за своими воротами (по ночному посту), лучники одних ворот - в разных полосах; под вечер - к своим воротам', () => {
  assert.equal(E.HUNT_BY_GATE, true);
  const S = fresh6(); S.spirit = true; const sm = staffed(S, 0, 'smithy'); S.wallet.n = 40;
  const cp = peasants(S).find((p) => p.role === 'carpenter'); cp.role = null; cp.task = null; S.hares.length = 0; S.haresOn = true; S.hareT = -1e9;
  S.gates = [{ x: 0, z: -5 }, { x: 5, z: 0 }, { x: 0, z: 5 }, { x: -5, z: 0 }]; S.huntGates = [{ side: 0, x: 0, z: -5 }, { side: 2, x: 0, z: 5 }];
  for (let i = 0; i < 4; i++) E.buyTool(S, sm.id, 'bow');
  run(S, 20, 2);
  const A = S.people.filter((p) => p.tool === 'bow').sort((a, b) => a.id - b.id); assert.equal(A.length, 4, 'лучников 4');
  // ночные посты: первые трое - у северных ворот, четвёртый - у южных
  A.forEach((a, k) => { S.posts[a.id] = { kind: 'gate', side: k < 3 ? 0 : 2, x: 0, z: k < 3 ? -4.4 : 4.4 }; a.huntGate = undefined; });
  for (const a of A) { E.huntGateOf(S, a); a.task = null; }   // обход, выбранный до постов, не в счёт
  S.posts = {};   // утром постов нет (их считают с полудня) - ворота остаются ночные
  assert.deepEqual(A.map((a) => a.huntGate), [0, 0, 0, 2]);
  const ang = (q) => Math.atan2(q.z, q.x), dif = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const goals = new Map(A.map((a) => [a.id, []]));
  for (let k = 0; k < 900; k++) { run(S, 0.1, 30 + k * 0.1); for (const a of A) if (a.task && a.task.type === 'patrol') goals.get(a.id).push(ang(a.goal)); }
  const H = RULES.hunt.half;
  for (const a of A) { const g = goals.get(a.id), ga = a.huntGate === 0 ? -Math.PI / 2 : Math.PI / 2; assert.ok(g.length > 20, 'обход у ' + a.id); assert.ok(g.every((x) => dif(x, ga) <= H + 1e-6), 'в секторе своих ворот: ' + a.id + ' ' + a.huntGate + ' ' + g.filter((x) => dif(x, ga) > H).slice(0, 5).map((x) => (x * 180 / Math.PI).toFixed(0)) + ' n=' + g.filter((x) => dif(x, ga) > H).length + '/' + g.length); }
  // северные - каждый в своей полосе (ширина полосы 2H/3): средние углы разнесены, полосы не пересекаются
  const mean = (g) => Math.atan2(g.reduce((s, x) => s + Math.sin(x), 0), g.reduce((s, x) => s + Math.cos(x), 0));
  const m = A.slice(0, 3).map((a) => mean(goals.get(a.id)));
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(dif(m[i], m[j]) > H * 0.4, 'полосы разные: ' + m.map((x) => (x * 180 / Math.PI).toFixed(0)));
  for (const a of A.slice(0, 3)) { const L = E.huntLane(S, a); assert.ok(goals.get(a.id).every((x) => dif(x, L.c) <= L.w + 1e-6), 'в своей полосе: ' + a.id); }
  // под вечер - к своим воротам
  run(S, 3, RULES.dayS - RULES.patrol.home + 1);
  for (const a of A) { assert.equal(a.task.type, 'watch', 'под вечер у ворот: ' + a.task.type); assert.deepEqual([a.goal.x, a.goal.z], a.huntGate === 0 ? [0, -5] : [0, 5]); }
});
test('27.11 охота: заяц появляется в полосе лучника, у кого в полосе зайцев меньше', () => {
  const S = fresh6(); S.spirit = true; const sm = staffed(S, 0, 'smithy'); S.wallet.n = 40;
  const cp = peasants(S).find((p) => p.role === 'carpenter'); cp.role = null; cp.task = null; S.hares.length = 0; S.haresOn = true;
  S.meadows = []; for (let a = 0; a < 64; a++) for (const r of [7, 9, 11]) S.meadows.push({ x: Math.cos(a / 64 * Math.PI * 2) * r, z: Math.sin(a / 64 * Math.PI * 2) * r });
  S.gates = [{ x: 0, z: -5 }, { x: 0, z: 5 }]; S.huntGates = [{ side: 0, x: 0, z: -5 }, { side: 2, x: 0, z: 5 }];
  E.buyTool(S, sm.id, 'bow'); E.buyTool(S, sm.id, 'bow'); run(S, 20, 2);
  const A = S.people.filter((p) => p.tool === 'bow'); assert.equal(A.length, 2);
  A[0].huntGate = 0; A[1].huntGate = 2;
  const cnt = [0, 0];
  for (let k = 0; k < 8; k++) { E.spawnHareNow(S); const h = S.hares.at(-1); cnt[h.z < 0 ? 0 : 1]++; }
  assert.ok(cnt[0] >= 3 && cnt[1] >= 3, 'зайцы с обеих сторон: ' + cnt);
});
test('тест руками 5, Ж7: с духом лесопилка встаёт на 2 вязанках дани (6 очков), пока дух не заберёт; дубовая - колода раз в 50 с', () => {
  assert.deepEqual(RULES.spiritStop, { sawmill: 2, oakmill: 2 }); assert.equal(RULES.prod.oakmill.spiritEvery, 50);
  const S = fresh({ village: true, forestE: true }); S.spirit = true; const sw = staffed(S, SAW, 'sawmill'); S.wallet.n = 10;
  const cp = peasants(S).find((p) => p.role === 'carpenter'); cp.role = null; cp.task = null; E.buyTool(S, sw.id); run(S, 40, 2);
  assert.ok(sw.worker !== null, 'лесоруб есть');
  const n0 = S.events.length; run(S, 140, 42); const c = S.events.slice(n0).filter((e) => e.type === 'cargo' && e.b === sw.id).length;
  assert.equal(sw.store, 2); assert.ok(c <= 2, 'вязанок за 140 с: ' + c);
  sw.store = 0; run(S, 80, 2); assert.ok(sw.store >= 1, 'дань забрали - рубит снова');
});
// 27.11: max 3 (было 4), regrow 70 (было 45). При spread без лучников потолок hareMax = max(3, 2 + 0) = 3, а отрастание
// hareRegrow = min(70, dayS / perDay) = 50 - не реже perDay зайцев на лучника за день
test('охота: зайцев без лучников не больше 3, днём +1 за regrow (70, но не реже perDay за день), ночью не отрастают', () => {
  const S = fresh(), st = RULES.hares.start, mx = E.hareMax(S), rg = E.hareRegrow(S);
  assert.deepEqual([st, mx, rg], [2, 3, Math.min(RULES.hares.regrow, RULES.dayS / RULES.hares.perDay)]); assert.equal(S.hares.length, st);   // 27.11: perDay 2 - без лучников regrow 70
  run(S, rg - 1, 1); assert.equal(S.hares.length, st); run(S, 1.5); assert.equal(S.hares.length, st + 1);
  run(S, (mx - st) * rg + 5); assert.equal(S.hares.length, mx, 'потолок ' + mx);
  S.hares.length = 1; S.hareT = 0; run(S, 95, RULES.dayS + 1); assert.equal(S.hares.length, 1, 'ночью не отрастают');
});
test('палатка улучшается до дома плотником: 2 веры, 15 с, мест 2 -> 4', () => {
  const S = fresh(); assert.equal(E.upgradeTent(S), 'ok'); assert.equal(S.wallet.n, 14); assert.equal(E.upgradeTent(S), 'no');
  run(S, 30, 1); const t = S.buildings[0]; assert.equal(t.type, 'tent', 'без плотника не улучшается'); assert.equal(E.capacity(S), 2);
  peasants(S)[0].role = 'carpenter'; run(S, 40);
  assert.equal(t.type, 'house'); assert.equal(E.capacity(S), 4);
});
test('декор: женщины и дети появляются с домами, кузнец с кузней; в счёт жителей не идут', () => {
  const S = fresh(); run(S, 1, 1); assert.equal(S.people.filter((p) => p.kind === 'decor').length, 0, 'на старте с палаткой декора нет');
  staffed(S, 1, 'house'); staffed(S, 2, 'smithy');
  const d = S.people.filter((p) => p.kind === 'decor').map((p) => p.decor).sort();
  assert.deepEqual(d, ['kid', 'kid', 'smith', 'woman', 'woman'], 'Ж5: в доме 2 женщины и 2 ребёнка'); assert.equal(E.residents(S), 2);
  run(S, 1, RULES.dayS + 1); for (const p of S.people.filter((q) => q.kind === 'decor')) assert.equal(p.task.type, 'home', 'по колоколу декор - в дом');
});
test('тест руками 5, Ж5: по 2 женщины и 2 ребёнка в каждый дом; подбирают упавшее только kids детей (по одному на два дома)', () => {
  const S = fresh(); for (const k of [0, 1, 3]) { S.wallet.n += 2; E.order(S, k, 'house'); E.finishNow(S, S.buildings.at(-1).id); } run(S, 0.2);
  const homes = S.buildings.filter((b) => b.type === 'house');
  for (const h of homes) for (const kind of ['woman', 'kid']) assert.equal(S.people.filter((p) => p.decor === kind && p.home === h.id).length, 2, kind + ' в доме ' + h.id);
  S.ground = Array.from({ length: 6 }, (_, i) => ({ id: 'g' + i, loot: { kind: 'faith' }, x: 1 + i * 0.3, z: 1 }));
  run(S, 0.2); assert.equal(S.people.filter((p) => p.task && p.task.type === 'gather').length, 2, 'собирают двое (3 дома)');
});
test('тотем: шар за 40 с при трёх молящихся, меньше - медленнее, ночью нет; молятся только безработные', () => {
  assert.equal(E.totemRate(3), 1 / 40); assert.equal(E.totemRate(5), 1 / 40); assert.ok(Math.abs(E.totemRate(0) - 0.45 / 40) < 1e-12); assert.equal(E.totemRate(3, true), 0);
  const S = fresh(); run(S, 30, 1); assert.equal(E.prayingNow(S), 2, 'двое безработных молятся');
  S.people[0].role = 'carpenter'; S.people[0].task = null; run(S, 20); assert.equal(E.prayingNow(S), 1);
});
test('поле: 6 мешков на 95-й секунде, если жнец был с утра; две тачки (Ж10: флаг fieldGrow выключен - как было)', () => {
  const fg = RULES.fieldGrow.on; RULES.fieldGrow.on = false; try {
  const S = fresh(); const f = staffed(S, FIELD, 'field'); E.buyTool(S, f.id); run(S, 30, 2);
  const w = S.people.find((p) => p.role === 'reaper'); assert.ok(w);
  run(S, 0.2, 140); E.step(S, DT, { dayT: 151, phase: 'dusk' }); run(S, 100, 151);
  f.store = 0; f.cart.n = 0; f.cart.state = 'parked';   // что поле дало в первый день, не считаем
  run(S, 25, 0); assert.ok(f.dawnOk, 'жнец пришёл на поле с утра'); run(S, 71, 25);
  assert.ok(f.harvested); assert.equal(f.cart.n + f.store, 6); assert.equal(w.task.type, 'cartOut');
  } finally { RULES.fieldGrow.on = fg; }
});
test('тест руками 5, Ж10: поле растёт 2 суток - 5 веры за сбор раз в 2 дня (жнец с утра); с мельницей (20 веры, 27.11) - второе поле, вторая коса, 5 + 5', () => {
  assert.deepEqual(RULES.fieldGrow, { on: true, days: 2, faith: 5 }); assert.deepEqual(RULES.fieldMillUp, { on: true, cost: 20, s: 30 });   // 27.11 Лёша: 20 (было 8)
  const S = fresh(); S.spirit = true; const f = staffed(S, FIELD, 'field'); E.buyTool(S, f.id); run(S, 30, 2);
  assert.equal(f.sownDay, 1); assert.equal(E.cargoFaithOf('sack'), 1); const cyc = RULES.dayS + RULES.duskS + RULES.nightS;
  const day = (t) => { const n0 = S.events.length; const t1 = run(S, cyc, t); const n = S.events.slice(n0).filter((e) => e.type === 'cargo' && e.b === f.id).reduce((a, e) => a + e.n * E.cargoFaithOf('sack'), 0); S.events.length = 0; return [t1, n]; };
  const got = []; let t = 32; for (let d = 0; d < 5; d++) { const [t1, n] = day(t); t = t1; got.push(n); }
  assert.deepEqual(got, [0, 0, 5, 0, 5], 'вера по суткам (окна от 32-й секунды): ' + got);   // посев в день 1 - сбор в день 3, 5
  assert.ok(E.fieldGrowth(S, f) > 0 && E.fieldGrowth(S, f) <= 1);
  // улучшение: 20 веры (27.11, было 8), плотник строит; на стойке место для второй косы; два жнеца с утра - 10 веры за сбор
  const C = E.RULES.fieldMillUp.cost; S.wallet.n = C - 1; assert.equal(E.canFieldUp(S, f.id), 'nofaith'); S.wallet.n = C + 12; assert.equal(E.fieldUp(S, f.id), 'ok'); assert.equal(S.wallet.n, 12);
  assert.equal(E.canFieldUp(S, f.id), 'max'); const c = S.people.find((p) => p.kind === 'peasant' && !p.role); if (c) { c.role = 'carpenter'; c.task = null; }
  if (!S.people.some((p) => p.role === 'carpenter')) { const q = S.people.find((p) => p.kind === 'peasant' && p.role !== 'reaper'); q.role = 'carpenter'; q.task = null; }
  E.finishNow(S, f.id); assert.ok(f.millUp); assert.equal(f.rack.max, 2); assert.equal(f.rack.crew, 2);
  const extra = { id: S.ids++, kind: 'peasant', decor: null, role: null, tool: null, home: null, work: null, camp: -1, slot: -1, x: f.x, z: f.z, task: null, goal: null, arrived: true, seq: 0, bag: 0 }; S.people.push(extra);
  assert.equal(E.buyTool(S, f.id), 'ok', 'вторая коса'); t = run(S, 20, t % cyc + 1);
  assert.equal(E.crewOf(S, f), 2, 'два жнеца'); assert.equal(E.canBuy(S, f.id), 'full');
  const got2 = []; for (let d = 0; d < 3; d++) { const [t1, n] = day(t); t = t1; got2.push(n); }
  assert.ok(got2.includes(10), 'с мельницей 5 + 5 за сбор: ' + got2);
});
test('ворота частокола строят плотники (правило 23): без плотника работа стоит; один - 10 с работы; по колоколу бросают', () => {
  const S = fresh(); const j = E.orderWork(S, { key: 'gate0', x: 0.2, z: -4.4, need: 10 }); assert.ok(j); assert.equal(E.orderWork(S, { key: 'gate0', x: 0, z: 0, need: 10 }), null, 'дважды не встаёт');
  run(S, 30, 1); assert.equal(j.work, 0, 'безработные ворота не строят');
  const c = peasants(S)[0]; c.role = 'carpenter'; c.task = null; let done = null;
  for (let k = 0; k < 400 && !done; k++) { run(S, 0.1); done = S.events.find((e) => e.type === 'workDone'); S.events.length = 0; }
  assert.equal(done.key, 'gate0'); assert.equal(E.workOf(S, 'gate0'), null); assert.notEqual(c.task && c.task.type, 'build', 'плотник свободен');
  const j2 = E.orderWork(S, { key: 'gate1', x: 4.4, z: 0, need: 10 }); run(S, 15); assert.ok(j2.work > 0 && j2.work < 10);
  run(S, 1, RULES.dayS + 1); assert.equal(j2.builders.length, 0, 'колокол: стройка стоит');
});
test('ночь: что видят чудики - склад, стойка при пустом складе, брошенная тачка, стойки деревни, жители, вера, шары', () => {
  const S = fresh({ village: true, forestE: true }); S.people.filter((p) => p.kind === 'tramp').forEach((p) => S.people.splice(S.people.indexOf(p), 1));
  const saw = staffed(S, SAW, 'sawmill'), carp = staffed(S, 1, 'carpentry'); peasants(S)[0].tool = 'hammer';
  saw.store = 2; carp.rack.n = 1; S.wallet.n = 3; S.wallet.ripe = 1;
  const kinds = () => E.nightTargets(S).map((t) => t.kind).sort();
  assert.deepEqual(kinds(), ['faith', 'orb', 'person', 'person', 'rackIn', 'store']);
  saw.store = 0; saw.rack.n = 1; saw.cart.state = 'dropped'; saw.cart.n = 2; saw.cart.x = 3; saw.cart.z = -5;
  assert.deepEqual(kinds(), ['cart', 'faith', 'orb', 'person', 'person', 'rack', 'rackIn']);
  const t = E.nightTargets(S).find((q) => q.kind === 'cart'); assert.deepEqual(E.nightTake(S, t), { kind: 'cargo', cargo: 'logs' }); assert.equal(saw.cart.n, 1);
  assert.equal(E.canDouse(S), false); S.wallet.n = 0; S.wallet.ripe = 0; carp.rack.n = 0; assert.equal(E.canDouse(S), false, 'у плотника молот');
  for (const p of peasants(S)) { p.tool = null; p.role = null; } assert.equal(E.canDouse(S), true);
});

// ---------------------------------------------------------------- тест руками 21:51 (пункты 5, 6, 12)
test('пункт 5: кузню безработные не строят - только плотники; первую плотницкую - и безработные', () => {
  assert.ok(!RULES.build.smithy.peasants); assert.ok(RULES.build.carpentry.peasants);
  const S = fresh(); assert.equal(E.order(S, 0, 'smithy'), 'ok'); run(S, 40, 1);
  assert.equal(S.queue[0].work, 0, 'без плотника кузня ждёт'); assert.ok(peasants(S).every((p) => !p.task || p.task.type !== 'build'));
  peasants(S)[0].role = 'carpenter'; peasants(S)[0].task = null; run(S, 2); assert.equal(peasants(S)[0].task.type, 'build');
});
test('пункт 12: стойка кузни - лук 2 веры и копьё 3; копейщик не охотится, стоит у ворот (флаг fisherSpear = false - как было)', () => {
  const was = RULES.fisherSpear; RULES.fisherSpear = false; try {
  const S = fresh(); const sm = staffed(S, 0, 'smithy'); S.wallet.n = 10; S.gates = [{ x: 0, z: -4.4 }];
  assert.deepEqual(E.rackTools(sm), ['bow', 'spear']); assert.equal(E.buyTool(S, sm.id, 'axe'), 'no');
  assert.equal(E.buyTool(S, sm.id, 'spear'), 'ok'); assert.equal(S.wallet.n, 7);
  assert.equal(E.buyTool(S, sm.id, 'bow'), 'ok'); assert.equal(S.wallet.n, 5); assert.equal(sm.rack.n, 2);
  const cp = peasants(S).find((p) => p.role === 'carpenter'); cp.role = null; cp.task = null;   // второй безработный - за луком
  run(S, 30, 2);
  const sp = S.people.find((p) => p.tool === 'spear'), bw = S.people.find((p) => p.tool === 'bow');
  assert.ok(sp && bw); assert.equal(sp.role, 'guard'); assert.equal(bw.role, 'guard');
  assert.equal(sp.task.type, 'watch', 'копейщик у ворот'); assert.ok(['hunt', 'deposit', 'patrol'].includes(bw.task.type), 'лучник охотится (Ж1: или обходит частокол)');
  assert.equal(E.groundValue({ kind: 'tool', tool: 'spear' }), 3);
  } finally { RULES.fisherSpear = was; }
});
// тест руками 3, пункт 2: рыбак и копейщик - один житель
test('тест руками 3, п.2: копьё - у рыбацкого навеса, на кузне только лук; днём рыбак-копейщик ходит по берегу и ловит в склад навеса, ночью - у ворот', () => {
  assert.equal(RULES.fisherSpear, true);
  const FPL = [...PLOTS, { kind: 'fishery', land: 'village', x: -3.2, z: 7.2, store: { x: -1.1, z: 6.6 }, rack: { x: -0.3, z: 7.3 }, work: { x: -2.5, z: 8.4 } }], FI = FPL.length - 1;
  const S = E.createState({ plots: FPL, tent: { x: -0.8, z: -8.45 }, fire: { x: 0, z: 0 }, totem: { x: -1, z: 2.4 }, totem0: { x: -1.5, z: -6.2 }, camps: [], meadows: [], lands: { village: true } });
  const sm = staffed(S, 0, 'smithy'); assert.deepEqual(E.rackTools(sm), ['bow']); S.wallet.n = 10; assert.equal(E.buyTool(S, sm.id, 'spear'), 'no', 'копья на кузне нет');
  const fs = staffed(S, FI, 'fishery'); assert.deepEqual(E.rackTools(fs), ['spear']); assert.equal(fs.rack.role, 'guard');
  S.plots[FI].shore = [{ x: -2.0, z: 9.0 }, { x: -3.0, z: 9.3 }, { x: -4.0, z: 9.1 }, { x: -5.0, z: 8.7 }];
  const cp = peasants(S).find((p) => p.role === 'carpenter'); cp.role = null; cp.task = null; cp.x = -0.3; cp.z = 6.9;
  S.wallet.n = 10; assert.equal(E.buyTool(S, fs.id, 'spear'), 'ok'); assert.equal(S.wallet.n, 7, 'копьё 3 веры');
  run(S, 3, 2);
  const f = S.people.find((p) => p.tool === 'spear'); assert.ok(f, 'копьё взяли');
  assert.equal(f.role, 'guard'); assert.equal(f.work, fs.id); assert.equal(fs.worker, f.id); assert.ok(E.isShoreFisher(S, f));
  assert.equal(f.task.type, 'work'); assert.ok(f.task.shore, 'идёт на берег');
  const seen = new Set(), c0 = S.events.filter((e) => e.type === 'cargo' && e.b === fs.id).length;
  for (let k = 0; k < 700; k++) { run(S, 0.1); if (f.arrived && f.task && f.task.shore) seen.add(f.goal.x + ':' + f.goal.z); }
  assert.ok(seen.size >= 3, 'стоял у воды в разных местах: ' + seen.size);
  assert.ok(S.events.filter((e) => e.type === 'cargo' && e.b === fs.id).length - c0 >= 1, 'улов - в навес');
  S.gates = [{ x: 0, z: -4.4 }]; run(S, 4, RULES.dayS - 1);
  assert.ok(['gate', 'post'].includes(f.task.type), 'ночью - у ворот: ' + f.task.type);
  run(S, 4, 0.5); assert.ok((f.task.type === 'work' && f.task.shore) || f.task.type === 'cartOut' || f.task.type === 'cartPick', 'утром - снова на берег (или везёт улов без духа): ' + f.task.type);
});
// тест руками 5, Ж2: у навеса 3 места рыбака-копейщика, копья по одному; улов - от одного работника; выбит работник - работником становится следующий
test('тест руками 5, Ж2: три копья у навеса по одному, четвёртое - нет; выбитый работник передаёт место', () => {
  const FPL = [...PLOTS, { kind: 'fishery', land: 'village', x: -3.2, z: 7.2, store: { x: -1.1, z: 6.6 }, rack: { x: -0.3, z: 7.3 }, work: { x: -2.5, z: 8.4 } }], FI = FPL.length - 1;
  const S = E.createState({ plots: FPL, tent: { x: -0.8, z: -8.45 }, fire: { x: 0, z: 0 }, totem: { x: -1, z: 2.4 }, totem0: { x: -1.5, z: -6.2 }, camps: [], meadows: [], lands: { village: true } });
  const fs = staffed(S, FI, 'fishery'); assert.equal(fs.rack.max, 3); assert.equal(fs.rack.crew, 3);
  S.buildings.find((b) => b.type === 'tent').state = 'done';
  for (let i = 0; i < 4; i++) { const p = { id: S.ids++, kind: 'peasant', decor: null, role: null, tool: null, home: null, work: null, camp: -1, slot: -1, x: -0.3, z: 6.9, task: null, goal: null, arrived: true, seq: 0, bag: 0 }; S.people.push(p); }
  S.wallet.n = 20;
  for (let i = 0; i < 3; i++) { assert.equal(E.buyTool(S, fs.id, 'spear'), 'ok', 'копьё ' + (i + 1)); run(S, 0.5, 2 + i); }
  assert.equal(E.canBuy(S, fs.id, 'spear'), 'full', 'четвёртое - мест нет');
  run(S, 10, 4);
  const sp = S.people.filter((p) => p.tool === 'spear'); assert.equal(sp.length, 3, 'три копейщика');
  assert.ok(sp.every((p) => p.work === fs.id && E.isShoreFisher(S, p)), 'все трое - рыбаки навеса');
  assert.equal(E.crewOf(S, fs), 3); assert.ok(sp.some((p) => p.id === fs.worker), 'один - работник (улов)');
  const w = E.byId(S, fs.worker); E.nightHit(S, { p: w.id });
  assert.ok(fs.worker !== null && fs.worker !== w.id, 'работником стал следующий'); assert.equal(E.canBuy(S, fs.id, 'spear'), 'ok', 'место освободилось');
});
// ревью: защитник логова выбил копьё (disarm) у работника навеса - как nightHit: место свободно, работником следующий, улов идёт
test('ревью, disarm: выбитый в походе работник навеса освобождает место; копьё снова можно купить, улов идёт', () => {
  const FPL = [...PLOTS, { kind: 'fishery', land: 'village', x: -3.2, z: 7.2, store: { x: -1.1, z: 6.6 }, rack: { x: -0.3, z: 7.3 }, work: { x: -2.5, z: 8.4 } }], FI = FPL.length - 1;
  const S = E.createState({ plots: FPL, tent: { x: -0.8, z: -8.45 }, fire: { x: 0, z: 0 }, totem: { x: -1, z: 2.4 }, totem0: { x: -1.5, z: -6.2 }, camps: [], meadows: [], lands: { village: true } });
  const fs = staffed(S, FI, 'fishery'); S.buildings.find((b) => b.type === 'tent').state = 'done';
  for (let i = 0; i < 4; i++) S.people.push({ id: S.ids++, kind: 'peasant', decor: null, role: null, tool: null, home: null, work: null, camp: -1, slot: -1, x: -0.3, z: 6.9, task: null, goal: null, arrived: true, seq: 0, bag: 0 });
  S.wallet.n = 30;
  for (let i = 0; i < 3; i++) { assert.equal(E.buyTool(S, fs.id, 'spear'), 'ok'); run(S, 0.5, 2 + i); }
  run(S, 10, 4); assert.equal(E.crewOf(S, fs), 3); assert.equal(E.canBuy(S, fs.id, 'spear'), 'full');
  const w = E.byId(S, fs.worker); assert.equal(E.disarm(S, w.id), 'spear');
  assert.equal(w.work, null, 'у выбитого места нет'); assert.equal(w.role, null);
  assert.ok(fs.worker !== null && fs.worker !== w.id, 'работником стал следующий');
  assert.equal(E.crewOf(S, fs), 2); assert.equal(E.canBuy(S, fs.id, 'spear'), 'ok', 'место у навеса свободно - копьё можно купить');
  const nw = E.byId(S, fs.worker); assert.equal(nw.tool, 'spear');
  const c0 = S.events.filter((e) => e.type === 'cargo' && e.b === fs.id).length; run(S, 60, 20);
  assert.ok(S.events.filter((e) => e.type === 'cargo' && e.b === fs.id).length > c0, 'улов идёт от нового работника');
});
test('пункт 6: купленный инструмент сразу берёт ближайший безработный - и на закате; потерянная бронь не держит его', () => {
  const S = fresh(); const sm = staffed(S, 0, 'smithy'); const free = peasants(S).filter((p) => !p.role);
  E.buyTool(S, sm.id, 'bow'); assert.ok(free.some((p) => p.task && p.task.type === 'fetch'), 'идёт за луком в тот же шаг');
  run(S, 30, 2); assert.equal(S.people.filter((p) => p.role === 'guard').length, 1);
  // закат: инструмент на стойке кузни всё равно берут
  const S2 = fresh(); const sm2 = staffed(S2, 0, 'smithy'); run(S2, 1, RULES.dayS + 1);
  E.buyTool(S2, sm2.id, 'bow'); run(S2, 30, RULES.dayS + 2); assert.ok(S2.people.some((p) => p.tool === 'bow'), 'на закате взял лук');   // с 26.11 (тест руками 3, п.2) копья на кузне нет
  // бронь потерялась (дело сброшено мимо leaveJob): на следующем шаге инструмент снова свободен
  const S3 = fresh(); const sm3 = staffed(S3, 0, 'smithy'); sm3.rack.n = 1; sm3.rack.items = ['bow']; sm3.rack.reserved = 1;
  run(S3, 30, 2); assert.ok(S3.people.some((p) => p.tool === 'bow'), 'лук взят, хотя бронь висела');
});
test('пункт 20: работа first встаёт вперёд очереди (сломанные ворота утром первыми)', () => {
  const S = fresh(); E.order(S, 0, 'house'); E.orderWork(S, { key: 'gate1', x: 0, z: -4.4, need: 10 });
  E.orderWork(S, { key: 'gate2', x: 4.4, z: 0, need: 8, first: true });
  assert.deepEqual(S.queue.map((j) => j.key || 'house'), ['gate2', 'house', 'gate1']);
  const c = peasants(S)[0]; c.role = 'carpenter'; c.task = null; run(S, 1, 1); assert.equal(c.task.j, S.queue[0].id, 'плотник идёт к сломанным воротам');
});
test('решение 22:10: жители с ролью днём бегают (0.70, с тачкой 0.55), безработные и декор - шагом; ночью - как по колоколу', () => {
  assert.deepEqual([RULES.roleRun, RULES.cartRun], [0.70, 0.55]);
  const S = fresh(); run(S, 2, 1); assert.ok(peasants(S).every((p) => p.goal.speed === RULES.speed), 'безработные шагом');
  const c = peasants(S)[0]; c.role = 'carpenter'; c.task = null; E.order(S, 0, 'house'); run(S, 0.2); assert.equal(c.task.type, 'build'); assert.equal(c.goal.speed, RULES.roleRun);
  assert.equal(E.paceOf(S, { kind: 'decor', role: null }, 'decor', RULES.speed), RULES.speed);
  assert.equal(E.paceOf(S, { kind: 'peasant', role: 'sawyer' }, 'cartOut', RULES.cartSpeed), RULES.cartRun);
});
test('тест руками 4, п.1: ночью плотник к воротам и стене бежит (runSpeed), флаг выключен - шагом, как было', () => {
  const nb = RULES.nightBuild; RULES.nightBuild = true;
  try {
    const S = fresh(); const c = peasants(S)[0]; c.role = 'carpenter'; c.task = null;
    run(S, 1, RULES.dayS + RULES.duskS + 5);   // ночь
    E.orderWork(S, { key: 'gate0', x: 0.2, z: -4.4, need: 10 }); run(S, 0.2);
    assert.equal(c.task && c.task.type, 'build'); assert.equal(c.goal.speed, RULES.runSpeed, 'к воротам ночью - бегом');
    RULES.nightRunWalls = false; const S2 = fresh(); const c2 = peasants(S2)[0]; c2.role = 'carpenter'; c2.task = null;
    run(S2, 1, RULES.dayS + RULES.duskS + 5); E.orderWork(S2, { key: 'gate0', x: 0.2, z: -4.4, need: 10 }); run(S2, 0.2);
    assert.equal(c2.goal.speed, RULES.speed, 'флаг выключен - шагом, как было');
  } finally { RULES.nightBuild = nb; RULES.nightRunWalls = true; }
});
// тест руками 6, Ж7: выбитый бредёт к ближайшему лагерю (sadSpeed, грустно); мест нет - сверх мест, с острова не уходит
test('Ж7: выбитый бредёт в лагерь шагом sadSpeed; мест нет - стоит у лагеря сверх мест (его можно нанять), с острова не уходит', () => {
  const S = fresh({ village: true, forestE: true }); S.wallet.n = 99;
  const ids = peasants(S).map((p) => p.id);
  E.nightHit(S, { p: ids[0] }, RULES, { steps: true });
  const p = E.byId(S, ids[0]);
  assert.equal(p.kind, 'tramp'); assert.equal(p.task.type, 'camp'); assert.ok(p.task.sad); assert.equal(p.goal.speed, RULES.sadSpeed);
  const c = S.camps[p.camp]; assert.equal(c.key, 'forestE');
  // лагерь полон: оба места заняты
  c.slots = c.slots.map((v, i) => (v === null ? -100 - i : v));
  E.nightHit(S, { p: ids[1] }, RULES, { steps: true });
  const q = E.byId(S, ids[1]);
  assert.ok(q, 'с острова не ушёл'); assert.equal(q.kind, 'tramp'); assert.equal(q.slot, -1); assert.equal(q.camp, c.id);
  c.slots = c.slots.map((v) => (v !== null && v < 0 ? null : v));
  assert.equal(E.hire(S, q.id), 'ok'); assert.equal(q.kind, 'peasant'); assert.ok(!('-1' in c.slots), 'место сверх мест не держит');
});
console.log('\n' + passed + ' прошло, ' + failed + ' упало');
if (failed) process.exit(1);
