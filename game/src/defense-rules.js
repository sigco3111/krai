// Правила обороны: сторожа ночью, башни лучников, поход на логово, месть, победа. Только числа и логика, без картинки:
// проверяются на голом node (game/tests/defense.test.mjs), как siege-rules.js и econ-rules.js.
// Картинка - defense.js (башни, камешки, отряд, экран победы); склейка - siege.js.
// Спецификация - 2026-11-25_spec-day-night-economy.md: правила 23а и 35 (сторожа, башни, пролом), 37 (порядок добычи),
// 39-43 (поход, осада, защитник, неудача, успех, месть), 45 (победа); числа набора Б2 прогона 3.4б.
//
// Как устроено:
// - пост (post) - где сторож стоит ночью: у ворот на земле (gate), на башне у ворот (tower), на башне второй земли (far),
//   у костра (fire). Посты считаются днём заранее (по знакам с полудня) и лежат в ES.posts: по колоколу econ-rules.js
//   отправляет сторожа прямо на его пост. Ночью посты меняются только проломом: сторожа тихих ворот бегут к костру;
// - выстрел (shot) - сторож целится aimS секунд (клип shoot), камешек летит к цели и попадает, когда долетел.
//   Раз в reload секунд с поста. Попадание по чудику - siege-rules.js hitWalker (третье убивает);
// - башня (tower) - место у каждых ворот (LAY.ring1.gates[i].tower) и одно на второй земле стороны (LAY.towersFar).
//   Строят плотники по общей очереди стройки (econ-rules.js orderWork), как ворота;
// - поход (raid) - отряд до 4 сторожей идёт к логову, стреляет в него; логово будит защитника (чудик в устье, siege-rules.js
//   spawnDefender). Колокол или отряд без рогаток - неудача; набрали попадания - логово разорено, месть следующей ночью.
// Шаг step(D, S, ES, dt, env): S - состояние ночи (siege-rules.js), ES - экономика дня (econ-rules.js), env.routes -
// маршруты дорог (тот же, что у ночи). Звать после E.step и до SR.step.
import { LAY, WICKET_WALL } from './layout.js';
import * as SR from './siege-rules.js';
import * as E from './econ-rules.js';

// Кузня (решение Лёши 21:51, по Kingdom Two Crowns): лучник (лук) и копейщик (копьё) вместо сторожа с рогаткой.
// - лучник стреляет из-за частокола (стоит внутри у ворот) и с башни; днём охотится на зайцев;
// - копейщик стоит у ворот изнутри и колет сквозь ворота чудиков, которые их колотят; днём сторожит ворота, не охотится.
// Оба ходят в поход: лучники стреляют издали, копейщики встают ближе и колют защитника и логово.
export const RULES = {
  // [перенос Kingdom; было 3] лучник Kingdom стреляет раз в 1.2-1.4 с при ночи 75 с; на нашу ночь 100 с это 1.75 с, но клип
  // выстрела до вылета стрелы идёт 1.6 с. Прогоны: 2.0 - средний бот 88%, 2.5 - 38-40%; стрелы у нас не промахиваются
  // (в Kingdom разброс и 8% брака), поэтому 2.5
  reload: 2.5,
  range: 3.5,          // с земли из-за стены - по чудику в 3.5 от ворот ([проба] Лёши, пункт 22; было 3)
  towerRange: 5,       // с башни - 5 ([проба] Лёши, пункт 22; было 4.5), лук на башне не выбить (правило 35)
  // от начала клипа выстрела до вылета стрелы 1.6 с: в клипе "Shooting Arrow" (5 с) тетива отпущена на 3.6-й секунде;
  // лучник играет его в 2.25 раза быстрее файла (bow_shoot: timeScale 3.4, темп 1.15, время жителя / 1.75). Стрела 9 ед./с
  aimS: 1.6, pebble: 9,
  // копьё [проба, взял пока]: укол раз в 2.5 с, достаёт на 1.3 (сквозь ворота до колотящего снаружи), замах 0.6 с
  // [перенос Kingdom; было 2.5] копейщик Kingdom колет раз в 0.4-0.6 с - в 2.5 раза чаще выстрела лучника; у нас замах 0.6 с - раз в 1 с
  spear: { every: 1.0, reach: 1.3, aimS: 0.6, postIn: 0.35, side: 0.38, stand: 1.0 },
  tower: { cost: 6, s: 20 },   // 27.11 Лёша: 6 (было 3)   // башня: 3 веры, 20 с работы плотников (правило 35, проба 3.4)
  postIn: 0.6,         // сторож у ворот стоит в 0.6 внутрь от проёма
  gateTowerLevel: 2,   // тест руками 5, Б3: место башни у ворот (внутри кольца) - после ворот ур. 2 (canTower)
  farAfterOuter: true, // тест руками 5, Б3: место дальней башни - после всех зданий у стен снаружи (canTower, D.outerDone)
  farLevel: 0,         // вариант Б3 "после ворот ур. 2 своей стороны" - выключен (правка Лёши 21:35)
  halves: true,        // тест руками 5, Б1: стража пополам по всем воротам (planPosts); false - только по сторонам со знаками
  // тест руками 7, Б2: дозорный башни стоит на своей стороне и в делёж пополам входит (было: не считался - 6+2 с башней
  // давали 5 и 3). false - как было
  halvesWatch: true,
  overkill: true,      // тест руками 5, Б2: все с целью в дальности стреляют (цель, которой уже хватит стрел, - когда другой нет)
  watch: true,         // тест руками 5, Б9: у каждой башни свой дозорный лучник (днём - зайцы, ночью - чудики)
  fireR: 1.9,          // сторожа у костра - по кругу 1.9
  // поход (правила 39-43)
  // hp, hpBig и defHits вдвое больше прогона 3.4б (16, 30, 3): лучник стреляет вдвое чаще (пункт 19), поход должен идти столько же. Взял пока
  // [перенос Kingdom] hp, hpBig и defHits x1.2 (было 32, 60, 6): лучник стреляет в 1.2 раза чаще, поход должен идти столько же
  raid: { cost: 5 /* 27.11: было 2 */, squad: 4, hp: 38, hpBig: 72, defEvery: 14, defMin: 6, defBig: 9, defHits: 10 /* тест руками 7, Б1: было 4 (Б7: было 7) - отряд теперь собирается и стреляет по нему издали */, defKnock: 8,   /* п. 31 списка Лёши 12:11: защитник чаще и бьёт раньше; было 16, 7, 10 и 9 с */ loot: 6, stand: 1.7,
    // тест руками 5, Б7: защитник не ждёт defKnock секунд, а идёт на ближнего воина и бьёт: замах defWind, достаёт на defReach,
    // после удара defCd передышки. Лук выбивается с одного удара, копьё держит два (siege-rules.js RULES.knock).
    // Прогон (tools: 12 раскладок, малое логово): 4 лучника, день 3 - берут 11 из 12, теряют 0.4 лука; день 6 - 9 из 12, 1.1;
    // 3 лучника - 2 из 12; 2 копейщика и 2 лучника - 12 из 12 без потерь; большое 4 лучниками в день 6 - 8 из 12, 1.4
    // Прогон теста руками 7 (b-tools/tune-pt7.mjs, малое логово, дни 3-6 по 20 зёрен, сбор и строй, защитник 10 попаданий и 0.8):
    // 4 лучника - 60%, теряют 1.3; 6 лучников - 100%, 0; 4 лучника и 2 копейщика - 100%, 0; 6 и 2 - 100%, 0; 3 и 2 лучника - 0%.
    // Большое (дни 6 и 8): 6 и 2 - 100%, 0; 6 лучников - 100%, 0
    // defWait - сколько стоит в устье, прежде чем пойти (рычит; по нему уже стреляют). defMelee = false - как было
    // defBack - выбив оружие, уходит в нору (на защитника не больше одного выбитого)
    defMelee: true, defBack: true, defWait: 2, defSpeed: 0.8 /* тест руками 7, Б1: было 0.6 */, defReach: 0.45, defWind: 0.45 /* 27.11 вылазка: было 1.3 - удар моментальный, как у чудиков (siege-rules hitS) */, defCd: 1.5,
    // тест руками 7, Б1 (Лёша 11:34 и 11:39). allIn - в поход все свободные воины, кроме дозорных и keepGate у каждых ворот
    // (остаются лучники, копейщики идут вперёд; взял пока). false - как было: до squad.
    // gather - сначала сбор у точки на дороге в gatherD от логова (вне досягаемости защитника), ждут всех, но не дольше
    // gatherMax с; потом строем на места (formMax с на дойти) и только тогда осада. false - как было: осада с первого дошедшего.
    // Строй (front): копейщики впереди в spStand от устья, лучники за ними на bowBehind дальше; копейщиков нет - лучники
    // на bowFar (дальность выстрела), защитник идёт к ним по открытому месту под огнём. spacing - шаг по дуге строя.
    // spearFirst - защитник выбирает ближнего копейщика, к лучникам не идёт, пока копейщики с оружием на месте.
    // retarget - защитник вылез: лучники, что целились в логово, переводят выстрел на него (стрел - сколько ему хватит)
    allIn: true, keepGate: 1, gather: true, gatherD: 5, gatherMax: 25, formMax: 10, front: true, spStand: 1.4, bowBehind: 1.4, bowFar: 4.5, spacing: 0.6,
    spearFirst: true, retarget: true,
    // 27.11 вылазка (Лёша 14:26: "армия из 10 атаковала дом чудиков, оттуда даже никто не вылез"). Не баг, а числа: защитник
    // будился по часам осады - первый через defEvery с после начала осады (малое 6-14 с, большое 9 с), всегда один, и стоял в
    // устье defWait (0.8-3.2 с). Отряд из 10 (до 4 выстрелов в секунду) ломал логово (38 попаданий) за 10-12 с - раньше, чем
    // защитник успевал выйти. С LAIR_SORTIE защитники выходят сразу, как только отряд встал у устья (начало осады), волной:
    // base (большое - baseBig) + 1 на каждые per воинов отряда, не больше cap (capBig). Волна перебита или ушла в нору - через
    // wave с следующая, пока логово живо. Выход короткий: emerge с (клип вылезания ускорен), потом wait с - и сразу на ближнего
    // воина бегом; в волне выходят по одному через stagger с. hits - сколько попаданий держит защитник вылазки (одиночный
    // старый - defHits 10). Взял пока: 2 + 1 на 4 воина (10 воинов - 4), потолок 4, и на малом, и на большом (большое - крепче:
    // 72 попадания, волн больше); волна через 12 с, 4 попадания. Прогон (b-tools/sortie-tune.mjs, придуманный остров, малое
    // дни 3-6, большое 6 и 8, копьё вплотную; было -> стало): малое - 3 лучника не берут (как было), 4 лучника 3/4 -> 4/4,
    // 6 лучников и 4+2 - 4/4 без потерь, 10 воинов 4/4 без потерь; защитников за поход у 10 воинов 0-0.5 (разом 1) -> 4
    // (разом 4). Большое: 4-10 воинов берут, 4+2 теряют 1; защитников 2 -> 4-15 (разом до 4). В игре (tools/raid-check.mjs,
    // отряд 9): малые - волна 4 сразу с началом осады, большое - 2 волны по 4, потерян 1. Пробовал: база 1 - 2-3 лучника брали
    // малое; 3 попадания - тоже; волна 6-8 с, 1 на 2 воина, потолок 6 - 6-10 теряли всех; на большом 3 + 1 на 4, потолок 5 -
    // в игре отряд из 9 терял всех
    sortie: { base: 2, baseBig: 2, per: 4, cap: 4, capBig: 4, wave: 12, emerge: 0.5, wait: 0.5, stagger: 0.6, hits: 4 },
    // 27.11 сбор (Лёша 14:30: "на одну берлогу собирается 10, а на другую 6"): сбор ждал не дольше gatherMax 25 с, а лучники
    // днём охотятся по всей округе - с дальней стороны до точки сбора 20-25 ед. (около 60 с ходу), и осада начиналась с теми,
    // кто дошёл. С gatherAll сбор ждёт всех живых с оружием: потолок - путь дальнего воина до сбора (по прямой x roadK) на
    // шаге speed econ-rules плюс gatherPad с, но не меньше gatherMax. Выбитый по дороге из отряда выпадает (его не ждут)
    gatherAll: true, gatherPad: 8,
    // 27.11 поход ночью (RAID_NIGHT, Лёша 14:37): колокол поход не обрывает - отряд бьёт логово, пока оно стоит или пока есть
    // кто бить. Чудики этого логова, вылезшие ночью у устья (ближе nightR к нему), сначала дерутся с отрядом (становятся
    // защитниками), а не идут к деревне. Обратный путь (после победы или неудачи): отряд идёт строем к своим воротам
    // (ворота стороны логова), встаёт за ними внутри; чудик в досягаемости (лучник - range выстрела с земли, копейщик -
    // подходит, если чудик ближе spearChase, и колет) - стоят и бьют, потом идут дальше. Ночью ворота пропускают своих (как в
    // Kingdom: отряд входит за стены), пока кто-то из отряда ближе gateR к воротам. retMax с - потолок на дорогу домой
    nightR: 4.5, spearChase: 1.8, gateR: 2.6, retMax: 150,
    // 27.11 копьё вплотную (Лёша 14:56: "копейщик слишком издалека бьёт по берлоге"): копьё по логову било с любого места
    // (проверки дальности не было), строй копейщиков - в spStand 1.4 от середины. С spClose копейщики малого логова встают
    // у самого холмика: lairR (полуширина холмика, coded-eco.js 0.85) + spGap от середины; удар по логову засчитывается,
    // только если копейщик не дальше spHit от края холмика, по защитнику - не дальше spMelee от него (было reach + 0.4 = 1.7).
    // Дальше - подходит. Омут большого в море - как было (к нему вплотную не подойти). Лучники - как были, позади
    spClose: true, lairR: 0.85, spGap: 0.3, spHit: 0.7, spMelee: 0.65 },
};
// 27.11 вылазка: защитники выходят волнами, как только отряд встал у логова (RULES.raid.sortie). false - как было: один
// защитник по часам осады (defEvery), стоит в устье defWait
export const LAIR_SORTIE = true;
RULES.raid.sortieOn = LAIR_SORTIE;   // проверки выключают на месте (старое поведение)
// 27.11 поход ночью: колокол поход не обрывает, обратный путь с боем (RULES.raid nightR..retMax). false - как было:
// колокол - отряд бросает осаду и бежит домой. Флаг лежит в econ-rules.js (колокол и рассвет не трогают дело 'raid')
export const RAID_NIGHT = E.RAID_NIGHT;
const raidNight = () => !!E.RULES.raidNight;   // E.RULES.raidNight = RAID_NIGHT (проверки выключают на месте)
const ALIVE = ['emerge', 'in', 'bang', 'grab', 'hit', 'cheer', 'scratch', 'out', 'flee', 'defend'];
const AT_GATE = ['emerge', 'in', 'bang', 'grab', 'hit'];   // "на их стороне за воротами чудик, идущий или колотящий" (правило 35)
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// ---------------------------------------------------------------- состояние
// gates - ворота первого кольца (LAY.ring1.gates: x, z, tower); far - места доп. башен (LAY.towersFar: side, road, x, z)
export function createDefense({ gates = LAY.ring1.gates, far = LAY.towersFar } = {}) {
  const towers = [
    // off - места башни нет (тест руками 3, п. 12: у глухой стены востока и запада башни внутри кольца нет); id не сдвигаем - сохранения
    ...gates.map((g, i) => ({ id: i, kind: 'gate', side: i, x: g.tower.x, z: g.tower.z, state: 'none', t: 0, need: RULES.tower.s, dry: true, off: WICKET_WALL && g.around !== undefined })),
    ...far.map((f, i) => ({ id: gates.length + i, kind: 'far', side: i, road: f.road, x: f.x, z: f.z, state: 'none', t: 0, need: RULES.tower.s, dry: false })),
  ];
  return { towers, gates: gates.map((g) => ({ x: g.x, z: g.z })), posts: {}, cd: {}, aims: [], shots: [], shotId: 1, postsFor: -1,
    raid: null, won: false, wonDay: 0, cleared: 0, events: [] };
}
const towerKey = (t) => 'tower' + t.id;
// пункт 13 теста руками 2: место башни у ворот - только когда ворота этой стороны построены (было: и пока строятся -
// знак башни появлялся раньше ворот)
const gateOk = (S, i) => S.plots[i] && (S.plots[i].state === 'built' || S.plots[i].state === 'broken' || (S.plots[i].state === 'building' && !!S.plots[i].repair));

// ---------------------------------------------------------------- башни (правила 23а, 35)
// Можно ли заказать башню: день, место свободно; у ворот - ворота стоят или строятся (взял пока: башня служит воротам);
// на второй земле - земля под местом поднята (dry ставит картинка по высоте земли)
export function canTower(D, S, i) {
  const t = D.towers[i]; if (!t || t.off || t.state !== 'none' || S.isNight) return 'no';
  if (t.kind === 'gate' && !gateOk(S, t.side)) return 'nogate';
  // тест руками 5, Б3 (решение Лёши 21:38): башня у ворот - после улучшения своих ворот до gateTowerLevel. 1 - сразу при воротах
  if (t.kind === 'gate' && RULES.gateTowerLevel > 1 && !(S.plots[t.side].level >= RULES.gateTowerLevel)) return 'nogate2';
  if (t.kind === 'far' && !t.dry) return 'closed';
  // тест руками 5, Б3 (правило Лёши 21:35): место башни второй земли (за стенами) открывается, когда построены все здания у
  // стен снаружи (площадки outer: дома и поле). D.outerDone ставит картинка (defense.js) по экономике; не знает (проверки
  // без экономики) - не мешает. farAfterOuter = false - как было (только суша под местом)
  if (t.kind === 'far' && RULES.farAfterOuter && D.outerDone === false) return 'noouter';
  // farLevel > 0 - вариант "после ворот ур. N своей стороны" (выключен правкой Лёши 21:35)
  if (t.kind === 'far' && RULES.farLevel > 0) { const g = SR.isWicket(S, t.side) ? S.around[t.side] : t.side, p = S.plots[g]; if (!p || p.level < RULES.farLevel || (p.state !== 'built' && p.state !== 'broken')) return 'nogate2'; }
  return 'ok';
}
// Нажатие на место башни: 3 веры, работа в очередь плотникам. 'ok', 'nofaith' или причина отказа
export function orderTower(D, S, ES, i, R = RULES) {
  const why = canTower(D, S, i); if (why !== 'ok') return why;
  if (ES.wallet.n < R.tower.cost) return 'nofaith';
  const t = D.towers[i]; ES.wallet.n -= R.tower.cost;
  const l = Math.hypot(t.x, t.z) || 1;
  E.orderWork(ES, { key: towerKey(t), x: t.x - t.x / l * 0.45, z: t.z - t.z / l * 0.45, need: t.need, kind: 'tower', face: { x: t.x, z: t.z } });
  t.state = 'building'; t.t = 0; D.events.push({ type: 'towerOrder', tower: i });
  return 'ok';
}
const towerOf = (D, kind, side) => D.towers.find((t) => t.kind === kind && t.side === side && t.state === 'built');
// Ещё башни стороны ворот side (ворот двое): башни второй земли на дорогах, чьи чудики идут к этим воротам, и башня у калитки,
// мимо которой идёт обход. Только те, мимо которых этой ночью пойдут (у логова дороги знак)
function extraTowers(D, S, side) {
  const hot = new Set(); for (const l of S.lairs) if (l.sign && !l.cleared) for (const r of l.roads) hot.add(r);
  const out = [];
  for (const t of D.towers) {
    if (t.state !== 'built') continue;
    if (t.kind === 'far') { const s0 = S.sideOf[t.road]; if (SR.gateSide(S, t.road) === side && [...hot].some((r) => S.sideOf[r] === s0 && (r === t.road || SR.isWicket(S, s0)))) out.push(t); }
    else if (t.kind === 'gate' && t.side !== side && SR.isWicket(S, t.side) && S.around[t.side] === side && S.plots[t.side].state === 'built' && [...hot].some((r) => S.sideOf[r] === t.side)) out.push(t);
  }
  return out;
}

// ---------------------------------------------------------------- посты (правило 35)
// Стороны, где бурлит: хоть одно живое логово со знаком шлёт по дороге этой стороны
function signedSides(S) {
  const w = S.plots.map(() => 0);
  for (const l of S.lairs) if (l.sign && !l.cleared) for (const r of l.roads) w[SR.gateSide(S, r)]++;   // обход: сторона ворот, к которым идут
  return w;
}
const isSpear = (p) => p && p.tool === 'spear';
export const weaponOf = (p) => (isSpear(p) ? 'spear' : 'bow');
const guardsOf = (ES) => ES.people.filter((p) => p.kind === 'peasant' && p.role === 'guard' && p.tool && !(p.task && p.task.type === 'raid')).sort((a, b) => a.id - b.id);
// Б9 (тест руками 5, решение Лёши 22:16): дозорный башни - лучник, закреплённый за построенной башней (D.watch[башня] = житель).
// Сидит на ней и днём, и ночью; днём стреляет с неё зайцев в дальности башни (добыча - в сумку, как у охотника, дух забирает
// подходом), ночью - чудиков. В делёж стражи пополам, в поход и в бег к костру при проломе не идёт. RULES.watch = false - как было
const watchSet = (D) => new Set(Object.values(D.watch || {}));
const watchSide = (S, t) => (t.kind === 'gate' ? t.side : SR.gateSide(S, t.road));   // сторона, на которой стоит дозорный башни t
// 27.11 поход ночью: воины в походе и на обратном пути - не свободные (посты на ночь их не дёргают, latePost - когда вернулись)
const inRaid = (D, id) => raidNight() && ((D.raid && D.raid.squad.includes(id)) || (D.ret && D.ret.ids.includes(id)));
const freeGuards = (D, ES) => { const w = watchSet(D); return guardsOf(ES).filter((p) => !w.has(p.id) && !inRaid(D, p.id)); };
// ревью, Б9: воины есть, но все - дозорные башен (поход 'noguards' из-за дозора; spirit.js показывает причину тостом)
// Б1 (тест руками 7): и когда свободные есть, но все остаются у ворот (raidSquad пуст) - тост тот же: "нет свободных"
export const allOnWatch = (D, ES) => guardsOf(ES).length > 0 && (!freeGuards(D, ES).length || (!!D.sS && RULES.raid.allIn && !raidSquad(D, D.sS, ES).length));
// Тест руками 5, Б1: стража делится пополам, как в Kingdom - лучники поровну и копейщики поровну между всеми построенными
// воротами (север и юг), нечётный - туда, где сейчас меньше стражи (поровну - где больше логов со знаком, потом по номеру).
// Знаки решают только порядок, не кто куда. На стороне первый лучник - на башню у ворот, если стоит, второй, четвёртый... -
// на другие башни стороны (вторая земля, калитка), остальные у ворот. Ворот нет - все у костра.
// RULES.halves = false - как было (поровну только по сторонам со знаками)
export function planPosts(D, S, ES, R = RULES) {
  if (!R.halves) return planPostsSigned(D, S, ES, R);
  const w = signedSides(S), sides = S.plots.map((p, i) => i).filter((i) => !SR.isWicket(S, i) && S.plots[i].state === 'built').sort((a, b) => w[b] - w[a] || a - b);
  const out = {}, guards = freeGuards(D, ES), n = sides.length;
  if (!n) { guards.forEach((p, k) => { out[p.id] = firePost(k, guards.length, R); }); return out; }
  const tot = sides.map(() => 0), per = sides.map(() => 0), perS = sides.map(() => 0), extra = sides.map((s) => extraTowers(D, S, s));
  // Б2 (тест руками 7): дозорные уже стоят на своих сторонах - их считаем заранее (лучник и вся стража стороны)
  if (R.halvesWatch) for (const [tid, pid] of Object.entries(D.watch || {})) { const t = D.towers[+tid], p = E.byId(ES, pid); if (!t || t.state !== 'built' || !p || !p.tool) continue; const j = sides.indexOf(watchSide(S, t)); if (j >= 0) { tot[j]++; per[j]++; } }
  // сначала копейщики, потом лучники: каждый - на сторону, где своих меньше; поровну - где всей стражи меньше; дальше - порядок sides
  const pick = (cnt) => { let j = 0; for (let k = 1; k < n; k++) if (cnt[k] < cnt[j] || (cnt[k] === cnt[j] && tot[k] < tot[j])) j = k; return j; };
  for (const p of [...guards.filter(isSpear), ...guards.filter((q) => !isSpear(q))]) {
    const sp = isSpear(p), j = pick(sp ? perS : per), side = sides[j], g = D.gates[side], l = Math.hypot(g.x, g.z) || 1, ux = g.x / l, uz = g.z / l;
    tot[j]++;
    if (sp) { const c = perS[j]++, s2 = (c % 2 ? 1 : -1) * (R.spear.side + 0.3 * Math.floor(c / 2)); out[p.id] = { kind: 'gate', side, x: g.x - ux * R.spear.postIn - uz * s2, z: g.z - uz * R.spear.postIn + ux * s2, spear: true }; continue; }
    const c = per[j]++, tw0 = towerOf(D, 'gate', side), tw = tw0 && !(D.watch && D.watch[tw0.id]) ? tw0 : null, ex = c % 2 === 1 ? extra[j].filter((t) => !(D.watch && D.watch[t.id]))[(c - 1) / 2] : null;
    if (c === 0 && tw) out[p.id] = { kind: 'tower', side, x: tw.x, z: tw.z, tower: tw.id };
    else if (ex) out[p.id] = { kind: ex.kind === 'far' ? 'far' : 'tower', side, x: ex.x, z: ex.z, tower: ex.id };
    else { const k = c - (tw ? 1 : 0), s2 = (k % 2 ? 1 : -1) * (0.75 + 0.4 * Math.floor(k / 2)); out[p.id] = { kind: 'gate', side, x: g.x - ux * R.postIn - uz * s2, z: g.z - uz * R.postIn + ux * s2 }; }
  }
  return out;
}
// до теста руками 5: поровну по построенным воротам сторон, где бурлит
function planPostsSigned(D, S, ES, R) {
  const w = signedSides(S), sides = S.plots.map((p, i) => i).filter((i) => w[i] > 0 && S.plots[i].state === 'built').sort((a, b) => w[b] - w[a] || a - b);
  const out = {}, guards = guardsOf(ES), n = sides.length, per = sides.map(() => 0), perS = sides.map(() => 0), extra = sides.map((s) => extraTowers(D, S, s));
  guards.forEach((p, k) => {
    if (!n) { out[p.id] = firePost(k, guards.length, R); return; }
    const j = k % n, side = sides[j], g = D.gates[side];
    // копейщик - всегда у самого проёма изнутри, по очереди слева и справа: колет сквозь ворота (на башню не лезет)
    if (isSpear(p)) { const c = perS[j]++, l = Math.hypot(g.x, g.z) || 1, ux = g.x / l, uz = g.z / l, s = (c % 2 ? 1 : -1) * (R.spear.side + 0.3 * Math.floor(c / 2)); out[p.id] = { kind: 'gate', side, x: g.x - ux * R.spear.postIn - uz * s, z: g.z - uz * R.spear.postIn + ux * s, spear: true }; return; }
    const c = per[j]++;
    // первый - на башню у ворот; второй, четвёртый, шестой - на другие башни стороны (вторая земля, калитка), остальные у ворот
    const tw = towerOf(D, 'gate', side), ex = c % 2 === 1 ? extra[j][(c - 1) / 2] : null;
    if (c === 0 && tw) out[p.id] = { kind: 'tower', side, x: tw.x, z: tw.z, tower: tw.id };
    else if (ex) out[p.id] = { kind: ex.kind === 'far' ? 'far' : 'tower', side, x: ex.x, z: ex.z, tower: ex.id };
    // у ворот на земле - сбоку от проёма, по очереди слева и справа: в самом проёме сторож загородил бы проход своим
    else { const l = Math.hypot(g.x, g.z) || 1, ux = g.x / l, uz = g.z / l, s = (c % 2 ? 1 : -1) * (0.75 + 0.4 * Math.floor(c / 2)); out[p.id] = { kind: 'gate', side, x: g.x - ux * R.postIn - uz * s, z: g.z - uz * R.postIn + ux * s }; }
  });
  return out;
}
// Б2 ночью (ревью): пост для сторожа, у которого его нет, при уже стоящих постах. Сторона - где сейчас меньше стражи (посты
// ES.posts без дозорных башен; поровну - где меньше того же оружия, потом порядок planPosts), место - первое свободное на ней:
// у лучника башня у ворот, другие башни стороны, потом места у ворот по очереди; у копейщика - места у проёма. Двух в одной точке нет
function latePost(D, S, ES, p, R) {
  const taken = Object.entries(ES.posts).filter(([id]) => +id !== p.id).map(([, q]) => q);
  const free = (q) => !taken.some((o) => (q.tower !== undefined && o.tower === q.tower) || Math.hypot(o.x - q.x, o.z - q.z) < 0.05);
  const w = signedSides(S), sides = S.plots.map((x, i) => i).filter((i) => !SR.isWicket(S, i) && S.plots[i].state === 'built').sort((a, b) => w[b] - w[a] || a - b);
  if (!sides.length) { for (let k = 0; k < 24; k++) { const q = firePost(k, 24, R); if (free(q)) return q; } return firePost(p.id, 24, R); }
  const sp = isSpear(p), mine = R.halvesWatch ? taken : taken.filter((q) => !q.watch);   // Б2 (тест руками 7): дозорный - тоже страж своей стороны
  const cnt = (s) => mine.filter((q) => q.side === s).length, cntW = (s) => mine.filter((q) => q.side === s && !!q.spear === sp).length;
  let side = sides[0]; for (const s of sides) if (cnt(s) < cnt(side) || (cnt(s) === cnt(side) && cntW(s) < cntW(side))) side = s;
  const g = D.gates[side], l = Math.hypot(g.x, g.z) || 1, ux = g.x / l, uz = g.z / l, cand = [];
  if (sp) for (let c = 0; c < 24; c++) { const s2 = (c % 2 ? 1 : -1) * (R.spear.side + 0.3 * Math.floor(c / 2)); cand.push({ kind: 'gate', side, x: g.x - ux * R.spear.postIn - uz * s2, z: g.z - uz * R.spear.postIn + ux * s2, spear: true }); }
  else {
    const tw = towerOf(D, 'gate', side); if (tw && !(D.watch && D.watch[tw.id])) cand.push({ kind: 'tower', side, x: tw.x, z: tw.z, tower: tw.id });
    for (const t of extraTowers(D, S, side)) if (!(D.watch && D.watch[t.id])) cand.push({ kind: t.kind === 'far' ? 'far' : 'tower', side, x: t.x, z: t.z, tower: t.id });
    for (let k = 0; k < 24; k++) { const s2 = (k % 2 ? 1 : -1) * (0.75 + 0.4 * Math.floor(k / 2)); cand.push({ kind: 'gate', side, x: g.x - ux * R.postIn - uz * s2, z: g.z - uz * R.postIn + ux * s2 }); }
  }
  return cand.find(free) || cand[cand.length - 1];
}
function firePost(k, n, R) { const a = k / Math.max(1, n) * Math.PI * 2 + 0.4; return { kind: 'fire', side: -1, x: Math.cos(a) * R.fireR, z: Math.sin(a) * R.fireR }; }
// к костру (пролом): точка у костра со стороны его ворот
function toFire(D, ES, p, R) {
  const q = ES.posts[p.id], a = q && q.side >= 0 ? Math.atan2(D.gates[q.side].z, D.gates[q.side].x) + (p.id % 3 - 1) * 0.35 : p.id;
  const post = { kind: 'fire', side: -1, x: Math.cos(a) * R.fireR, z: Math.sin(a) * R.fireR };
  ES.posts[p.id] = post; E.toPost(ES, p.id, post);
  D.events.push({ type: 'toFire', p: p.id, from: q ? q.side : -1 });
}
// тихие ли ворота стороны: за ними нет ни одного чудика, ни идущего, ни колотящего
const quiet = (S, side) => !S.walkers.some((w) => SR.sideW(S, w) === side && !w.passed && AT_GATE.includes(w.state));

// ---------------------------------------------------------------- стрельба
// сколько камешков уже летит или целится в чудика: в того, кому их хватит на смерть, второй раз не целятся
const pending = (D, id) => D.aims.filter((a) => a.target.walker === id).length + D.shots.filter((s) => s.target.walker === id).length;
const doomed = (D, w, R) => w.hits + pending(D, w.id) >= (w.need || SR.RULES.hitsToKill);
// откуда стреляет пост и как далеко достаёт; цель - живой чудик в дальности (у костра - любой внутри кольца, ближний к костру)
function pickTarget(D, S, q, R, late = false) {
  let best = null, bd = 1e9;
  for (const w of S.walkers) {
    if (!ALIVE.includes(w.state) || w.state === 'emerge' || w.state === 'defend' || (!late && doomed(D, w, R))) continue;
    let d;
    if (q.spear) { d = Math.hypot(w.x - q.me.x, w.z - q.me.z); if (d > R.spear.reach) continue; }   // копьё: кто рядом, хоть за воротами
    else if (q.kind === 'fire') { if (!w.passed || Math.hypot(w.x, w.z) >= S.ringR) continue; d = Math.hypot(w.x, w.z); }
    else if (q.kind === 'far') { if (w.passed || SR.sideW(S, w) !== q.side) continue; d = Math.hypot(w.x - q.x, w.z - q.z); if (d > R.towerRange) continue; }
    else { const o = q.kind === 'tower' ? q : q.gate; d = Math.hypot(w.x - o.x, w.z - o.z); if (d > (q.kind === 'tower' ? R.towerRange : R.range)) continue; }
    if (d < bd) { bd = d; best = w; }
  }
  // Б2: все цели в дальности уже обречены - стреляет и он (стрелы у нас не промахиваются, но стоять с луком, пока чудик рядом, - нет)
  if (!best && !late && R.overkill) return pickTarget(D, S, q, R, true);
  return best;
}
// Выстрел: цель - чудик (walker) или логово (lair). Через aimS вылетает камешек, через путь / pebble - попадание
function aim(D, p, from, target, R) {
  const weapon = weaponOf(p);
  D.aims.push({ p: p.id, t: 0, from: { x: from.x, z: from.z, up: from.up || 0 }, target, weapon, need: weapon === 'spear' ? R.spear.aimS : R.aimS });
  D.events.push({ type: 'aim', p: p.id, target, weapon });
}
function launch(D, S, a, R) {
  const to = targetPos(D, S, a.target); if (!to) { if (a.target.hare && D.es) { const h = D.es.hares.find((q) => q.id === a.target.hare); if (h && h.by === a.p) h.by = 0; } return; }
  const melee = a.weapon === 'spear', T = melee ? 0.05 : Math.max(0.15, Math.hypot(to.x - a.from.x, to.z - a.from.z) / R.pebble);
  const s = { id: D.shotId++, p: a.p, from: a.from, target: a.target, t: 0, T, to: { x: to.x, z: to.z }, melee };
  D.shots.push(s); D.events.push({ type: 'launch', shot: s.id, p: a.p });
}
function targetPos(D, S, tg) {
  if (tg.walker) { const w = S.walkers.find((q) => q.id === tg.walker); return w && ALIVE.includes(w.state) ? { x: w.x, z: w.z } : null; }
  if (tg.lair) return { x: tg.x, z: tg.z };
  if (tg.hare) { const h = D.es && D.es.hares.find((q) => q.id === tg.hare); return h ? { x: h.x, z: h.z } : null; }
  return null;
}
function land(D, S, ES, s) {
  const tg = s.target;
  if (tg.walker) {
    const res = SR.hitWalker(S, tg.walker);
    D.events.push({ type: 'land', shot: s.id, hit: !!res, dead: res === 'dead', walker: tg.walker, x: s.to.x, z: s.to.z });
    if (res === 'dead' && D.raid && D.raid.def === tg.walker) D.raid.def = 0;
  } else if (tg.hare) {
    // Б9: заяц, подбитый дозорным с башни - в сумку дозорного (как у охотника; дух забирает её подходом к башне)
    const i = ES.hares.findIndex((q) => q.id === tg.hare), p = E.byId(ES, s.p);
    if (i >= 0) { const h = ES.hares[i]; ES.hares.splice(i, 1); if (p) p.bag = Math.min(E.RULES.hares.bag, (p.bag || 0) + 1); ES.events.push({ type: 'hare', x: h.x, z: h.z, p: s.p }); }
    D.events.push({ type: 'land', shot: s.id, hit: i >= 0, hare: tg.hare, x: s.to.x, z: s.to.z });
  } else if (tg.lair && D.raid && D.raid.key === tg.lair && D.raid.state === 'siege') {
    D.raid.hits++; D.events.push({ type: 'land', shot: s.id, hit: true, lair: tg.lair, hits: D.raid.hits, x: s.to.x, z: s.to.z });
  }
}

// ---------------------------------------------------------------- поход (правила 39-43)
// Можно ли идти на логово: днём; малое - показалось (поднятая земля, наутро после вылазки), под водой нельзя;
// большое - когда разорены все пять малых; один поход за раз (взял пока); нужен свободный сторож и 2 веры
// Б1 (тест руками 7): кто идёт в поход. allIn - все свободные (не дозорные), кроме keepGate воинов у каждых построенных
// ворот: у ворот остаётся ближний к ним лучник (лучников нет - копейщик). false - как было, до raid.squad
export function raidSquad(D, S, ES, R = RULES) {
  const all = freeGuards(D, ES); if (!R.raid.allIn) return all.slice(0, R.raid.squad);
  const gates = S.plots.map((p, i) => i).filter((i) => !SR.isWicket(S, i) && (S.plots[i].state === 'built' || S.plots[i].state === 'broken'));
  const keep = new Set();
  for (let k = 0; k < R.raid.keepGate; k++) for (const i of gates) {
    const g = D.gates[i]; let best = null, bs = 1e9;
    for (const p of all) { if (keep.has(p.id)) continue; const sc = (isSpear(p) ? 100 : 0) + dist(p, g); if (sc < bs) { bs = sc; best = p; } }
    if (best) keep.add(best.id);
  }
  return all.filter((p) => !keep.has(p.id));
}
export function canRaid(D, S, ES, key, R = RULES) {
  const l = S.lairs.find((q) => q.key === key); if (!l || l.cleared) return 'no';
  if (ES.phase !== 'day' || S.isNight) return 'night';
  if (l.big ? S.lairs.some((q) => !q.big && !q.cleared) : !(l.land && l.shown)) return l.big ? 'smalls' : l.land ? 'hidden' : 'sea';
  if (D.raid) return 'busy';
  if (!raidSquad(D, S, ES, R).length) return 'noguards';
  if (ES.wallet.n < R.raid.cost) return 'nofaith';
  return 'ok';
}
// Нажатие на логово днём: 2 веры, до 4 свободных сторожей идут сами. at - где логово (устье или омут: x, z),
// toward - откуда к нему подходят (точка дороги ближе к деревне): отряд встаёт полукругом на этой стороне
// Б1 (тест руками 7): rally - точка сбора на дороге в gatherD от логова (defense.js берёт её на маршруте); нет - на прямой к toward
export function startRaid(D, S, ES, key, at, toward, R = RULES, rally = null) {
  const why = canRaid(D, S, ES, key, R); if (why !== 'ok') return why;
  const l = S.lairs.find((q) => q.key === key);
  ES.wallet.n -= R.raid.cost;
  const squad = raidSquad(D, S, ES, R), dx = toward.x - at.x, dz = toward.z - at.z, base = Math.atan2(dz, dx);
  D.raid = { key, big: l.big, at: { x: at.x, z: at.z }, hits: 0, need: l.big ? R.raid.hpBig : R.raid.hp, squad: squad.map((p) => p.id), state: 'go', t: 0, defT: 0, def: 0, defAge: 0, spots: {} };
  if (R.raid.gather) {
    const Q = R.raid, ul = Math.hypot(dx, dz) || 1, ux = dx / ul, uz = dz / ul;
    const g = rally || { x: at.x + ux * Q.gatherD, z: at.z + uz * Q.gatherD };
    const r = D.raid; r.rally = { x: g.x, z: g.z }; r.gatherSpots = {}; r.form = formSpots(at, base, squad, R, l.big);
    squad.forEach((p, k) => { const o = (k - (squad.length - 1) / 2) * 0.45, q = { x: g.x - uz * o, z: g.z + ux * o }; r.gatherSpots[p.id] = q; r.spots[p.id] = r.form[p.id]; delete ES.posts[p.id]; E.sendRaid(ES, p.id, q, key); });
    // 27.11 сбор: ждём всех - потолок по пути дальнего воина (gatherAll), не меньше gatherMax
    const far = Math.max(0, ...squad.map((p) => dist(p, r.gatherSpots[p.id])));
    r.gatherCap = Q.gatherAll ? Math.max(Q.gatherMax, far * E.RULES.roadK / E.RULES.speed + Q.gatherPad) : Q.gatherMax; r.gatherFar = +far.toFixed(1);
    D.events.push({ type: 'raid', lair: key, squad: r.squad.slice() });
    return 'ok';
  }
  squad.forEach((p, k) => {
    const a = base + (k - (squad.length - 1) / 2) * 0.42, st = isSpear(p) ? R.spear.stand : R.raid.stand, spot = { x: at.x + Math.cos(a) * st, z: at.z + Math.sin(a) * st };
    D.raid.spots[p.id] = spot; delete ES.posts[p.id]; E.sendRaid(ES, p.id, spot, key);
  });
  D.events.push({ type: 'raid', lair: key, squad: D.raid.squad.slice() });
  return 'ok';
}
// Б1 (тест руками 7): места строя у логова at, лицом к base (направление на подход). Копейщики дугой в spStand, лучники
// дугой за ними на bowBehind дальше; без копейщиков лучники - на bowFar. Шаг по дуге spacing
function formSpots(at, base, squad, R, big = false) {
  const Q = R.raid, sp = squad.filter(isSpear), bw = squad.filter((p) => !isSpear(p)), out = {};
  const rB = sp.length ? Q.spStand + Q.bowBehind : Q.bowFar;
  const arc = (list, rad) => list.forEach((p, k) => { const a = base + (k - (list.length - 1) / 2) * (Q.spacing / rad); out[p.id] = { x: at.x + Math.cos(a) * rad, z: at.z + Math.sin(a) * rad }; });
  arc(sp, Q.spClose && !big ? Q.lairR + Q.spGap : Q.spStand); arc(bw, rB);   // 27.11 копьё вплотную: у холмика
  return out;
}
// 27.11 копьё вплотную: достаёт ли копейщик p до защитника w / до логова r (с spClose - только в ближнем бою)
const spearReachW = (p, w, R) => (R.raid.spClose ? dist(p, w) <= R.raid.spMelee : dist(p, w) <= R.spear.reach + 0.4);
const spearReachL = (p, r, R) => !R.raid.spClose || r.big || dist(p, r.at) <= R.raid.lairR + R.raid.spHit;
// копейщик не достаёт ни до кого - шаг к холмику (на своё место строя у него)
function spearCloser(ES, p, r, R) { const q = r.form && r.form[p.id]; if (!q || dist(p, q) < 0.15) return; E.sendRaid(ES, p.id, q, r.key); }
// как часто логово будит защитника: малое раз в (16 - N) с, но не чаще раза в 7 с; большое раз в 10 с (правило 41)
export const defEvery = (big, N, R = RULES) => (big ? R.raid.defBig : Math.max(R.raid.defMin, R.raid.defEvery - N));
function endRaid(D, S, ES, ok, why) {
  const r = D.raid; if (!r) return;
  const def = S.walkers.find((w) => w.id === r.def); if (def) SR.retreat(S, def);
  for (const id of r.defs || []) SR.retreat(S, S.walkers.find((w) => w.id === id));   // 27.11 вылазка: все защитники - в нору
  if (raidNight()) startReturn(D, S, ES, r, RULES);   // 27.11 поход ночью: домой строем к своим воротам, по пути - бой
  else for (const id of r.squad) { const p = E.byId(ES, id); if (p && p.task && p.task.type === 'raid') E.release(ES, id); }
  D.raid = null;
  if (!ok) { D.events.push({ type: 'raidFail', lair: r.key, why }); return; }
  const l = S.lairs.find((q) => q.key === r.key); l.cleared = true; l.raid = false; l.sign = false;
  ES.wallet.n += RULES.raid.loot;   // из логова высыпается 6 веры (правило 42; взял пока: сразу в кошелёк)
  D.cleared = S.lairs.filter((q) => q.cleared).length;
  // месть: в ночь после зачистки идут все оставшиеся (правило 43); жребий уже вытянут - переигрываем
  const N = S.night + 1; S.revenge = N; S.revengeSide = S.around ? SR.gateSide(S, l.roads[0]) : -1;   // ворот двое: мстят логова тех же ворот
  if (S.drawn === N) for (const q of SR.revengeLairs(S)) { q.raid = true; q.sign = true; }
  D.events.push({ type: 'cleared', lair: r.key, loot: RULES.raid.loot, x: r.at.x, z: r.at.z, count: D.cleared });
  if (S.lairs.every((q) => q.cleared)) { D.won = true; D.wonDay = ES.day; D.events.push({ type: 'won', day: ES.day, nights: S.night }); }
}
// Б7: защитник идёт на ближнего воина отряда и бьёт его (лук - с одного удара, копьё - со второго); выбитый идёт домой
// 27.11 вылазка (O = RULES.raid.sortie): защитников несколько - возраст у каждого свой (def.rAge), в устье стоит wait с после
// короткого выхода, выбив оружие - уходит в нору только он
function defStep(D, S, ES, r, def, here, dt, R, O = null) {
  const Q = R.raid;
  if (O) { def.rAge = (def.rAge || 0) + dt; if (def.rAge < O.emerge + O.wait || !here.length) { def.moving = false; return; } }
  else { r.defAge += dt;
    if (r.defAge < Q.defWait * (0.4 + 1.2 * SR.rng(def.id * 7 + 3)()) || !here.length) { def.moving = false; return; } }   // стоит в устье 0.4-1.6 defWait (у каждого своё)
  def.free = true;
  if (def.cd > 0) { def.cd -= dt; def.moving = false; return; }
  if (def.swing) {
    def.swing.t += dt; def.moving = false; if (def.swing.t < Q.defWind) return;
    const p = E.byId(ES, def.swing.p); def.swing = null; def.cd = Q.defCd;
    if (!p || !p.tool || !r.squad.includes(p.id) || dist(p, def) > Q.defReach + 0.35) return;   // отошёл за время замаха - мимо
    const need = (SR.RULES.knock && SR.RULES.knock[weaponOf(p)]) || 1; r.knocks = r.knocks || {}; const n = (r.knocks[p.id] || 0) + 1;
    if (n < need) { r.knocks[p.id] = n; D.events.push({ type: 'knockHit', p: p.id, walker: def.id, n, need }); return; }
    delete r.knocks[p.id];
    const tool = E.disarm(ES, p.id); D.events.push({ type: 'knock', p: p.id, walker: def.id, tool });
    if (Q.defBack) { SR.retreat(S, def); if (O) r.defs = r.defs.filter((i) => i !== def.id); else r.def = 0; }   // выбил - уходит в нору с добычей (как было: один выбитый на защитника)
    return;
  }
  // Б1 (тест руками 7): копейщики впереди держат защитника - он идёт на ближнего копейщика, к лучникам - когда копейщиков нет
  let pool = Q.spearFirst && here.some(isSpear) ? here.filter(isSpear) : here;
  // 27.11 вылазка: защитники расходятся по воинам - сначала те, на кого не идёт другой защитник
  if (O && r.defs.length > 1) { const busy = new Set(r.defs.filter((i) => i !== def.id).map((i) => S.walkers.find((w) => w.id === i)).filter((w) => w && w.tgtP).map((w) => w.tgtP)), f = pool.filter((p) => !busy.has(p.id)); if (f.length) pool = f; }
  let v = pool[0]; for (const p of pool) if (dist(p, def) < dist(v, def)) v = p;
  def.tgtP = v.id;
  def.tgt = { kind: 'squad', x: v.x, z: v.z };
  const d = dist(v, def);
  if (d <= Q.defReach) { def.swing = { t: 0, p: v.id }; def.moving = false; D.events.push({ type: 'defSwing', walker: def.id, p: v.id }); return; }
  const k = Math.min(1, Q.defSpeed * dt / d); def.x += (v.x - def.x) * k; def.z += (v.z - def.z) * k; def.moving = true;
}
// 27.11 вылазка: волна защитников сразу с началом осады; перебита или ушла - следующая через wave с, пока логово живо.
// Ночью чудики этого логова у устья (ближе nightR) - тоже защитники (RAID_NIGHT). Стрельба - по ближнему живому защитнику
export const sortieN = (big, n, R = RULES) => { const O = R.raid.sortie; return Math.min(big ? O.capBig : O.cap, (big ? O.baseBig : O.base) + Math.floor(n / O.per)); };
function sortieStep(D, S, ES, r, here, dt, env, R) {
  const Q = R.raid, O = Q.sortie, l = S.lairs.find((q) => q.key === r.key);
  if (!r.defs) { r.defs = []; r.waveT = 0; r.waves = 0; r.squad0 = r.squad.length; }
  r.defs = r.defs.filter((id) => S.walkers.some((w) => w.id === id && w.state === 'defend'));
  if (raidNight() && S.isNight) for (const w of S.walkers) {
    if (w.lair !== r.key || w.state !== 'in' || w.passed || dist(w, r.at) > Q.nightR) continue;
    w.state = 'defend'; w.t = 0; w.free = true; w.rAge = O.emerge; w.oneTrip = true; w.sortie = true; r.defs.push(w.id);
    S.events.push({ type: 'state', id: w.id, state: 'defend' }); D.events.push({ type: 'nightDef', lair: r.key, walker: w.id });
  }
  if (!r.defs.length) {
    r.waveT -= dt;
    if (r.waveT <= 0) {
      const lane = l.roads[0], route = env.routes ? env.routes(lane, !l.big) : null, n = sortieN(r.big, r.squad0, R);
      if (route) {
        for (let k = 0; k < n; k++) {
          const w = SR.spawnDefender(S, lane, route, { lair: l.key, big: l.big, d: 0.3 + 0.12 * k }); w.need = O.hits || Q.defHits; w.rAge = -k * O.stagger; w.sortie = true; r.defs.push(w.id);
          D.events.push({ type: 'defender', lair: r.key, walker: w.id });
        }
        r.waves++; D.events.push({ type: 'sortie', lair: r.key, n, wave: r.waves });
        if (Q.retarget) for (const a of D.aims) if (a.target.lair && a.weapon === 'bow' && r.squad.includes(a.p)) { const w = S.walkers.find((q) => q.id === r.defs[0]); if (w && !doomed(D, w, R)) a.target = { walker: w.id }; }
      }
      r.waveT = O.wave;
    }
  }
  r.def = r.defs[0] || 0;   // для сводки и старого кода
  const defs = r.defs.map((id) => S.walkers.find((w) => w.id === id)).filter(Boolean);
  for (const w of defs) if (Q.defMelee) defStep(D, S, ES, r, w, here, dt, R, O);
  for (const p of here) {
    D.cd[p.id] = (D.cd[p.id] || 0) - dt;
    if (D.cd[p.id] > 0 || D.aims.some((a) => a.p === p.id)) continue;
    const sp = isSpear(p);
    D.cd[p.id] = sp ? R.spear.every : R.reload;
    let t = null; for (const w of defs) if ((w.rAge || 0) >= 0 && !doomed(D, w, R) && (!sp || spearReachW(p, w, R)) && (!t || dist(p, w) < dist(p, t))) t = w;
    if (sp && !t && !spearReachL(p, r, R)) { D.cd[p.id] = 0; spearCloser(ES, p, r, R); continue; }   // 27.11 копьё вплотную: далеко - подходит
    aim(D, p, p, t ? { walker: t.id } : { lair: r.key, x: r.at.x, z: r.at.z }, R);
  }
}
// 27.11 поход ночью: обратный путь. Отряд идёт к своим воротам (ворота стороны логова) на места внутри за ними, по два в ряд
function startReturn(D, S, ES, r, R) {
  const l = S.lairs.find((q) => q.key === r.key), side = l ? SR.gateSide(S, l.roads[0]) : 0, g = D.gates[side] || D.gates[0];
  const ids = r.squad.filter((id) => { const p = E.byId(ES, id); return p && p.tool && p.task && p.task.type === 'raid'; });
  if (!ids.length) return;
  const L = Math.hypot(g.x, g.z) || 1, ux = g.x / L, uz = g.z / L, spots = {};
  ids.forEach((id, k) => { const row = Math.floor(k / 2), col = k % 2 ? 1 : -1; spots[id] = { x: g.x - ux * (0.9 + row * 0.35) - uz * col * 0.3, z: g.z - uz * (0.9 + row * 0.35) + ux * col * 0.3, side }; });   // 27.11 ревью 8: side - свои ворота у каждого
  const prev = D.ret ? D.ret.ids : [];
  D.ret = { ids: [...prev, ...ids], side, spots: { ...(D.ret ? D.ret.spots : {}), ...spots }, t: 0, near: false, key: r.key };
  for (const id of ids) { E.sendRaid(ES, id, spots[id], 'home'); const p = E.byId(ES, id); if (p) p.retHold = false; }
}
// ворота стороны i пропускают своих (life.js забор): отряд возвращается и рядом с воротами
// 27.11 ревью 8: два обратных пути разом (второй поход кончился, пока первый отряд ещё шёл домой) - D.ret.side перезаписывался
// стороной второго, и первый отряд ночью стоял у своих закрытых ворот до retMax. Теперь ворота - у каждого свои (spots[id].side),
// near - список сторон, у чьих ворот кто-то из своих (nearSides); без него - как было (side)
export const letIn = (D, i) => !!(raidNight() && D.ret && D.ret.near && (D.ret.nearSides ? D.ret.nearSides.includes(i) : D.ret.side === i));
const FOES = ['in', 'bang', 'grab', 'hit', 'out', 'flee', 'defend', 'cheer', 'scratch'];
// 27.11 ревью 8: выбыл из отряда (чудик выбил оружие - econ-rules nightHit с hitSteps снимает роль и рогатку, но дело не
// трогает), а дело 'raid' осталось - отпустить к обычным делам. Раньше такого снимал колокол; с RAID_NIGHT колокол и рассвет
// дело 'raid' не трогают, и житель без оружия стоял у логова до конца игры
function dropOut(ES, was, keep) { for (const id of was) if (!keep.includes(id)) { const p = E.byId(ES, id); if (p && p.task && p.task.type === 'raid') E.release(ES, id); } }
function retStep(D, S, ES, dt, R) {
  const T = D.ret; if (!T) return;
  T.t += dt; const Q = R.raid, g = D.gates[T.side];
  { const was = T.ids; T.ids = T.ids.filter((id) => { const p = E.byId(ES, id); return p && p.role === 'guard' && p.tool && p.task && p.task.type === 'raid'; }); dropOut(ES, was, T.ids); }   // 27.11 ревью 8: выбывшего - отпустить (dropOut)
  // 27.11 ревью 8: ворота каждого - его стороны (spots[id].side), см. letIn
  T.nearSides = []; for (const id of T.ids) { const p = E.byId(ES, id), sd = T.spots[id] && T.spots[id].side !== undefined ? T.spots[id].side : T.side, gg = D.gates[sd] || g; if (dist(p, gg) < Q.gateR && !T.nearSides.includes(sd)) T.nearSides.push(sd); }
  T.near = T.nearSides.length > 0;
  for (const id of T.ids.slice()) {
    const p = E.byId(ES, id), sp = isSpear(p), spot = T.spots[id];
    if (T.t > Q.retMax || (!p.retHold && p.arrived && dist(p, spot) < 0.25)) { T.ids = T.ids.filter((i) => i !== id); p.retHold = false; E.release(ES, id); D.events.push({ type: 'retHome', p: id }); continue; }
    // чудик в досягаемости: лучник - выстрел с земли (range), копейщик - подходит, если ближе spearChase, и колет
    let w = null; const reach = sp ? Q.spearChase : R.range;
    for (const q of S.walkers) if (FOES.includes(q.state) && Math.hypot(q.x, q.z) > S.ringR - 0.2 && dist(q, p) <= reach && !doomed(D, q, R) && (!w || dist(q, p) < dist(w, p))) w = q;
    if (!w) { if (p.retHold) { p.retHold = false; p.holdAt = null; E.sendRaid(ES, id, spot, 'home'); } continue; }
    if (!p.retHold) { p.retHold = true; D.events.push({ type: 'retFight', p: id, walker: w.id }); }
    const d = dist(p, w);
    if (sp && d > R.spear.reach) { const k = (d - R.spear.reach * 0.8) / d, at = { x: p.x + (w.x - p.x) * k, z: p.z + (w.z - p.z) * k }; if (!p.holdAt || dist(p.holdAt, at) > 0.3) { p.holdAt = at; E.sendRaid(ES, id, at, 'home'); } continue; }
    if (!p.holdAt || dist(p.holdAt, p) > 0.3) { p.holdAt = { x: p.x, z: p.z }; E.sendRaid(ES, id, p.holdAt, 'home'); }   // встал
    D.cd[id] = (D.cd[id] || 0) - dt;
    if (D.cd[id] > 0 || D.aims.some((a) => a.p === id)) continue;
    D.cd[id] = sp ? R.spear.every : R.reload; aim(D, p, p, { walker: w.id }, R);
  }
  if (!T.ids.length) D.ret = null;
}
function raidStep(D, S, ES, dt, env, R) {
  const r = D.raid; if (!r) return;
  r.t += dt;
  if (ES.phase !== 'day' && !raidNight()) { endRaid(D, S, ES, false, 'bell'); return; }   // колокол: бросают осаду и бегут домой (правила 4, 42); 27.11 RAID_NIGHT - бьют дальше
  { const was = r.squad; r.squad = r.squad.filter((id) => { const p = E.byId(ES, id); return p && p.role === 'guard' && p.tool && p.task && p.task.type === 'raid'; }); dropOut(ES, was, r.squad); }   // 27.11 ревью 8: выбывшего - отпустить (dropOut)
  if (!r.squad.length) { endRaid(D, S, ES, false, 'slings'); return; }
  const here = r.squad.map((id) => E.byId(ES, id)).filter((p) => p.arrived);
  if (r.rally) {
    // Б1 (тест руками 7): сбор - все у точки сбора (или gatherMax с), потом строем на места (все или formMax с), потом осада
    if (r.state === 'go' && (here.length === r.squad.length || r.t >= (r.gatherCap || R.raid.gatherMax))) {
      r.state = 'form'; r.formT = 0; D.events.push({ type: 'gathered', lair: r.key, n: here.length, of: r.squad.length, t: +r.t.toFixed(1), cap: r.gatherCap, far: r.gatherFar });
      for (const id of r.squad) E.sendRaid(ES, id, r.form[id], r.key);
      return;
    }
    if (r.state === 'form') {
      r.formT += dt;
      if (here.length === r.squad.length || (r.formT >= R.raid.formMax && here.length)) { r.state = 'siege'; D.events.push({ type: 'siege', lair: r.key }); }
    }
  } else if (r.state === 'go' && here.length) { r.state = 'siege'; D.events.push({ type: 'siege', lair: r.key }); }
  if (r.state !== 'siege') return;
  if (r.hits >= r.need) { endRaid(D, S, ES, true); return; }   // логово рушится (правило 42)
  if (R.raid.sortieOn) { sortieStep(D, S, ES, r, here, dt, env, R); return; }
  // защитник: будится по часам осады; держит 3 попадания; не отогнали за 9 с - выбивает рогатку у ближнего и уходит
  r.defT += dt;
  const every = defEvery(r.big, ES.day, R);
  let def = r.def ? S.walkers.find((w) => w.id === r.def && w.state === 'defend') : null;
  if (!def) r.def = 0;
  if (r.defT >= every) {
    r.defT -= every;
    if (!def) {
      const l = S.lairs.find((q) => q.key === r.key), lane = l.roads[0], route = env.routes ? env.routes(lane, !l.big) : null;
      if (route) {
        def = SR.spawnDefender(S, lane, route, { lair: l.key, big: l.big }); def.need = R.raid.defHits; r.def = def.id; r.defAge = 0; D.events.push({ type: 'defender', lair: r.key, walker: def.id });
        // Б1 (тест руками 7): лучники, что целятся в логово, переводят выстрел на вылезшего защитника (сколько ему хватит)
        if (R.raid.retarget) for (const a of D.aims) if (a.target.lair && a.weapon === 'bow' && r.squad.includes(a.p) && !doomed(D, def, R)) a.target = { walker: def.id };
      }
    }
  }
  if (def && R.raid.defMelee) defStep(D, S, ES, r, def, here, dt, R);
  else if (def) {
    r.defAge += dt;
    if (r.defAge >= R.raid.defKnock) {
      let v = here[0] || E.byId(ES, r.squad[0]); for (const p of here) if (dist(p, def) < dist(v, def)) v = p;
      const tool = E.disarm(ES, v.id); D.events.push({ type: 'knock', p: v.id, walker: def.id, tool });
      SR.retreat(S, def); r.def = 0; def = null;
    }
  }
  // стрельба: сначала по защитнику, потом по логову
  for (const p of here) {
    D.cd[p.id] = (D.cd[p.id] || 0) - dt;
    if (D.cd[p.id] > 0 || D.aims.some((a) => a.p === p.id)) continue;
    const sp = isSpear(p);
    D.cd[p.id] = sp ? R.spear.every : R.reload;
    // копейщик колет защитника, если тот в досягаемости, иначе - само логово (он стоит у устья)
    const reach = !sp || (def && spearReachW(p, def, R));
    if (sp && !(def && !doomed(D, def, R) && reach) && !spearReachL(p, r, R)) { D.cd[p.id] = 0; spearCloser(ES, p, r, R); continue; }   // 27.11 копьё вплотную
    aim(D, p, p, def && !doomed(D, def, R) && reach ? { walker: def.id } : { lair: r.key, x: r.at.x, z: r.at.z }, R);
  }
}

// ---------------------------------------------------------------- шаг
// Б9: дозорные башен. У каждой построенной башни - свой лучник (ближний свободный); он всегда на её посту
function watchStep(D, S, ES, dt, R) {
  D.watch = D.watch || {};
  for (const t of D.towers) {
    let p = D.watch[t.id] !== undefined ? E.byId(ES, D.watch[t.id]) : null;
    const ok = (q) => q && q.kind === 'peasant' && q.role === 'guard' && q.tool && weaponOf(q) === 'bow' && !(q.task && q.task.type === 'raid');
    if (t.state !== 'built') { delete D.watch[t.id]; continue; }
    if (!ok(p)) {
      delete D.watch[t.id]; p = null;
      const busy = watchSet(D), c = guardsOf(ES).filter((q) => ok(q) && !busy.has(q.id));
      for (const q of c) if (!p || dist(q, t) < dist(p, t)) p = q;
      if (!p) continue;
      D.watch[t.id] = p.id; D.events.push({ type: 'watch', tower: t.id, p: p.id });
    }
    const side = watchSide(S, t), q = { kind: t.kind === 'far' ? 'far' : 'tower', side, x: t.x, z: t.z, tower: t.id, watch: true };
    ES.posts[p.id] = q;
    if (!p.task || p.task.type !== 'post' || !p.goal || Math.hypot(p.goal.x - t.x, p.goal.z - t.z) > 0.05) { E.toPost(ES, p.id, q); delete D.cd[p.id]; }
    // днём - зайцы в дальности башни
    if (ES.phase !== 'day' || !p.arrived || (p.bag || 0) >= E.RULES.hares.bag) continue;
    D.cd[p.id] = (D.cd[p.id] || 0) - dt;
    if (D.cd[p.id] > 0 || D.aims.some((a) => a.p === p.id)) continue;
    let h = null; for (const r of ES.hares) if (!r.by && Math.hypot(r.x - t.x, r.z - t.z) <= R.towerRange && (!h || dist(r, t) < dist(h, t))) h = r;
    if (!h) continue;
    h.by = p.id; D.cd[p.id] = R.reload;
    aim(D, p, { x: p.x, z: p.z, up: 1 }, { hare: h.id, x: h.x, z: h.z }, R);
  }
}
export function step(D, S, ES, dt, env = {}, R = RULES) {
  S.ringR = S.ringR || SR.RULES.ringR; D.es = ES; D.sS = S;
  // башни: работа плотников -> готово
  for (const t of D.towers) {
    if (t.state !== 'building') continue;
    const j = E.workOf(ES, towerKey(t));
    if (j) t.t = j.work; else { t.state = 'built'; t.t = t.need; D.events.push({ type: 'towerBuilt', tower: t.id }); }
  }
  raidStep(D, S, ES, dt, env, R);
  if (raidNight()) retStep(D, S, ES, dt, R);   // 27.11 поход ночью: обратный путь с боем
  const N = S.isNight ? S.night : S.night + 1;
  if (ES.phase === 'day' && !S.isNight) {
    // днём посты на ночь считаются заранее: по колоколу сторож бежит сразу на свой (знаки с полудня)
    if (S.drawn === N) ES.posts = planPosts(D, S, ES, R); else ES.posts = {};
    D.postsFor = '';
  } else if (D.postsFor !== N + ':' + (S.drawn === N)) {
    // закат: посты ещё раз - отряд вернулся из похода, или жребия днём не было (долину подняли под вечер) и он вытянут сейчас.
    // Кто уже бежит на свой пост, того не трогаем
    D.postsFor = N + ':' + (S.drawn === N);
    if (S.drawn === N) {
      const old = ES.posts, now = planPosts(D, S, ES, R); ES.posts = now;
      for (const id in now) { const o = old[id], p = E.byId(ES, +id); if (!o || o.x !== now[id].x || o.z !== now[id].z || !p.task || p.task.type !== 'post') E.toPost(ES, +id, now[id]); }
    }
  }
  // Б2: ночью у сторожа нет поста (лук купили после заката, вернулся из похода) - посты заново, ему - бежать на свой
  // (ревью: новичку - сторона, где сейчас меньше стражи по ES.posts, и первое свободное место на ней; старые посты не двигаем)
  if (ES.phase !== 'day' && S.drawn === N && R.halves && freeGuards(D, ES).some((p) => !ES.posts[p.id])) {
    for (const p of freeGuards(D, ES)) { if (ES.posts[p.id]) continue; const q = latePost(D, S, ES, p, R); ES.posts[p.id] = q; E.toPost(ES, p.id, q); }
  }
  if (R.watch) watchStep(D, S, ES, dt, R);
  // кто остался без рогатки - больше не пост
  for (const id in ES.posts) { const p = E.byId(ES, +id); if (!p || !p.tool || p.role !== 'guard') delete ES.posts[id]; }
  if (ES.phase !== 'day') {
    // пролом (правило 35): сторожа тихих ворот бегут к костру и стреляют там; сторожа атакованных и пробитых остаются
    if (S.isNight && S.breach.some(Boolean)) {
      for (const p of freeGuards(D, ES)) {
        const q = ES.posts[p.id]; if (!q || (q.kind !== 'gate' && q.kind !== 'tower')) continue;
        if (!S.breach[q.side] && quiet(S, q.side)) toFire(D, ES, p, R);
      }
    }
    // стрельба с постов: сторож на месте, раз в reload секунд
    for (const p of guardsOf(ES)) {
      const q = ES.posts[p.id]; if (!q || !p.task || p.task.type !== 'post' || !p.arrived) continue;
      D.cd[p.id] = (D.cd[p.id] || 0) - dt;
      if (D.cd[p.id] > 0 || D.aims.some((a) => a.p === p.id)) continue;
      const sp = isSpear(p), shooter = sp ? { ...q, spear: true, me: p } : q.kind === 'gate' ? { ...q, gate: D.gates[q.side] } : q, w = pickTarget(D, S, shooter, R);
      if (!w) continue;
      D.cd[p.id] = sp ? R.spear.every : R.reload;
      aim(D, p, { x: p.x, z: p.z, up: q.kind === 'tower' || q.kind === 'far' ? 1 : 0 }, { walker: w.id }, R);
    }
  } else { const w = watchSet(D); D.cd = Object.fromEntries(Object.entries(D.cd).filter(([id]) => (D.raid && D.raid.squad.includes(+id)) || (D.ret && D.ret.ids.includes(+id)) || w.has(+id))); }
  // прицел -> камешек -> попадание
  for (let i = D.aims.length - 1; i >= 0; i--) { const a = D.aims[i]; a.t += dt; if (a.t >= (a.need || R.aimS)) { D.aims.splice(i, 1); launch(D, S, a, R); } }
  for (let i = D.shots.length - 1; i >= 0; i--) {
    const s = D.shots[i]; s.t += dt;
    const to = targetPos(D, S, s.target); if (to) s.to = to;   // камешек летит за целью
    if (s.t >= s.T) { D.shots.splice(i, 1); land(D, S, ES, s); }
  }
}

// ---------------------------------------------------------------- память и сводка
export const serialize = (D) => ({ v: 1, towers: D.towers.filter((t) => t.state === 'built' || t.state === 'building').map((t) => t.id) });
export function deserialize(D, data) {
  if (!data || data.v !== 1) return false;
  for (const i of data.towers || []) if (D.towers[i] && !D.towers[i].off) { D.towers[i].state = 'built'; D.towers[i].t = D.towers[i].need; }
  return true;
}
export function summary(D, ES) {
  return { towers: D.towers.map((t) => ({ id: t.id, kind: t.kind, side: t.side, state: t.state, dry: t.dry })), posts: Object.entries(ES ? ES.posts : D.posts).map(([id, q]) => ({ id: +id, kind: q.kind, side: q.side })),
    aims: D.aims.length, shots: D.shots.length, raid: D.raid && { key: D.raid.key, state: D.raid.state, hits: D.raid.hits, need: D.raid.need, squad: D.raid.squad.slice(), def: D.raid.def }, cleared: D.cleared, won: D.won };
}
