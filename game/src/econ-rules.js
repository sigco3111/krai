// Правила дня: вера, жители, жильё, найм, площадки, стройка, инструменты, производство и тачки, колокол, тотем, охота.
// Спецификация - 2026-11-25_spec-day-night-economy.md (правила 2, 4, 8-25, 22а-22е, поправки 3.1-3.5, числа прогона 3.4б)
// и 2026-11-25_spec-island-locations.md (поправка 3.6, решения Лёши 22:06): Глухой лагерь, расчистка и ветряная мельница
// Ржаного дола, дубовая лесопилка Старой рощи, засидка и олени Оленьего луга, корабль на Отмели, ягодник мыса.
// Здесь нет three.js и страницы: правила проверяются на голом node (game/tests/econ.test.mjs), как siege-rules.js.
// Картинка и склейка с игрой - в econ.js: она ставит здания, тачки, зайцев и водит жителей по этому состоянию.
//
// Как устроено:
// - житель (person) - бродяга, крестьянин (безработный или с ролью) или декор (женщина, ребёнок, кузнец) вне счёта;
// - у жителя есть дело (task) и цель (goal: точка и скорость). Куда идти, решают правила, а ходит картинка:
//   когда житель дошёл, картинка зовёт arrive(S, id). В проверках вместо картинки - moveStraight (по прямой, с числами скоростей);
// - здание (building) - палатка, дом, плотницкая, кузня, лесопилка, рыбацкий навес, поле с мельницей. Стоит на площадке (plot);
// - работа (job) - стройка или улучшение палатки в очереди по порядку нажатий, на одну работу идут до двух строителей;
// - кошелёк (S.wallet) - объект { n }: в игре это ctx.faith (тот же, что тратит частокол и подъём земли).
// Всё время - в секундах игры: шаг step(S, dt, env) двигает день на dt.

// Все числа из спецификации в одном месте. [проба] в спецификации значит: меняй здесь свободно.
export const RULES = {
  // старт (поправка 3.5): палатка на 2, 2 жителя. Вера 16 - прогон 3.4б (с 8 верой средний побеждает в 0.4%, 14 - минимум).
  // взял пока: стартовая вера 16 (правило 8, прогон 3.4б, конфигурация В16); Лёша писал, что числа старта поднимут после тестов
  startFaith: 16, startPeople: 2,
  cap: { tent: 2, house: 4 },          // жильцов: палатка 2, дом 4 [проба 3.5]
  hireCost: 1,                         // найм бродяги (правило 12)
  toolCost: 2,                         // любой инструмент (правило 22а)
  // кузня (решение Лёши 21:51): выбор покупки - лук (лучник) и копьё (копейщик) вместо рогатки. Цены [проба]: лук 2, копьё 3
  toolCosts: { bow: 2, spear: 3 },
  cargoFaith: 3,                       // груз у костра (набор Б прогона 3.4: 3 веры вместо 2)
  // поправка 3.6 (решение 22:06, пункт 3): грузы дальних построек дороже. Мешок муки и дубовая колода - 6 (2 груза),
  // олень - 3, корзина ягод и обломок корабля - 1 [проба]. Чего нет в списке - cargoFaith
  cargoValue: { flour: 6, oak: 6, deer: 3, berries: 1, debris: 1 },
  cartMax: 3,                          // тачка до 3 грузов (правило 20)
  // скорости, ед./с (правило 15): житель, с гружёной тачкой, бег по колоколу
  speed: 0.45, cartSpeed: 0.36, runSpeed: 0.70,
  // решение Лёши 22:10: жители с ролью (работники с инструментом, плотники, сторожа) днём по делам бегают - как по колоколу 0.70;
  // с тачкой - лёгкий бег 0.55 (взял пока: и с гружёной, и с пустой). Безработные, бродяги и декор ходят шагом
  roleRun: 0.70, cartRun: 0.55,
  sadSpeed: 0.24,                      // тест руками 6, Ж7: выбитый бредёт к лагерю (шаг 0.45; взял пока: чуть больше половины)
  buildersMax: 2,                      // до двух строителей на одну работу (правило 23)
  nightBuild: true,
  nightRunWalls: true,                 // тест руками 4, п.1: ночью строитель бежит к стенам и воротам (runSpeed); false - идёт шагом, как было                    // стройка внутри кольца идёт на закате и ночью (решение Лёши 26.11 12:11, пункт 4); false - как было
  // взял пока: второй строитель ускоряет работу в 1.5 раза (в спецификации "до двух на работу", насколько быстрее - не сказано)
  twoBuilders: 1.5,
  // стройка (правила 10, 23, таблица 23а, 22а): цена, секунды работы; peasants - строят и безработные (плотников ещё нет)
  build: {
    house: { cost: 4, first: 2, s: 20 },   // 27.11 Лёша: дом 4 (было 2), первый дом (онбординг) - 2
    carpentry: { cost: 1, s: 12, peasants: true, max: 1 },
    // решение Лёши (тест 21:51, пункт 5): безработные строят только первую плотницкую, кузню и всё прочее - плотники
    smithy: { cost: 2, s: 15, max: 1 },
    sawmill: { cost: 3, s: 15 },
    fishery: { cost: 4, s: 20 },
    field: { cost: 6, s: 30 },
    upgrade: { cost: 2, s: 15 },       // палатка -> дом (правило 8, поправка 3.5)
    // поправка 3.6 [проба]: ветряная мельница Ржаного дола 8 веры, 40 с одного плотника (27 с двумя); дубовая лесопилка
    // Старой рощи 4 веры, 20 с; засидка Оленьего луга 2 веры, 10 с
    mill: { cost: 8, s: 40 },
    oakmill: { cost: 4, s: 20 },
    stand: { cost: 2, s: 10 },
    // работы без здания: расчистка валунов на поле дола - 2 веры, 60 с одного плотника (40 с двумя), работа сохраняется
    // между днями; разбор корабля на Отмели - веры не стоит (взял пока), 3 части по 25 с, только в отлив (RULES.wreck)
    clear: { cost: 2, s: 60 },
    wreck: { cost: 0, s: 25 },
  },
  // стойки (правило 22а): инструмент, роль, сколько на стойке
  racks: {
    carpentry: { tool: 'hammer', role: 'carpenter', max: 2 },
    // кузня: на стойке луки и копья вперемешку (tools - что можно купить), до 4; оба - сторожа (role guard)
    smithy: { tool: 'bow', tools: ['bow', 'spear'], role: 'guard', max: 4 },
    sawmill: { tool: 'saw', role: 'sawyer', max: 1 },
    fishery: { tool: 'net', role: 'fisher', max: 1 },
    field: { tool: 'scythe', role: 'reaper', max: 1 },
    mill: { tool: 'scythe', role: 'reaper', max: 1 },     // коса 2 веры (решение 22:06)
    oakmill: { tool: 'saw', role: 'sawyer', max: 1 },     // пила 2 веры
  },
  // тест руками 3, п.2: рыбак и копейщик - один житель. Копьё (3 веры) покупается на стойке рыбацкого навеса (лачуги), его берёт
  // безработный: днём он ходит по берегу острова и иногда останавливается бить рыбу копьём - улов идёт в склад навеса, как у
  // рыбака с сетью (тот же ритм); ночью - сторож с копьём у ворот, как прежний копейщик (role guard, пост defense-rules.js).
  // На кузне копья больше нет - только лук. false - как было: у навеса сеть (рыбак), копьё на кузне (копейщик)
  fisherSpear: true,
  // тест руками 5, Ж2: у навеса 3 места рыбака-копейщика (crew), копья висят на стойке и покупаются по одному (взял пока: 3).
  // Улов - как раньше, от одного работника навеса (b.worker): остальные копейщики ходят по берегу и ночью стоят у ворот.
  // Было: { tool: 'spear', role: 'guard', max: 1 } - одно копьё на навес
  fisherSpearRack: { tool: 'spear', role: 'guard', max: 3, crew: 3 },
  shoreStand: 9,                       // сколько секунд он стоит на месте у воды и бьёт рыбу, потом идёт к соседнему [проба]
  // производство (правило 19): ритм, сколько разом, склад. Поле - 6 мешков на 95-й секунде, если жнец был на поле с утра
  prod: {
    sawmill: { every: 45, n: 1, store: 3, cargo: 'logs' },   // 27.11: раз в 45 с (было 30)
    fishery: { every: 60, n: 1, store: 4, cargo: 'fish' },   // 27.11: 1 улов в минуту (было 2) - экономика щедрая
    // взял пока: "был на рассвете" = пришёл на поле до 30-й секунды дня (рассвет 0-12 с и дорога от костра)
    field: { at: 95, n: 6, store: 6, cargo: 'sack', dawnBy: 30 },
    // поправка 3.6 [проба]: мельница дола - 6 мешков муки на 80-й секунде, если жнец пришёл до 50-й (путь около 44 с);
    // везёт телега на 6 мешков, гружёная - 0.30 ед./с (тянут медленно, бегом нельзя), пустая - как тачка
    mill: { at: 80, n: 6, store: 6, cargo: 'flour', dawnBy: 50, cartMax: 6, cartSpeed: 0.30 },
    // дубовая лесопилка: дубы толстые - колода раз в 15 с (у лесопилки вязанка раз в 30), склад 3, тачка 3
    // тест руками 5, Ж7 (добавка Лёши 21:35): с духом колода раз в 50 с (было 25): 3 колоды по 6 = 18 очков за день, как
    // поле (6 мешков по 3) и рыбак (5 корзин по 3); было 6 колод = 36 - вдвое больше
    oakmill: { every: 15, n: 1, store: 3, cargo: 'oak', spiritEvery: 50 },   // направление "Дух" (Д23): без тачки
  },
  // тест руками 5, Ж10 (решения Лёши 22:13): FIELD_GROW - поле растёт days суток после посева (стройки) и после каждого
  // сбора, урожай - на 95-й секунде дня сбора, если жнец пришёл к утру: faith веры (мешков по 1 вере). Было: 6 мешков по 3
  // веры каждый день (18 в день); стало: 5 веры раз в 2 дня. В другие дни жнец полет. Мельница дола - как была. on: false - как было
  fieldGrow: { on: true, days: 2, faith: 5 },
  // FIELD_MILL_UP - улучшение поля за cost веры (взял пока: 8, как ферма в Kingdom): плотники s секунд строят мельницу и второе
  // поле рядом; на стойке - вторая коса, жнецов 2 (по одному на поле), сбор - faith с каждого поля, где жнец был с утра
  // (с мельницей 5 + 5 = 10 за сбор). До улучшения мельницы у поля нет. on: false - как было (мельница стоит сразу, одно поле)
  fieldMillUp: { on: true, cost: 20, s: 30 }   /* 27.11 Лёша: как олень раньше (было 8) */,
  // Ж7: потолок дани лесорубов с духом - в грузах на складе (spirit.js пишет в b.store очки дани / цену груза). Дошло до
  // потолка - лесоруб не рубит, пока дух не заберёт дань (раньше сверх spirit-rules SPIRIT.store, 12 и 24 очка, сыпалось на
  // землю у склада - потолка по сути не было). Лесопилка 2 вязанки = 6 очков (было 12), дубовая 2 колоды = 12 (было 24).
  // Остальные постройки - как были (нет в списке). {} - как было
  spiritStop: { sawmill: 2, oakmill: 2 },
  // что можно ставить на площадке какого вида (правило 23а, поправка 3.5)
  // взял пока: на площадке под поле можно поставить и дом (поле больше дома и туда влезает)
  menu: { core: ['house', 'carpentry', 'smithy'], house: ['house'], field: ['field', 'house'], sawmill: ['sawmill'], fishery: ['fishery'],
    // поправка 3.6: дальние земли - поле с валунами (сначала расчистка, потом мельница), роща, луг, корабль
    rye: ['clear', 'mill'], oakmill: ['oakmill'], stand: ['stand'], wreck: ['wreck'] },
  campRefill: 135,                     // 28.11 Лёша: бродяга приходит в лагерь раз в пол суток (135 с из 270), по одному на лагерь, не сразу на все пустые места (правило 12); у лагеря может быть свой срок (camp.refill)
  ringR: 5.0,                          // радиус первого кольца: нанятый, не дошедший до него, ещё "в пути" (поправка 3.6)
  // дальние земли: работа там кончается раньше колокола - так, чтобы бегом (0.70) успеть к воротам до их закрытия (170 с).
  // Запас 4 с [взял пока: по колоколу с 20 ед. бегом выходит 28 с - больше заката, и плотники дола оставались за воротами]
  farHomeMargin: 4,
  // Олений луг [проба]: засидка - и первый свободный лучник охотится на оленей, а не на зайцев. Олень 3 веры, до 3 на лугу,
  // днём отрастает 1 за 75 с; тушу сторож несёт на плечах 0.36 ед./с (не бегом). По колоколу бросает тушу (её утром несут дети)
  deer: { max: 3, start: 3, regrow: 75, aim: 6, carry: 0.36 },
  // Отмель [проба]: корабль разбирают плотники в 3 части по 25 с, только в отлив - с рассвета до 75-й секунды. Не успели до
  // прилива - работа над частью пропадает. Новых плотников после 65-й не посылают (не дойдут). С части падает 4 обломка по
  // 1 вере (собирают дети). После последней части у рыбаков лодка: корзина раз в 40 с вместо 60
  wreck: { parts: 3, tide: 75, sendBy: 65, debris: 4, fishEvery: 40 },
  // ягодник Ягодного мыса (фон, решение 22:06 пункт 8): при 2 домах за день созревает 4 корзины, по одной раз в 25 с;
  // носят дети, корзина 1 вера
  berries: { perDay: 4, every: 25, houses: 2 },
  // охота (правило 22е): зайцев до 4, на старте 2, днём +1 за 45 с; на зайца около 12 с; при себе до 2 веры
  // тест руками 5, Ж3: при себе до 5 (взял пока; было 2) - дальше, как было, с полной сумкой ждёт духа у ворот
  hares: { max: 3, start: 2, regrow: 70,   /* 27.11: было max 4, regrow 45 - экономика щедрая */ aim: 6, bag: 2,   /* 28.11 Лёша: охотник носит максимум 2 очка (было 5) */
    // тест руками 6, Ж1-Ж2: норы по всему острову (econ.js), заяц появляется в свободной норе не ближе apart от других зайцев.
    // Зайцев на острове - не меньше max и по perBow на каждого лучника сверху start; отрастают не реже regrow и так, чтобы на
    // лучника за день (dayS) выходило perDay новых (взял пока: 3 - цель "лучник днём стабильно приносит 2-4 зайца").
    // spread = false - как было (луг и разброс в его радиусе, max и regrow без лучников)
    spread: true, apart: 2.6, perBow: 1, perDay: 2, nearBow: [3.5, 9],   // 27.11 Лёша "экономика щедрая": perDay 3 -> 2, perBow 2 -> 1 (иначе max и regrow выше не действуют)
    trip: 2 },   // 28.11 охота-истукан: после стольких уловов за выход охотник несёт дичь в деревню (HUNT_TOTEM; Лёша: "после 2х уловов")
  // тест руками 5, Ж1: лучник днём ходит сам по себе вокруг частокола снаружи, в near..far от стены вглубь острова
  // (не впритык), на точке стоит stand с и смотрит по сторонам, следующая точка - в step радиан по кругу (у каждого своё
  // направление). Заяц ближе see - идёт на дальность выстрела shoot и стреляет (aim, как было). Свободных точек нет
  // (вода, постройки - S.patrolOk из econ.js) - ближе к стене. on = false - как было: к ближайшему зайцу, без зайцев у ворот
  // home - за сколько секунд до колокола лучники бросают обход и идут к воротам (иначе к ночи не успевают на посты)
  // тест руками 6, Ж1: see 4.5 -> 5.5. Причина "проходит мимо кроликов": зайцы сидели на кольце 6.1 у частокола, а обход идёт
  // в 8-13 от костра - с обхода заяц был дальше 4.5 почти на всём круге (замер: лучник в 5.8-7.1 от зайцев весь день)
  // тест руками 6, Ж1 (вторая часть): lean - заяц ближе lean, к которому никто не идёт, тянет следующую точку обхода к себе
  // (взял пока: 10). Зайцы появляются в нору у лучников - в hares.nearBow от любого лучника (взял пока: 3.5-9)
  patrol: { on: true, near: 3, far: 8, see: 5.5, shoot: 3.0, stand: [2.5, 5.5], step: [0.35, 0.9], apart: 2.2, home: 18, lean: 10 },
  // 27.11 охота (Лёша 14:23: "лучники все охотятся в одной стороне"): с HUNT_BY_GATE лучник днём выходит через свои ворота -
  // те, у которых стоял ночью на посту (S.posts, сторона), - и ходит обход только в секторе за ними: half - полуширина
  // сектора ворот (радиан, не больше половины промежутка между воротами). Лучники одних ворот делят сектор на полосы
  // поровну (по номеру), у каждого своя - расходятся в разные стороны. slack - на сколько за край своей полосы видит и
  // тянется к зайцу (радиан). Зайцы появляются в полосе лучника (spawnHare). Взял пока: half 1.35 (77 градусов), slack 0.3
  hunt: { half: 1.35, slack: 0.3 },
  // тотем (правило 16): шар за 40 с, если молятся трое; меньше - до 0.45 этой скорости; ночью не молятся
  totem: { every: 40, full: 3, low: 0.45 },
  // декор вне счёта (решение Лёши 15:55, расписание дня): женщина на дом, ребёнок на каждый второй дом, не больше 3 и 3
  // тест руками 5, Ж5: perHouse - в каждом доме 2 женщины и 2 ребёнка (было: женщин по дому, до 3; детей по дому на два, до 3).
  // Экономика как была: подбирают упавшее и носят ягоды только kids детей (до 3, по одному на два дома), остальные - декор.
  // cap - не больше 12 каждого вида на остров (взял пока: фигурки дорогие на телефоне). perHouse: null - как было
  decor: { women: 3, kids: 3, perHouse: { woman: 2, kid: 2 }, cap: 12 },
  dayS: 150, duskS: 20, nightS: 100,   // те же сутки, что в siege-rules.js
  roadK: 1.3,                          // во сколько раз дорога длиннее прямой (для оценки "успею ли ходку до колокола")
};
// Ж10: с растущим полем (fieldGrow) мешок поля - 1 вера (вера поля - в fieldYield за сбор). Ревью: одно место вместо особого
// случая в cargoFaithOf. Ставится при загрузке модуля: fieldGrow выключен в RULES - мешок по cargoFaith, как было
if (RULES.fieldGrow && RULES.fieldGrow.on) RULES.cargoValue.sack = 1;

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------- состояние
// o.plots: [{ kind: 'core'|'house'|'field'|'sawmill'|'fishery', land: ключ земли, x, z, rot, rack, store, work }]
// o.tent, o.fire, o.totem, o.totem0: { x, z }; o.camps: [{ key, n, x, z }]; o.meadows: [{ x, z }] - где пасутся зайцы
// o.faith - кошелёк { n } (в игре ctx.faith); o.lands - { ключ: поднята ли }
export function createState(o = {}, R = RULES) {
  const S = {
    t: 0, day: 1, dayT: 0, phase: 'day', ids: 1, seq: 1,
    wallet: o.faith || { n: R.startFaith },
    fire: o.fire || { x: 0, z: 0 }, tent: o.tent || { x: 0, z: -8 }, totem: o.totem || { x: -1, z: 2.4 }, totem0: o.totem0 || o.tent || { x: 0, z: -7 },
    lands: Object.assign({}, o.lands || {}),
    plots: (o.plots || []).map((p, i) => ({ id: i, kind: p.kind, land: p.land || 'village', x: p.x, z: p.z, rot: p.rot || 0, rack: p.rack || null, store: p.store || null, work: p.work || null, dry: true, building: null,
      far: !!p.far, meadow: p.meadow || null, cleared: p.kind !== 'rye', parts: 0 })),   // поправка 3.6: дальняя площадка, луг оленей, расчистка, части корабля
    buildings: [], people: [], queue: [], gates: [], posts: {},   // posts - где сторожа стоят ночью (defense-rules.js)
    camps: (o.camps || []).map((c, i) => ({ id: i, key: c.key, x: c.x, z: c.z, n: c.n, refill: c.refill || 0, fire: c.fire || null, arc: c.arc || null, slots: new Array(c.n).fill(null), wait: new Array(c.n).fill(0), filled: false })),
    meadows: o.meadows || [], hares: [], hareT: 0, haresOn: false,
    // поправка 3.6: олени луга, ягодник мыса, лодка рыбакам с корабля; ground - упавшее (в игре - список правил ночи)
    deer: [], deerT: 0, deerOn: false, berry: o.berry ? { x: o.berry.x, z: o.berry.z, ripe: 0, today: 0, t: 0 } : null, boat: false, ground: [], drops: [],
    events: [], rnd: rng(o.seed || 7),
  };
  const tent = addBuilding(S, 'tent', null, S.tent.x, S.tent.z, 0); tent.state = 'done';
  // старт духа (тест руками 2, пункт 12, решение Лёши 12:45): o.startPeople = 0 и стартовый лагерь в o.camps (key 'start',
  // земля o.lands.start) - на старте двое бродяг у палатки, их нанимают двумя очками. Без опции - как было: 2 крестьянина
  const n0 = o.startPeople !== undefined ? o.startPeople : R.startPeople;
  for (let i = 0; i < n0; i++) addPerson(S, 'peasant', S.tent.x + (i - 0.5) * 0.6, S.tent.z + 0.8, { home: tent.id });
  for (const k in S.lands) if (S.lands[k]) setLand(S, k, true, R);
  // тест руками 3, пункт 15: бродяги стартового лагеря уже в S.people - игра рисует их по списку (econ.js figure), а событие
  // 'tramp' рисовало их второй раз: у костра стояли 4 фигурки, две лишние не нанимались. Событий о стартовых не оставляем
  S.events = S.events.filter((e) => e.type !== 'tramp');
  return S;
}
function addBuilding(S, type, plot, x, z, rot) {
  const b = { id: S.ids++, type, plot, x, z, rot, state: 'queued', job: null, rack: null, worker: null, store: 0, prodT: 0, cart: null, dawnOk: false, harvested: false, upgrading: false, storePos: null, rackPos: null, workPos: null,
    far: plot !== null && !!(S.plots[plot] && S.plots[plot].far) };
  S.buildings.push(b); return b;
}
function addPerson(S, kind, x, z, extra = {}) {
  const p = { id: S.ids++, kind, decor: null, role: null, tool: null, home: null, work: null, camp: -1, slot: -1, x, z, task: null, goal: null, arrived: true, seq: 0, bag: 0, ...extra };
  S.people.push(p); return p;
}
export const byId = (S, id) => S.people.find((p) => p.id === id) || null;
export const building = (S, id) => S.buildings.find((b) => b.id === id) || null;
const night = (S) => S.phase !== 'day';

// ---------------------------------------------------------------- счёт
// жители в счёте - крестьяне (безработные и с ролью); бродяги и декор не считаются
export const residents = (S) => S.people.filter((p) => p.kind === 'peasant').length;
export const capOf = (b, R = RULES) => (b.state !== 'done' ? 0 : b.type === 'tent' ? R.cap.tent : b.type === 'house' ? R.cap.house : 0);
export const capacity = (S, R = RULES) => S.buildings.reduce((s, b) => s + capOf(b, R), 0);
export const freeBeds = (S, R = RULES) => capacity(S, R) - residents(S);
export const unemployed = (S) => S.people.filter((p) => p.kind === 'peasant' && !p.role);
export const houses = (S) => S.buildings.filter((b) => b.state === 'done' && b.type === 'house').length;
const homeFor = (S, R) => S.buildings.find((b) => capOf(b, R) > S.people.filter((p) => p.kind === 'peasant' && p.home === b.id).length) || null;

// ---------------------------------------------------------------- земли и площадки
// земля поднята (или снова в море): площадки на ней доступны, лагерь бродяг заселяется
export function setLand(S, key, up, R = RULES) {
  S.lands[key] = !!up;
  for (const c of S.camps) if (c.key === key && up && !c.filled) { c.filled = true; for (let i = 0; i < c.n; i++) spawnTramp(S, c, i); }
  if (key === 'village' && up && !S.haresOn) { S.haresOn = true; for (let i = 0; i < R.hares.start; i++) spawnHare(S, R); }
}
// суша под площадкой (картинка проверяет высоту земли): площадка у воды не строится
export function setDry(S, plotId, dry) { const p = S.plots[plotId]; if (p) p.dry = !!dry; }
export const plotOpen = (S, plotId) => { const p = S.plots[plotId]; return !!p && !!S.lands[p.land] && p.dry && p.building === null; };
// сколько зданий этого вида уже стоит или строится (плотницкая и кузня - по одной)
const countOf = (S, type) => S.buildings.filter((b) => b.type === type).length;
// что можно поставить на площадке: [{ type, cost, ok, why }]; why - 'nofaith', 'max', 'closed'
export function menu(S, plotId, R = RULES) {
  const p = S.plots[plotId]; if (!p) return [];
  return (R.menu[p.kind] || []).map((type) => { const why = canOrder(S, plotId, type, R); return { type, cost: costOf(S, type, R), ok: why === 'ok', why }; });
}
export function canOrder(S, plotId, type, R = RULES) {
  const p = S.plots[plotId], B = R.build[type];
  if (!p || !B || !(R.menu[p.kind] || []).includes(type)) return 'no';
  if (!plotOpen(S, plotId)) return 'closed';
  if (B.max && countOf(S, type) >= B.max) return 'max';
  // поправка 3.6: расчистка - одна на поле; мельница - только на расчищенном; корабль - пока есть что разбирать
  if (type === 'clear' && (p.cleared || plotJob(S, plotId))) return 'max';
  if (type === 'mill' && !p.cleared) return 'stones';
  if (type === 'wreck' && (p.parts >= R.wreck.parts || plotJob(S, plotId))) return 'max';
  if (S.wallet.n < costOf(S, type, R)) return 'nofaith';
  return 'ok';
}
// цена постройки: первый дом дешевле (27.11 - онбординг остаётся проходимым), остальное - build[type].cost
export const costOf = (S, type, R = RULES) => { const B = R.build[type]; return B && B.first != null && countOf(S, type) === 0 ? B.first : B ? B.cost : 0; };
// работа без здания на площадке (расчистка, разбор корабля), если она в очереди
export const plotJob = (S, plotId) => S.queue.find((j) => j.plot === plotId && !j.b) || null;
// работа на площадке без здания: плотники стоят у середины площадки (расчистка) или у места работы (корабль)
function plotWork(S, plotId, kind, R) {
  const p = S.plots[plotId], at = kind === 'wreck' && p.work ? p.work : { x: p.x, z: p.z };
  const j = { id: S.ids++, b: null, key: kind + plotId, kind, plot: plotId, at, face: { x: p.x, z: p.z }, work: 0, need: R.build[kind].s, peasants: false, builders: [] };
  S.queue.push(j); S.events.push({ type: 'workOrder', key: j.key, plot: plotId });
  return j;
}
// нажатие в меню площадки: плата сразу, работа встаёт в очередь (правило 23). Возвращает 'ok' или причину отказа
export function order(S, plotId, type, R = RULES) {
  const why = canOrder(S, plotId, type, R); if (why !== 'ok') return why;
  const p = S.plots[plotId], B = R.build[type];
  S.wallet.n -= costOf(S, type, R);
  if (type === 'clear' || type === 'wreck') { plotWork(S, plotId, type, R); S.events.push({ type: 'order', plot: plotId, work: type }); return 'ok'; }
  const b = addBuilding(S, type, plotId, p.x, p.z, p.rot); p.building = b.id;
  // места у здания: стойка, склад, где работает работник. Если раскладка не дала - рядом с серединой площадки
  b.rackPos = p.rack || { x: p.x + 0.9, z: p.z }; b.storePos = p.store || { x: p.x - 0.9, z: p.z }; b.workPos = p.work || { x: p.x, z: p.z + 0.6 };
  b.job = { id: S.ids++, b: b.id, at: null, kind: 'build', work: 0, need: B.s, peasants: !!B.peasants, builders: [] }; S.queue.push(b.job);
  S.events.push({ type: 'order', b: b.id, plot: plotId });
  return 'ok';
}
// палатка -> дом: плотник, 2 веры, 15 с (правило 8, поправка 3.5). Пока улучшают, палатка служит как палатка
export function upgradeTent(S, R = RULES) {
  const t = S.buildings.find((b) => b.type === 'tent');
  if (!t || t.upgrading) return 'no';
  if (S.wallet.n < R.build.upgrade.cost) return 'nofaith';
  S.wallet.n -= R.build.upgrade.cost; t.upgrading = true;
  t.job = { id: S.ids++, b: t.id, at: null, kind: 'upgrade', work: 0, need: R.build.upgrade.s, peasants: false, builders: [] }; S.queue.push(t.job);
  S.events.push({ type: 'order', b: t.id, upgrade: true });
  return 'ok';
}

// ---------------------------------------------------------------- найм и инструменты
// нажатие на бродягу (правило 12): 1 вера, если есть место в доме; нет места - отказ, вера не списывается
export function hire(S, id, R = RULES) {
  const p = byId(S, id); if (!p || p.kind !== 'tramp') return 'no';
  if (freeBeds(S, R) <= 0) return 'nobed';
  if (S.wallet.n < R.hireCost) return 'nofaith';
  S.wallet.n -= R.hireCost;
  const c = S.camps[p.camp]; if (c && p.slot >= 0) { c.slots[p.slot] = null; c.wait[p.slot] = 0; }   // Ж7: бродяга сверх мест (slot -1) места не держит
  p.kind = 'peasant'; p.camp = -1; p.slot = -1; p.home = homeFor(S, R).id; p.task = null;
  p.newHire = true;   // поправка 3.6: пока не дошёл до кольца - "в пути"; пойман чудиком за воротами - снова бродяга (nightHit)
  S.events.push({ type: 'hired', p: p.id });
  // решение 17:00: нанятый сразу идёт за висящим на стойке инструментом, иначе к костру
  const b = S.buildings.find((q) => freeTools(q) > 0);
  // Ж2 (тест руками 7): нанятый после колокола ждёт утра у лагеря нанятым (hiredWait); идти ли за стены сразу (ворота рядом
  // и путь безопасен) - решает картинка (econ.js nightHireCheck -> hireGo), правила не знают, где чудики. NIGHT_HIRE = false - как было
  if (NIGHT_HIRE && night(S)) { p.waitDawn = { x: p.x, z: p.z }; plan(S, p, R); return 'ok'; }
  if (b && !night(S)) reserveTool(S, p, b, R); else plan(S, p, R);
  return 'ok';
}
export const NIGHT_HIRE = true;
// нанятый ночью идёт за стены (картинка проверила: ворота открыты и рядом, на пути нет чудиков)
export function hireGo(S, id, R = RULES) { const p = byId(S, id); if (!p || !p.waitDawn) return false; p.waitDawn = null; p.task = null; plan(S, p, R); return true; }
const freeTools = (b) => (b.rack ? b.rack.n - b.rack.reserved : 0);
// тест руками 6, Ж5: за инструментом безработный бежит (FETCH_RUN, бег с ролью roleRun), а не идёт шагом - выглядело как
// "стоят и не идут". Бронь и выбор ближайшего - сразу при появлении инструмента (buyTool -> assignTools, замер в браузере:
// дело "fetch" и шаг к стойке в тот же кадр). FETCH_RUN = false - шагом, как было
export const FETCH_RUN = true;
function reserveTool(S, p, b, R) { b.rack.reserved++; leaveJob(S, p); go(S, p, 'fetch', b.rackPos, FETCH_RUN ? Math.max(R.speed, R.roleRun) : R.speed, { b: b.id }); }
// нажатие на стойку (правило 22в): -2 веры, инструмент появляется на стойке; его берёт ближайший безработный
// tool - что купить (на стойке кузни выбор: лук или копьё); не задан - первый инструмент стойки
export const toolCost = (tool, R = RULES) => (R.toolCosts && R.toolCosts[tool] !== undefined ? R.toolCosts[tool] : R.toolCost);
export const rackTools = (b) => (b && b.rack ? b.rack.tools || [b.rack.tool] : []);
// Ж2: сколько жителей числятся у постройки (места рыбака-копейщика у навеса)
export const crewOf = (S, b) => S.people.filter((p) => p.kind === 'peasant' && p.work === b.id).length;
// житель уходит с места: если он был работником постройки - работником становится следующий из её жителей (Ж2)
function freeWork(S, p) {
  if (p.work === null) return; const b = building(S, p.work); if (!b || b.worker !== p.id) return;
  const nx = S.people.find((q) => q !== p && q.kind === 'peasant' && q.work === b.id); b.worker = nx ? nx.id : null;
}
export function canBuy(S, bId, tool, R = RULES) {
  const b = building(S, bId); if (!b || b.state !== 'done' || !b.rack) return 'no';
  tool = tool || b.rack.tool; if (!rackTools(b).includes(tool)) return 'no';
  if (b.rack.n >= b.rack.max) return 'full';
  if (b.rack.crew) { if (crewOf(S, b) + b.rack.n >= b.rack.crew) return 'full'; }   // Ж2: все места у постройки заняты или ждут копья
  else if (b.rack.max === 1 && b.worker !== null) return 'taken';   // у постройки уже есть работник
  if (S.wallet.n < toolCost(tool, R)) return 'nofaith';
  return 'ok';
}
export function buyTool(S, bId, tool, R = RULES) {
  if (tool && typeof tool === 'object') { R = tool; tool = undefined; }   // старый вызов buyTool(S, id, R)
  const why = canBuy(S, bId, tool, R); if (why !== 'ok') return why;
  const b = building(S, bId); tool = tool || b.rack.tool;
  S.wallet.n -= toolCost(tool, R); b.rack.n++; b.rack.items.push(tool);
  S.events.push({ type: 'toolBought', b: b.id, tool });
  // пункт 6 теста: купленный инструмент сразу берёт ближайший безработный (а не на следующем шаге дня)
  assignTools(S, R);
  return 'ok';
}
// безработный дошёл до стойки: берёт инструмент и получает роль
function takeTool(S, p, R) {
  const b = building(S, p.task.b); b.rack.reserved = Math.max(0, b.rack.reserved - 1); if (b.rack.n <= 0) { p.task = null; return; }
  b.rack.n--; p.role = b.rack.role; p.tool = b.rack.items.shift() || b.rack.tool;
  if (b.rack.max === 1) { p.work = b.id; b.worker = p.id; }   // работник своей постройки
  else if (b.rack.crew) { p.work = b.id; if (b.worker === null) b.worker = p.id; }   // Ж2: место у навеса; первый - работник (улов)
  S.events.push({ type: 'role', p: p.id, b: b.id, role: p.role });
  p.task = null; plan(S, p, R);
}

// ---------------------------------------------------------------- дела и цели
// задать дело и цель. Картинка видит смену по p.seq и ведёт жителя туда
function go(S, p, type, at, speed, extra = {}) {
  if (!extra.fixed) speed = paceOf(S, p, type, speed);   // fixed - своя скорость груза (телега, туша): бегом нельзя
  // тест руками 4, п.1: ночью (закат и ночь) к стенам и воротам - бегом, как по колоколу. Работа без здания (extra.b нет) -
  // ворота и участки частокола (siege.js orderWork); здания в городе ночью строят шагом, как раньше. RULES.nightRunWalls = false - как было
  if (RULES.nightRunWalls && type === 'build' && extra.b == null && night(S) && S.queue.some((j) => j.id === extra.j && j.kind === 'gate')) speed = Math.max(speed, RULES.runSpeed);
  p.task = { type, ...extra }; p.goal = { x: at.x, z: at.z, speed }; p.arrived = false; p.seq = S.seq++;
}
// скорость по делу: житель с ролью днём бежит (с тачкой - лёгкий бег); ночью и у прочих - как задано
export function paceOf(S, p, type, speed, R = RULES) {
  if (p.kind !== 'peasant' || !p.role || night(S) || speed >= R.runSpeed || type === 'fire' || type === 'rest') return speed;   // отдыхать идут шагом
  return type === 'cartOut' || type === 'cartBack' ? R.cartRun : R.roleRun;
}
const stay = (S, p, type, extra = {}) => { p.task = { type, ...extra }; p.goal = { x: p.x, z: p.z, speed: 0 }; p.arrived = true; p.seq = S.seq++; };
function leaveJob(S, p) {
  if (!p.task) return;
  if (p.task.type === 'build') { const j = S.queue.find((q) => q.id === p.task.j); if (j) j.builders = j.builders.filter((i) => i !== p.id); }
  if (p.task.type === 'gather' && p.task.g) p.task.g.by = 0;
  if (p.task.type === 'fetch') { const b = building(S, p.task.b); if (b && b.rack) b.rack.reserved = Math.max(0, b.rack.reserved - 1); }
  if (p.task.type === 'hunt' && p.task.hare) p.task.hare.by = 0;
  if (p.task.type === 'loot' && p.task.drop) p.task.drop.by = 0;   // позвали на пост: очко зайца лежит до утра
  if (p.task.type === 'haul') dropCarry(S, p);   // сторожа позвали на пост с тушей на плечах - туша остаётся на земле
}
const fireOn = (S) => !!S.lands.village;
const idleAt = (S) => (fireOn(S) ? S.fire : S.tent);   // до подъёма долины костра нет: ждут у палатки
const prayAt = (S) => (fireOn(S) ? S.totem : S.totem0);
// 28.11 охота-истукан (Лёша 28.11 09:32): "охотники после 2х уловов бегут с дичью в руках в деревню. Если у них есть очки, то они
// их оставляют истукану (где их можно собрать). Это не исключает правила, что очки можно собрать лично. И все очки, что будут
// приноситься в лагерь, пускай собираются над истуканом". С духом (S.spirit):
// - охотник считает уловы за выход (p.game - зайцы в руках, отдельно от очков в сумке p.bag: дух может забрать очки лично, а
//   зайцы остаются в руках). Набрал hares.trip - бежит (дело 'idol') к истукану деревни: большой тотем у костра (LAY.totem,
//   S.totem), пока долина не поднята - малый у палатки (totem0), как молитва (prayAt). У истукана очки сумки - дань в стопку
//   над истуканом (событие 'tribute', источник 'fire' в spirit.js, который с этим флагом стоит у истукана), дичь сдана
//   (событие 'gameIn'; пользы, кроме очков, у дичи нет - как было), и снова на обход в свою полосу (hunterPlan);
// - всё, что носят "в лагерь" (дети - упавшее и ягоды, туша оленя), несут к истукану, а не к костру (campDrop).
// Ночью и по колоколу - как было: к посту, дичь и сумка остаются при охотнике. Без духа - как было (сумку несут к костру).
// HUNT_TOTEM = false - как было
export const HUNT_TOTEM = true;
export const campDrop = (S) => (HUNT_TOTEM && S.spirit ? prayAt(S) : S.fire);
const tripOf = (R) => R.hares.trip || R.hares.bag;
// куда бежать по колоколу: работники и крестьяне - к костру; сторож - на свой пост (defense-rules.js: ворота, башня, костёр),
// поста нет - к ближайшим воротам; декор - в дом
function shelter(S, p, R) {
  if (p.kind === 'decor') { const h = building(S, p.home); go(S, p, 'home', h || idleAt(S), R.runSpeed); return; }
  const q = p.role === 'guard' && p.tool && S.posts[p.id];
  if (q) { go(S, p, 'post', q, R.runSpeed, { post: q.kind }); return; }
  if (p.role === 'guard' && S.gates.length) { let g = S.gates[0]; for (const q of S.gates) if (dist(q, p) < dist(g, p)) g = q; go(S, p, 'gate', g, R.runSpeed); return; }
  go(S, p, 'shelter', idleAt(S), R.runSpeed);
}
// что делать свободному жителю сейчас (вызывается, когда дела нет)
function plan(S, p, R) {
  if (p.kind === 'tramp') { const c = S.camps[p.camp]; go(S, p, 'camp', c || p, R.speed); return; }
  if (p.waitDawn && night(S)) { go(S, p, 'hiredWait', p.waitDawn, R.speed); return; }   // Ж2 (7): нанят ночью - ждёт утра у лагеря
  if (night(S)) { shelter(S, p, R); return; }
  if (p.kind === 'decor') { const h = building(S, p.home); go(S, p, 'decor', h || idleAt(S), R.speed); return; }
  if (p.role && p.work !== null) { workerPlan(S, p, R); return; }
  if (p.role === 'guard') { if (isSpear(p)) spearPlan(S, p, R); else hunterPlan(S, p, R); return; }
  // свободный плотник (пункт 15 теста руками): не стучит по прилавку, а отдыхает - через одного у плотницкой (стоит) и у костра (сидит)
  if (p.role === 'carpenter') { const c = S.buildings.find((b) => b.type === 'carpentry' && b.state === 'done'); if (c && p.id % 2 === 0) go(S, p, 'rest', c.workPos, R.speed, { b: c.id }); else go(S, p, 'fire', idleAt(S), R.speed); return; }
  // безработный: часть молится у тотема (сколько нужно для полной скорости), остальные - у костра (решение 16:56)
  const praying = S.people.filter((q) => q !== p && q.task && q.task.type === 'pray').length;
  if (praying < R.totem.full) go(S, p, 'pray', prayAt(S), R.speed); else go(S, p, 'fire', idleAt(S), R.speed);
}
// работник постройки: брошенная тачка, иначе - к постройке
function workerPlan(S, p, R) {
  const b = building(S, p.work); if (!b) { p.role = null; p.work = null; plan(S, p, R); return; }
  if (b.cart && b.cart.state === 'dropped') { go(S, p, 'cartPick', b.cart, R.speed, { b: b.id }); return; }
  if (b.far && farLate(S, b.workPos, R)) { go(S, p, 'fire', idleAt(S), R.runSpeed); return; }   // дальняя постройка: пора домой, к воротам
  if (isShoreFisher(S, p, R)) { shorePlan(S, p, b, R); return; }   // рыбак-копейщик: по берегу (тест руками 3, п.2)
  go(S, p, 'work', b.workPos, R.speed, { b: b.id });
}
// копейщик днём не охотится (в Kingdom охотятся лучники): стоит у ворот внутри и смотрит в поле, ворот нет - у костра
export const isSpear = (p) => p && p.tool === 'spear';
// стоять у ворот и смотреть в поле: ворота по номеру жителя, ворот нет - у костра (ревью: было 4 одинаковые строки)
function watchGate(S, p, R) {
  const hg = HUNT_BY_GATE && p.tool === 'bow' && p.role === 'guard' ? huntGateOf(S, p) : null;   // 27.11 охота: лучник ждёт у своих ворот
  const g = hg || (S.gates.length ? S.gates[p.id % S.gates.length] : idleAt(S)); go(S, p, 'watch', g, R.speed);
}
// 27.11 охота: днём лучник выходит через свои ворота и охотится в своей полосе сектора за ними (RULES.hunt).
// HUNT_BY_GATE = false - как было: обход по всему кругу от того места, где лучник стоит
export const HUNT_BY_GATE = true;
const bowHunter = (p) => p.kind === 'peasant' && p.role === 'guard' && p.tool === 'bow';
// S.huntGates - настоящие ворота (калитки глухой стены не в счёт): [{ side, x, z }], ставит econ.js. Ворота лучника -
// сторона его ночного поста (S.posts); днём держатся те, что были ночью (посты на следующую ночь считаются с полудня и
// обход не перескакивают). Поста не было (лук купили днём) - ворота, к которым приписано меньше лучников
export function huntGateOf(S, p) {
  const G = S.huntGates || []; if (!HUNT_BY_GATE || !G.length) return null;
  const has = (s) => G.find((g) => g.side === s), q = S.posts[p.id];
  if (q && q.side >= 0 && has(q.side) && (night(S) || p.huntGate === undefined || !has(p.huntGate))) p.huntGate = q.side;
  if (p.huntGate === undefined || !has(p.huntGate)) {
    const n = (s) => S.people.filter((o) => o !== p && bowHunter(o) && o.huntGate === s).length;
    let g = G[0]; for (const o of G) if (n(o.side) < n(g.side)) g = o; p.huntGate = g.side;
  }
  return has(p.huntGate);
}
// полоса лучника: сектор ворот (их угол +-half) делится поровну между лучниками этих ворот, кто сейчас не на башне и не
// в походе; по номеру жителя. c - середина полосы, w - её полуширина, a и half - угол и полуширина сектора ворот
export function huntLane(S, p, R = RULES) {
  const g = huntGateOf(S, p); if (!g) return null;
  const a = Math.atan2(g.z - S.fire.z, g.x - S.fire.x), half = Math.min(R.hunt.half, Math.PI / S.huntGates.length);
  const ms = S.people.filter((o) => o === p || (bowHunter(o) && o.huntGate === g.side && !(o.task && (o.task.type === 'post' || o.task.type === 'raid')))).sort((x, y) => x.id - y.id);
  const n = ms.length, k = ms.indexOf(p), w = (2 * half) / n;
  return { gate: g, a, half, c: a - half + w * (k + 0.5), w: w / 2 };
}
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
export const inLane = (S, L, q, extra = 0) => Math.abs(angDiff(Math.atan2(q.z - S.fire.z, q.x - S.fire.x), L.c)) <= L.w + extra;
function spearPlan(S, p, R) { watchGate(S, p, R); }
// тест руками 6, Ж4 (решение Лёши 09:24): вера охотника остаётся в сумке, её забирает дух подходом (см. hunterPlan).
// Доставку к алтарю (первый вариант Ж4) не делали; false - как было: с полной сумкой ждёт духа у ворот
export const BAG_KEEP = true;
// сторож днём охотится (правило 22е): ближайший свободный заяц; полна сумка или зайцев нет - несёт веру к костру
function hunterPlan(S, p, R) {
  // 28.11 охота-истукан: два улова за выход - с дичью в руках бегом (дело с ролью днём - roleRun) к истукану деревни
  if (HUNT_TOTEM && S.spirit && (p.game || 0) >= tripOf(R)) { go(S, p, 'idol', campDrop(S), R.speed); return; }
  // поправка 3.6: засидка на лугу - первый свободный лучник идёт за оленем (один охотник на оленей за раз), туша - на плечах
  // (с BAG_KEEP сумка почти никогда не пустая - за оленем идёт и с верой в сумке)
  if ((BAG_KEEP && S.spirit ? p.bag < R.hares.bag : p.bag === 0) && deerHunter(S, p)) { const fd = S.deer.filter((d) => !d.by); let d = fd[0]; for (const q of fd) if (dist(q, p) < dist(d, p)) d = q; d.by = p.id; go(S, p, 'hunt', d, R.speed, { hare: d, aim: -1, deer: true }); return; }
  // брошенное очко зайца (колокол застал охотника по пути) - сначала подобрать
  { const fd = S.drops.filter((d) => !d.by); if (fd.length && p.bag < R.hares.bag) { let d = fd[0]; for (const q of fd) if (dist(q, p) < dist(d, p)) d = q; d.by = p.id; go(S, p, 'loot', d, R.speed, { drop: d }); return; } }
  const free = S.hares.filter((h) => !h.by);
  // направление "Дух" (Д23): с полной сумкой охотник ждёт у ворот, дух забирает сам
  // Ж1: с обходом неполная сумка не держит у ворот - лучник ходит дальше, дух заберёт дань у него (полная - ждёт, как было)
  // тест руками 6, Ж3/Ж4 (решение Лёши 09:24, BAG_KEEP): как в Kingdom - вера в сумке (до hares.bag), охотник ходит в обход
  // дальше и у ворот с сумкой не ждёт; дух забирает сумку, подойдя на takeR (spirit.js, источник 'h'). Полная сумка - обход
  // без выстрелов, пока дух не заберёт (взял пока). Ночью сумка при охотнике. BAG_KEEP = false - как было (ждёт у ворот)
  const keep = BAG_KEEP && S.spirit && R.patrol && R.patrol.on;
  if (!keep && S.spirit && (p.bag >= R.hares.bag || (p.bag > 0 && !free.length && !(R.patrol && R.patrol.on && fireOn(S) && !patrolLate(S, R))))) { watchGate(S, p, R); return; }
  if (!S.spirit && (p.bag >= R.hares.bag || (p.bag > 0 && !free.length))) { go(S, p, 'deposit', S.fire, R.speed); return; }   // с духом к костру не носят (Д23)
  if (R.patrol && R.patrol.on && fireOn(S) && !patrolLate(S, R)) { if (p.bag >= R.hares.bag || !shootHare(S, p, R)) patrolGo(S, p, R); return; }   // Ж1: обход и выстрел издали; полная сумка - не стреляет
  if (R.patrol && R.patrol.on && patrolLate(S, R)) { watchGate(S, p, R); return; }   // ревью: под вечер с обходом за зайцем не идёт - сразу к воротам
  if (free.length && fireOn(S)) { let h = free[0]; for (const q of free) if (dist(q, p) < dist(h, p)) h = q; h.by = p.id; go(S, p, 'hunt', h, R.speed, { hare: h, aim: -1 }); return; }
  // зайцев нет: стоит у ворот и смотрит в поле (или у костра, если ворот нет)
  watchGate(S, p, R);
}

// Ж1 (тест руками 5): заяц в поле зрения - встать на дальность выстрела (или стоять, если ближе) и целиться
function shootHare(S, p, R) {
  const P = R.patrol, L = HUNT_BY_GATE && !p.laneOff ? huntLane(S, p, R) : null; let h = null;   // 27.11 охота: только заяц своей полосы (laneOff - за воротами нет суши)
  for (const q of S.hares) if (!q.by && dist(q, p) <= P.see && (!L || inLane(S, L, q, R.hunt.slack)) && (!h || dist(q, p) < dist(h, p))) h = q;
  if (!h) return false;
  const d = dist(h, p), k = d > P.shoot ? (d - P.shoot * 0.9) / d : 0, at = { x: p.x + (h.x - p.x) * k, z: p.z + (h.z - p.z) * k };
  h.by = p.id; go(S, p, 'hunt', at, R.speed, { hare: h, aim: -1, shoot: true }); return true;
}
// следующая точка обхода: по кругу от своего угла в свою сторону, near..far от частокола; не у чужой точки обхода
function patrolGo(S, p, R) {
  const P = R.patrol, f = S.fire, ok = S.patrolOk || (() => true);
  if (p.patrolDir === undefined) p.patrolDir = p.id % 2 ? 1 : -1;
  const a0 = Math.atan2(p.z - f.z, p.x - f.x), mates = S.people.filter((q) => q !== p && q.task && q.task.type === 'patrol' && q.goal);
  const taken = [...mates.map((q) => q.goal), ...mates.map((q) => ({ x: q.x, z: q.z }))];   // ни у чужой цели, ни рядом с другим лучником
  // рядом другой лучник - идёт в другую сторону, а не следом (прогон в игре: двое шли бок о бок по кругу)
  const buddy = mates.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < 3); if (buddy && buddy.patrolDir === p.patrolDir) p.patrolDir = -p.patrolDir;
  const R0 = R.ringR, rnd = (a, b) => a + (b - a) * S.rnd();
  let at = null;
  // 27.11 охота: своя полоса за своими воротами (HUNT_BY_GATE)
  const L = HUNT_BY_GATE ? huntLane(S, p, R) : null;
  if (L) { if (laneGo(S, p, R, L, f, ok, taken, R0, rnd, a0, buddy)) { p.laneOff = false; return; } p.laneOff = true; }   // в секторе своих ворот нет поднятой суши - обход как было
  // Ж1 (тест руками 6): следующая точка обхода - к свободному зайцу в lean от лучника, если к нему не идёт другой лучник:
  // встаёт в see * 0.7 от зайца, по пути patrolStep видит его и стреляет. Замер до правки: один лучник за день 3-5 зайцев,
  // второй 0-1 - обход шёл кругом в 5-10 от зайцев, а see 5.5. lean = 0 - как было (точки только по кругу)
  if (P.lean && p.bag < R.hares.bag) {   // полная сумка - не стреляет, к зайцам не тянется
    let h = null;
    for (const q of S.hares) if (!q.by && dist(q, p) <= P.lean && !taken.some((g) => dist(g, q) < P.see) && (!h || dist(q, p) < dist(h, p))) h = q;
    if (h) { const d = dist(h, p), k = d > P.see * 0.7 ? (d - P.see * 0.7) / d : 0, x = p.x + (h.x - p.x) * k, z = p.z + (h.z - p.z) * k; if (ok(x, z) || k === 0) at = { x, z }; }
  }
  for (let k = 0; k < 24 && !at; k++) {
    const close = k >= 12, a = a0 + p.patrolDir * rnd(P.step[0], P.step[1]) * (k % 6 === 5 ? -1 : 1), r = R0 + (close ? rnd(1.2, P.near) : rnd(P.near, P.far));
    const x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
    if (!ok(x, z) || taken.some((g) => Math.hypot(g.x - x, g.z - z) < P.apart)) continue;
    at = { x, z };
  }
  if (!at) { watchGate(S, p, R); return; }
  if (!buddy && S.rnd() < 0.15) p.patrolDir = -p.patrolDir;   // иногда поворачивает назад - не ходит строем по кругу
  go(S, p, 'patrol', at, R.speed, { stand: 0, wait: rnd(P.stand[0], P.stand[1]), fixed: true });   // обход - шагом (fixed: не бегом, как с ролью)
}
// 27.11 охота: точка обхода в своей полосе. Заяц своей полосы в lean - к нему (как lean ниже). Иначе шаг по кругу от
// своего угла в свою сторону; вышел за край полосы (или ещё у ворот, вне её) - точка в полосе наугад и разворот.
// Попытки 0-11 - near..far от стены, 12-17 - ближе к стене, 18-23 - во всём секторе ворот. Нет там поднятой суши (земля за
// воротами не поднята) - false, patrolGo ведёт обход как было (иначе лучник весь день стоял бы у ворот)
function laneGo(S, p, R, L, f, ok, taken, R0, rnd, a0, buddy) {
  const P = R.patrol; let at = null;
  if (P.lean && p.bag < R.hares.bag) {
    let h = null;
    for (const q of S.hares) if (!q.by && dist(q, p) <= P.lean && inLane(S, L, q, R.hunt.slack) && !taken.some((g) => dist(g, q) < P.see) && (!h || dist(q, p) < dist(h, p))) h = q;
    if (h) { const d = dist(h, p), k = d > P.see * 0.7 ? (d - P.see * 0.7) / d : 0, x = p.x + (h.x - p.x) * k, z = p.z + (h.z - p.z) * k; if (ok(x, z) || k === 0) at = { x, z }; }
  }
  const inA = (a) => Math.abs(angDiff(a, L.c)) <= L.w;
  for (let k = 0; k < 24 && !at; k++) {
    let a;
    if (k < 18) { a = a0 + p.patrolDir * rnd(P.step[0], P.step[1]); if (!inA(a0) || !inA(a)) { a = L.c + rnd(-L.w, L.w); if (inA(a0)) p.patrolDir = -p.patrolDir; } }
    else a = L.a + rnd(-L.half, L.half);
    const r = R0 + (k >= 12 && k < 18 ? rnd(1.2, P.near) : rnd(P.near, P.far)), x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
    if (!ok(x, z) || taken.some((g) => Math.hypot(g.x - x, g.z - z) < P.apart)) continue;
    at = { x, z };
  }
  if (!at) return false;
  if (!buddy && S.rnd() < 0.15) p.patrolDir = -p.patrolDir;
  go(S, p, 'patrol', at, R.speed, { stand: 0, wait: rnd(P.stand[0], P.stand[1]), fixed: true });
  return true;
}
const patrolLate = (S, R) => S.dayT > R.dayS - R.patrol.home;
function patrolStep(S, dt, R) {
  if (!R.patrol || !R.patrol.on || night(S)) return;
  const late = patrolLate(S, R);
  for (const p of S.people) {
    if (!p.task || p.task.type !== 'patrol' || p.role !== 'guard') continue;
    if (late) { p.task = null; plan(S, p, R); continue; }   // под вечер - к воротам
    if (p.bag < R.hares.bag && shootHare(S, p, R)) continue;
    if (!p.arrived) continue;
    p.task.stand += dt; if (p.task.stand >= p.task.wait) { p.task = null; plan(S, p, R); }
  }
}

// идёт ли этот сторож за оленем: засидка стоит, свободный олень есть, лук, и никто другой оленя не гонит и тушу не несёт
function deerHunter(S, p) {
  if (!S.deerOn || p.tool !== 'bow' || !S.deer.some((d) => !d.by) || (S.deerMeadow && farLate(S, S.deerMeadow, RULES))) return false;
  return !S.people.some((q) => q !== p && q.task && ((q.task.type === 'hunt' && q.task.deer) || q.task.type === 'haul'));
}

// пора ли уходить с дальней земли (поправка 3.6): до закрытия ворот осталось меньше, чем бежать от точки at до костра
export const farLate = (S, at, R = RULES) => S.dayT > R.dayS + R.duskS - (dist(at, S.fire) * R.roadK / R.runSpeed + R.farHomeMargin);
const farJob = (S, j) => { const pl = j.plot !== undefined ? S.plots[j.plot] : j.b ? S.plots[(building(S, j.b) || {}).plot] : null; return !!(pl && pl.far); };

// ---------------------------------------------------------------- дошёл
export function arrive(S, id, R = RULES) {
  const p = byId(S, id); if (!p || !p.task) return;
  p.arrived = true;
  if (p.goal) { p.x = p.goal.x; p.z = p.goal.z; }
  const t = p.task.type;
  if (t === 'fetch') takeTool(S, p, R);
  else if (t === 'work') { const b = building(S, p.task.b), P = b && R.prod[b.type]; if (P && P.at && S.dayT <= P.dawnBy && !b.harvested) { b.dawnOk = true; (b.dawnIds || (b.dawnIds = [])).includes(p.id) || b.dawnIds.push(p.id); } }   // Ж10: кто из жнецов пришёл к утру   // поле и мельница: пришёл к утру
  else if (t === 'cartOut') deliver(S, p, R);
  else if (t === 'cartBack') { const b = building(S, p.task.b); b.cart.state = 'parked'; b.cart.x = b.storePos.x; b.cart.z = b.storePos.z; p.task = null; plan(S, p, R); }
  else if (t === 'cartPick') { const b = building(S, p.task.b); b.cart.state = 'moving'; b.cart.by = p.id; if (b.cart.n > 0) cartOut(S, p, b, R); else go(S, p, 'cartBack', b.storePos, R.speed, { b: b.id }); }
  else if (t === 'deposit') { if (p.bag > 0) gain(S, p.bag, { x: p.x, z: p.z, from: 'hunt' }); p.bag = 0; p.task = null; plan(S, p, R); }
  else if (t === 'hunt') p.task.aim = 0;
  else if (t === 'gather') pickUp(S, p, R);
  else if (t === 'loot') { const d = p.task.drop, k = S.drops.indexOf(d); if (k >= 0) { S.drops.splice(k, 1); p.bag += d.n; if (HUNT_TOTEM && S.spirit) p.game = (p.game || 0) + 1; /* 28.11 охота-истукан: заяц в руках */ S.events.push({ type: 'lootPick', d: d.id, p: p.id }); } p.task = null; plan(S, p, R); }
  else if (t === 'idol') idolIn(S, p, R);   // 28.11 охота-истукан: у истукана
  else if (t === 'bring') bringIn(S, p, R);
  else if (t === 'haul') bringIn(S, p, R, 'deer');   // туша у костра
  else if (t === 'berry') pickBerry(S, p, R);
  else if (t === 'flee') { /* стоит, пока чудики рядом; econ.js вернёт к костру */ }
}
// 28.11 охота-истукан: охотник у истукана - очки сумки (если дух не забрал их раньше лично) в стопку над истуканом, дичь сдана
function idolIn(S, p, R) {
  if (p.bag > 0) { gain(S, p.bag, { x: p.x, z: p.z, from: 'hunt', idol: true }); p.bag = 0; }
  if (p.game > 0) S.events.push({ type: 'gameIn', p: p.id, n: p.game, x: p.x, z: p.z });
  p.game = 0; p.task = null; plan(S, p, R);
}
// тачка у костра: груз становится верой (+всплывающая цифра в картинке)
function deliver(S, p, R) {
  const b = building(S, p.task.b), n = b.cart.n, v = cargoFaithOf(R.prod[b.type] && R.prod[b.type].cargo, R);
  // направление "Дух" (S.spirit): тачка у костра - для красоты, веры не даёт; дань копится в постройке (spirit.js)
  if (n > 0 && !S.spirit) { S.wallet.n += n * v; S.events.push({ type: 'faith', n: n * v, x: p.x, z: p.z, from: b.type, cargo: n }); }
  b.cart.n = 0; go(S, p, 'cartBack', b.storePos, R.speed, { b: b.id });
}
// работник везёт тачку к костру: со склада в тачку до 3 грузов; пока везёт - постройка стоит
function loadCart(S, b, p, R) {
  const k = Math.min(b.store, cartCap(b, R)); b.store -= k; b.cart.n = k; b.cart.state = 'moving'; b.cart.by = p.id;
  cartOut(S, p, b, R); S.events.push({ type: 'cart', b: b.id, n: k });
}
// цена груза у костра (поправка 3.6: мука и дуб - 6, олень - 3, ягоды и обломки - 1)
export const cargoFaithOf = (cargo, R = RULES) => (R.cargoValue && R.cargoValue[cargo] !== undefined ? R.cargoValue[cargo] : R.cargoFaith);   // Ж10: мешок поля - cargoValue.sack (ставится под RULES)
// сколько везёт тачка постройки: телега мельницы - 6, остальные - 3
export const cartCap = (b, R = RULES) => (R.prod[b.type] && R.prod[b.type].cartMax) || R.cartMax;
// гружёная тачка к костру: телега - своей скоростью (0.30, бегом нельзя), тачка - лёгким бегом работника
function cartOut(S, p, b, R) { const P = R.prod[b.type]; if (P && P.cartSpeed) go(S, p, 'cartOut', S.fire, P.cartSpeed, { b: b.id, fixed: true }); else go(S, p, 'cartOut', S.fire, R.cartSpeed, { b: b.id }); }
// оценка ходки туда-обратно по дороге, с
export const tripS = (S, b, R = RULES) => (dist(b.storePos, S.fire) * R.roadK) * (1 / ((R.prod[b.type] && R.prod[b.type].cartSpeed) || R.cartRun) + 1 / R.cartRun);   // туда гружёной, обратно пустой

// ---------------------------------------------------------------- колокол и рассвет
// Колокол (правило 4): все бросают дела и бегут в укрытие. Кто вёз тачку - бросает её на месте, с грузом или пустую
// 27.11 поход ночью (defense-rules.js RAID_NIGHT): колокол и рассвет не трогают воинов в походе (дело 'raid') - поход
// ведёт defense-rules.js до конца и сам отпускает отряд домой. false - как было: по колоколу все в укрытие
export const RAID_NIGHT = true;
RULES.raidNight = RAID_NIGHT;   // проверки выключают на месте (старое поведение)
export function bell(S, R = RULES) {
  S.events.push({ type: 'bell' });
  for (const p of S.people) {
    if (p.kind === 'tramp') continue;
    if (R.raidNight && p.task && p.task.type === 'raid' && p.role === 'guard' && p.tool) continue;   // 27.11 поход ночью: идёт дальше; 27.11 ревью 8: только воин с оружием (выбитый - в укрытие)
    if (p.task && (p.task.type === 'cartOut' || p.task.type === 'cartBack')) { const b = building(S, p.task.b); b.cart.state = 'dropped'; b.cart.x = p.x; b.cart.z = p.z; b.cart.by = 0; S.events.push({ type: 'drop', b: b.id, n: b.cart.n }); }
    // охотник сдаёт, что при себе (правило 22е): взял пока - вера засчитывается сразу, бежать с ней к костру он не успевает
    if (p.bag > 0 && !S.spirit) { gain(S, p.bag, { x: p.x, z: p.z, from: 'hunt' }); p.bag = 0; }   // с духом сумка остаётся при охотнике
    if (R.nightBuild && p.task && p.task.type === 'build' && S.queue.some((j) => j.id === p.task.j && inTown(S, j, R))) continue;   // строит в городе - остаётся строить
    dropCarry(S, p);
    leaveJob(S, p); shelter(S, p, R);
  }
  for (const j of S.queue) if (!(R.nightBuild && inTown(S, j, R))) j.builders = [];
}
// работа внутри кольца частокола (в городе): её продолжают ночью
const inTown = (S, j, R) => { const b = j.at || building(S, j.b); return !!b && Math.hypot(b.x - S.fire.x, b.z - S.fire.z) < R.ringR; };
// рассвет: новый день, все снова за дела; брошенные тачки подбирают их работники
export function dawn(S, R = RULES) {
  S.day++;
  for (const b of S.buildings) { b.dawnOk = false; b.harvested = false; b.dawnIds = []; }
  if (S.berry) S.berry.today = 0;
  for (const p of S.people) { p.hits = 0; p.newHire = false; p.waitDawn = null; if (p.kind !== 'tramp' && !(R.raidNight && p.task && p.task.type === 'raid' && p.role === 'guard' && p.tool)) { p.task = null; plan(S, p, R); } }   // 27.11 поход ночью: поход идёт и на рассвете; 27.11 ревью 8: только у воина с оружием
  S.events.push({ type: 'dawn', day: S.day });
}

// Приход веры от жителей (охотник сдаёт сумку, дети и сторож несут найденное к костру). Направление "Дух" (S.spirit):
// не в кошелёк, а дань у костра - событие 'tribute' (spirit.js кладёт её в источник "костёр", дух забирает подходом).
// 28.11 охота-истукан (HUNT_TOTEM): источник "костёр" (at: 'fire' - имя прежнее) стоит у истукана - стопка над истуканом
function gain(S, n, ev) {
  if (S.spirit) { S.events.push({ ...ev, type: 'tribute', at: 'fire', n }); return; }
  S.wallet.n += n; S.events.push({ ...ev, type: 'faith', n });
}

// ---------------------------------------------------------------- шаг
// env: { phase: 'day' | 'dusk' | 'night', dayT: секунда суток, faith: кошелёк }
export function step(S, dt, env = {}, R = RULES) {
  if (env.faith) S.wallet = env.faith;
  if (env.ground) S.ground = env.ground;
  if (env.dayT !== undefined) S.dayT = env.dayT; else S.dayT += dt;
  const ph = env.phase || S.phase;
  if (ph !== S.phase) { const was = S.phase; S.phase = ph; if (ph !== 'day' && was === 'day') bell(S, R); else if (ph === 'day') dawn(S, R); }
  S.t += dt;
  // лагеря: раз в campRefill (пол суток) приходит один бродяга - ждёт первое пустое место, остальные пустые не копят время
  for (const c of S.camps) { if (!c.filled) continue; const i = c.slots.indexOf(null); if (i < 0) continue; c.wait[i] += dt; if (c.wait[i] >= (c.refill || R.campRefill)) spawnTramp(S, c, i); }
  // дальние земли под вечер (поправка 3.6): работник у дальней постройки и охотник за оленем уходят к воротам заранее
  if (S.phase === 'day') for (const p of S.people) {
    if (!p.task || p.kind !== 'peasant') continue;
    if (p.task.type === 'work') { const b = building(S, p.task.b); if (b && b.far && farLate(S, b.workPos, R)) { p.task = null; plan(S, p, R); } }
    else if (p.task.type === 'hunt' && p.task.deer && S.deerMeadow && farLate(S, S.deerMeadow, R)) { leaveJob(S, p); p.task = null; plan(S, p, R); }
  }
  // нанятый дошёл до кольца - уже житель деревни (поправка 3.6)
  for (const p of S.people) if (p.newHire && Math.hypot(p.x - S.fire.x, p.z - S.fire.z) < R.ringR) p.newHire = false;
  // у каждого жителя должно быть дело
  for (const p of S.people) if (!p.task) plan(S, p, R);
  decorStep(S, R);
  patrolStep(S, dt, R);
  if (HUNT_BY_GATE && night(S)) for (const p of S.people) if (bowHunter(p)) huntGateOf(S, p);   // 27.11 охота: ворота лучника - по ночному посту
  assignTools(S, R);   // и на закате, и ночью: стойки плотницкой и кузни в деревне (пункт 6 теста)
  if (night(S)) { if (R.nightBuild) { assignBuilders(S, R, true); buildStep(S, dt, R); } return; }
  assignBuilders(S, R); idleShuffle(S, R); kidsStep(S, R);
  buildStep(S, dt, R); prodStep(S, dt, R); huntStep(S, dt, R); berryStep(S, dt, R); shoreStep(S, dt, R);
}
// декор: женщины и дети появляются, когда есть дома (не на старте с палаткой); кузнец - когда стоит кузня
// Ж5: сколько детей носят упавшее и ягоды - как до "по 2 в дом": до 3, по одному на два дома (первые по номеру)
const gatherKids = (S, R) => Math.min(R.decor.kids, Math.ceil(houses(S) / 2));
const kidWorks = (S, p, R) => !R.decor.perHouse || S.people.filter((q) => q.kind === 'decor' && q.decor === 'kid' && q.id < p.id).length < gatherKids(S, R);
function decorStep(S, R) {
  const h = houses(S), PH = R.decor.perHouse;
  const want = PH ? { woman: Math.min(R.decor.cap, h * PH.woman), kid: Math.min(R.decor.cap, h * PH.kid) } : { woman: Math.min(R.decor.women, h), kid: Math.min(R.decor.kids, Math.ceil(h / 2)) };
  want.smith = S.buildings.some((b) => b.type === 'smithy' && b.state === 'done') ? 1 : 0;
  for (const kind in want) {
    let have = S.people.filter((p) => p.kind === 'decor' && p.decor === kind).length;
    while (have < want[kind]) {
      const homes = S.buildings.filter((b) => b.state === 'done' && b.type === 'house');
      // Ж5: в дом, где этого вида меньше всех (было по кругу: при новом доме в первом оказывалось трое)
      const live = (b) => S.people.filter((q) => q.kind === 'decor' && q.decor === kind && q.home === b.id).length;
      let home = PH && homes.length ? homes.reduce((a, b) => (live(b) < live(a) ? b : a)) : homes[have % Math.max(1, homes.length)];
      home = home || S.buildings.find((b) => b.type === 'tent');
      const at = kind === 'smith' ? S.buildings.find((b) => b.type === 'smithy') : home;
      const p = addPerson(S, 'decor', at.x, at.z, { decor: kind, home: home ? home.id : null }); plan(S, p, R);
      S.events.push({ type: 'decor', p: p.id, decor: kind }); have++;
    }
  }
}
// инструмент на стойке забирает ближайший безработный (не занятый другим инструментом)
// Ночью и на закате - только стойки плотницкой и кузни (они в деревне); стойки построек снаружи ждут утра.
// Сколько инструментов уже обещано, считается заново по делам жителей: потерянная бронь больше не держит инструмент днями
export const TOOLS_INSIDE = true;
function assignTools(S, R) {
  for (const b of S.buildings) {
    if (!b.rack || b.state !== 'done') continue;
    if (night(S) && R.prod[b.type]) continue;
    b.rack.reserved = S.people.filter((p) => p.task && p.task.type === 'fetch' && p.task.b === b.id).length;
    while (freeTools(b) > 0) {
      // Ж2 (тест руками 7): после колокола - только безработные внутри стен (путь к стойке в деревне не выходит за ворота);
      // кто за стенами - не берёт, инструмент ждёт того, кто внутри, или утра. TOOLS_INSIDE = false - как было
      const free = S.people.filter((p) => p.kind === 'peasant' && !p.role && !(p.task && p.task.type === 'fetch') && !(TOOLS_INSIDE && night(S) && (p.waitDawn || Math.hypot(p.x - S.fire.x, p.z - S.fire.z) > R.ringR + 0.3)));
      if (!free.length) break;
      let best = free[0]; for (const p of free) if (dist(p, b.rackPos) < dist(best, b.rackPos)) best = p;
      reserveTool(S, best, b, R);
    }
  }
}
// очередь стройки: по порядку нажатий, до двух строителей. Строят плотники; плотницкую и кузню - и безработные
function assignBuilders(S, R, townOnly = false) {
  for (const j of S.queue) {
    const b = j.at || building(S, j.b);
    if (townOnly && !inTown(S, j, R)) continue;   // ночью - только в городе
    if (j.kind === 'wreck' && S.dayT >= R.wreck.sendBy) continue;   // к кораблю - только утром: к приливу не дойдут
    if (farJob(S, j) && farLate(S, b, R)) continue;   // на дальнюю землю под вечер не посылают
    while (j.builders.length < R.buildersMax) {
      const ok = (p) => p.kind === 'peasant' && !(p.task && (p.task.type === 'build' || p.task.type === 'fetch')) && (p.role === 'carpenter' || (j.peasants && !p.role));
      const cand = S.people.filter(ok); if (!cand.length) break;
      cand.sort((a, c) => (a.role === 'carpenter' ? 0 : 1) - (c.role === 'carpenter' ? 0 : 1) || dist(a, b) - dist(c, b));
      const p = cand[0]; j.builders.push(p.id); go(S, p, 'build', b, R.speed, { b: j.b, j: j.id });
    }
  }
}
// безработные у костра и тотема: если у тотема меньше трёх, свободный от костра идёт молиться
function idleShuffle(S, R) {
  const pr = S.people.filter((p) => p.task && p.task.type === 'pray').length;
  if (pr >= R.totem.full) return;
  const p = S.people.find((q) => q.kind === 'peasant' && !q.role && q.task && q.task.type === 'fire');
  if (p) go(S, p, 'pray', prayAt(S), R.speed);
}
function buildStep(S, dt, R) {
  for (let i = 0; i < S.queue.length; i++) {
    const j = S.queue[i], b = building(S, j.b);
    // прилив (поправка 3.6): корабль снова под водой - недоделанная часть пропадает, плотники уходят до утра
    if (j.kind === 'wreck' && S.dayT >= R.wreck.tide) { if (j.work > 0) { j.work = 0; S.events.push({ type: 'tide', plot: j.plot }); } releaseBuilders(S, j, R); continue; }
    if (j.builders.length && farJob(S, j) && farLate(S, j.at || b, R)) {   // дальняя работа: бегом домой до закрытия ворот, работа сохраняется
      const ids = j.builders.slice(); releaseBuilders(S, j, R); for (const id of ids) { const p = byId(S, id); if (p && !p.task || (p && p.task && (p.task.type === 'rest' || p.task.type === 'fire'))) go(S, p, 'fire', idleAt(S), R.runSpeed); }
      continue;
    }
    const here = j.builders.map((id) => byId(S, id)).filter((p) => p && p.arrived && p.task && p.task.type === 'build').length;
    if (!here) continue;
    if (b && b.state === 'queued') b.state = 'building';
    j.work += dt * (here >= 2 ? R.twoBuilders : 1);
    if (j.work < j.need) continue;
    complete(S, j, R); i--;
  }
}
// готово: стоит, у здания профессии появляется стойка, у постройки - склад и тачка
function releaseBuilders(S, j, R) { const ids = j.builders; j.builders = []; for (const id of ids) { const p = byId(S, id); if (p && p.task && p.task.type === 'build' && p.task.j === j.id) { p.task = null; plan(S, p, R); } } }
function complete(S, j, R) {
  S.queue.splice(S.queue.indexOf(j), 1);
  if (!j.b) {   // внешняя работа (ворота частокола): правила ворот - в siege-rules.js, здесь только плотники и время
    S.events.push({ type: 'workDone', key: j.key, kind: j.kind });
    if (j.kind === 'clear') { S.plots[j.plot].cleared = true; S.events.push({ type: 'cleared', plot: j.plot }); }   // валуны убраны: можно строить мельницу
    if (j.kind === 'wreck') wreckPart(S, j, R);
    for (const id of j.builders) { const p = byId(S, id); if (p && p.task && p.task.type === 'build') { p.task = null; plan(S, p, R); } }
    return;
  }
  const b = building(S, j.b); b.job = null;
  if (j.kind === 'fieldup') {   // Ж10: мельница и второе поле готовы - на стойке место для второй косы
    b.millUp = true; b.upgrading = false; if (b.rack) { b.rack.max = 2; b.rack.crew = 2; }
    S.events.push({ type: 'built', b: b.id, kind: 'fieldup' });
    for (const id of j.builders) { const p = byId(S, id); if (p && p.task && p.task.type === 'build') { p.task = null; plan(S, p, R); } }
    return;
  }
  if (j.kind === 'upgrade') { b.type = 'house'; b.upgrading = false; }
  b.state = 'done';
  const rk = rackOf(b.type, R); if (rk) b.rack = { ...rk, n: 0, reserved: 0, items: [] };
  if (b.type === 'stand') standUp(S, b, R);
  if (growOn(b, R)) { b.sownDay = S.day; b.sownT = S.dayT; }   // Ж10: посев - в день постройки
  if (R.prod[b.type]) b.cart = { n: 0, state: 'parked', x: b.storePos.x, z: b.storePos.z, by: 0 };
  S.events.push({ type: 'built', b: b.id, kind: b.type });
  for (const id of j.builders) { const p = byId(S, id); if (p && p.task && p.task.type === 'build') { p.task = null; plan(S, p, R); } }
}
// стойка здания (тест руками 3, п.2): с рыбаком-копейщиком у навеса копьё, на кузне - только лук
export function rackOf(type, R = RULES) {
  const rk = R.racks[type]; if (!rk || !R.fisherSpear) return rk || null;
  if (type === 'fishery') return { ...rk, ...R.fisherSpearRack };
  if (type === 'smithy') { const tools = (rk.tools || [rk.tool]).filter((t) => t !== 'spear'); return { ...rk, tool: tools[0], tools }; }
  return rk;
}
// рыбак-копейщик: житель навеса с копьём
export const isShoreFisher = (S, p, R = RULES) => !!R.fisherSpear && !!p && p.tool === 'spear' && p.work !== null && (building(S, p.work) || {}).type === 'fishery';
// следующее место на берегу: соседнее по списку (econ.js кладёт в площадку навеса plot.shore - точки суши у воды по
// порядку вдоль берега), у конца списка - назад. Мест нет - стоит у навеса, как рыбак с сетью. Идёт шагом (fixed): гуляет
function shorePlan(S, p, b, R) {
  const pl = b.plot !== null ? S.plots[b.plot] : null, pts = pl && pl.shore && pl.shore.length ? pl.shore : null;
  if (!pts) { go(S, p, 'work', b.workPos, R.speed, { b: b.id, shore: true, stand: 0, fixed: true }); return; }
  if (p.shoreI === undefined || p.shoreI >= pts.length) { let k = 0; for (let i = 1; i < pts.length; i++) if (dist(pts[i], p) < dist(pts[k], p)) k = i;
    // Ж2: копейщиков у навеса до трёх - каждый со своего места по берегу, а не все в одной точке
    const mates = S.people.filter((q) => q.work === b.id && q.kind === 'peasant').sort((a, c) => a.id - c.id), mi = Math.max(0, mates.indexOf(p));
    if (mi > 0 && pts.length > 1) k = (k + mi * Math.max(1, Math.floor(pts.length / 3))) % pts.length;
    p.shoreI = k; p.shoreDir = mi % 2 ? -1 : 1; }
  else if (pts.length > 1) { let k = p.shoreI + (p.shoreDir || 1); if (k < 0 || k >= pts.length) { p.shoreDir = -(p.shoreDir || 1); k = p.shoreI + p.shoreDir; } p.shoreI = Math.max(0, Math.min(pts.length - 1, k)); }
  go(S, p, 'work', pts[p.shoreI], R.speed, { b: b.id, shore: true, stand: 0, fixed: true });
}
// постоял у воды - к следующему месту
function shoreStep(S, dt, R) {
  for (const p of S.people) {
    if (!p.task || p.task.type !== 'work' || !p.task.shore || !p.arrived || p.cartTrip) continue;   // cartTrip - картинка везёт улов в город (econ.js, п.5)
    p.task.stand += dt; if (p.task.stand < R.shoreStand) continue;
    const b = building(S, p.task.b); if (b) shorePlan(S, p, b, R);
  }
}
// Ж10: поле с ростом в несколько суток
const growOn = (b, R) => !!(R.fieldGrow && R.fieldGrow.on && b.type === 'field');
export const fieldRipe = (S, b, R = RULES) => !growOn(b, R) || S.day - (b.sownDay ?? S.day) >= R.fieldGrow.days;
// урожай: с ростом - faith с каждого поля, где жнец был с утра (с мельницей полей 2); без роста - как было
export const fieldYield = (b, R = RULES) => (growOn(b, R) ? R.fieldGrow.faith * Math.max(1, Math.min(b.millUp ? 2 : 1, (b.dawnIds || []).length)) : R.prod[b.type].n);
// Ж10: улучшение поля - мельница и второе поле
export function canFieldUp(S, bId, R = RULES) {
  const b = building(S, bId), U = R.fieldMillUp; if (!b || b.type !== 'field' || !U || !U.on) return 'no';
  if (b.state !== 'done' || b.millUp || b.upgrading) return 'max';
  return S.wallet.n < U.cost ? 'nofaith' : 'ok';
}
export function fieldUp(S, bId, R = RULES) {
  const why = canFieldUp(S, bId, R); if (why !== 'ok') return why;
  const b = building(S, bId); S.wallet.n -= R.fieldMillUp.cost; b.upgrading = true;
  b.job = { id: S.ids++, b: b.id, at: null, kind: 'fieldup', work: 0, need: R.fieldMillUp.s, peasants: false, builders: [] }; S.queue.push(b.job);
  S.events.push({ type: 'order', b: b.id, fieldup: true }); return 'ok';
}
// рост 0..1 для картинки: от посева до 95-й секунды дня сбора; без роста - как было, за день
export function fieldGrowth(S, b, R = RULES) {
  const P = R.prod[b.type]; if (!growOn(b, R)) return Math.min(1, 0.15 + S.dayT / P.at);
  const sown = b.sownDay ?? S.day, t0 = b.sownT ?? 0, cyc = R.dayS + R.duskS + R.nightS, done = (S.day - sown) * cyc + S.dayT - t0, need = R.fieldGrow.days * cyc + P.at - t0;
  return Math.max(0.05, Math.min(1, done / Math.max(1, need)));
}
// для проверок и замеров: достроить сразу, без строителей
export function finishNow(S, bId, R = RULES) { const b = building(S, bId); if (b && b.job) complete(S, b.job, R); }
function prodStep(S, dt, R) {
  for (const b of S.buildings) {
    const P = R.prod[b.type]; if (!P || b.state !== 'done' || b.worker === null) continue;
    // работник в дороге - постройка стоит. Рыбак-копейщик ловит и на ходу вдоль берега (тот же ритм улова, что у сети)
    const p = byId(S, b.worker); if (!p || !p.task || p.task.type !== 'work' || !(p.arrived || p.task.shore)) continue;
    if (P.at) { if (b.dawnOk && !b.harvested && S.dayT >= P.at && fieldRipe(S, b, R)) { const n = fieldYield(b, R); b.store = Math.min(Math.max(P.store, n), b.store + n); b.harvested = true; if (growOn(b, R)) { b.sownDay = S.day; b.sownT = S.dayT; } S.events.push({ type: 'cargo', b: b.id, n }); } }   // поле и мельница: урожай разом
    // направление "Дух" (Д23, Д24): тачек нет, работник не уходит, склад не ограничивает - дань копится в постройке (spirit.js)
    else if (S.spirit && R.spiritStop && R.spiritStop[b.type] && b.store >= R.spiritStop[b.type]) { /* Ж7: лесоруб ждёт духа */ }
    else if (b.store < P.store || S.spirit) { const every = b.type === 'fishery' && S.boat ? R.wreck.fishEvery : S.spirit && P.spiritEvery ? P.spiritEvery : P.every; b.prodT += dt; if (b.prodT >= every) { b.prodT -= every; b.store = Math.min(P.store, b.store + P.n); S.events.push({ type: 'cargo', b: b.id, n: P.n }); } }
    // полная тачка - везёт; под вечер везёт неполную, если до колокола меньше одной ходки
    const late = R.dayS - S.dayT < tripS(S, b, R);
    if (!S.spirit && b.cart.state === 'parked' && (b.store >= cartCap(b, R) || (b.store > 0 && late))) loadCart(S, b, p, R);
  }
}
function huntStep(S, dt, R) {
  if (!S.haresOn) return;
  // зайцы отрастают днём, не больше 4 на острове
  // Ж1 (тест руками 6): пометка by у зайца и очка, за которыми уже никто не идёт (дело сменилось мимо leaveJob), снимается -
  // иначе заяц числился занятым до конца игры, и лучники проходили мимо него
  for (const h of S.hares) if (h.by) { const q = byId(S, h.by); if (!q || !q.task || q.task.type !== 'hunt' || q.task.hare !== h) h.by = 0; }
  for (const d of S.drops) if (d.by) { const q = byId(S, d.by); if (!q || !q.task || (q.task.type !== 'loot' && q.task.type !== 'hunt') || (q.task.type === 'loot' && q.task.drop !== d)) d.by = 0; }
  const hm = hareMax(S, R), hr = hareRegrow(S, R);
  if (S.hares.length < hm) { S.hareT += dt; if (S.hareT >= hr) { S.hareT = 0; spawnHare(S, R); } } else S.hareT = 0;
  for (const p of S.people) {
    if (!p.task || p.task.type !== 'hunt' || p.task.aim < 0) continue;
    p.task.aim += dt; if (p.task.aim < (p.task.deer ? R.deer.aim : R.hares.aim)) continue;
    const h = p.task.hare;
    if (p.task.deer) {   // олень: туша на плечи и к костру шагом 0.36 (поправка 3.6)
      const i = S.deer.indexOf(h); if (i >= 0) { S.deer.splice(i, 1); p.carry = { kind: 'cargo', cargo: 'deer' }; S.events.push({ type: 'hare', deer: true, x: h.x, z: h.z, p: p.id }); S.events.push({ type: 'gathered', p: p.id, loot: p.carry }); go(S, p, 'haul', campDrop(S), R.deer.carry, { fixed: true }); }   // 28.11 охота-истукан: туша - к истукану (campDrop)
      else { p.task = null; plan(S, p, R); }
      continue;
    }
    const i = S.hares.indexOf(h);
    // пункт 14 теста руками 2 (направление "Дух"): убитый заяц оставляет очко на земле, охотник подходит и подбирает его
    // в сумку (S.drops - добыча охотников, её не трогают ни дети, ни дух, ни чудики). Без духа - как было: сразу в сумку
    if (i >= 0 && S.spirit) { S.hares.splice(i, 1); const d = { id: S.ids++, x: h.x, z: h.z, by: p.id, n: 1 }; S.drops.push(d); S.events.push({ type: 'hare', x: h.x, z: h.z, p: p.id }, { type: 'lootDrop', d: d.id, x: d.x, z: d.z }); go(S, p, 'loot', d, R.speed, { drop: d }); continue; }
    if (i >= 0) { S.hares.splice(i, 1); p.bag++; S.events.push({ type: 'hare', x: h.x, z: h.z, p: p.id }); }
    p.task = null; plan(S, p, R);
  }
  // олени на лугу отрастают днём: 1 за 75 с, не больше 3
  if (S.deerOn) { if (S.deer.length < R.deer.max) { S.deerT += dt; if (S.deerT >= R.deer.regrow) { S.deerT = 0; spawnDeer(S); } } else S.deerT = 0; }
  // охотник без дела (у ворот), а заяц или олень появился - снова на охоту
  for (const p of S.people) if (p.role === 'guard' && !isSpear(p) && p.task && p.task.type === 'watch' && !(S.spirit && p.bag >= R.hares.bag) && !(R.patrol && R.patrol.on && patrolLate(S, R)) && (S.hares.some((h) => !h.by) || deerHunter(S, p))) { p.task = null; plan(S, p, R); }
}
// Ж1-Ж2 (тест руками 6): сколько зайцев держать на острове и как часто отрастают - от числа лучников (у кого лук)
const bowsOf = (S) => S.people.filter((p) => p.kind === 'peasant' && p.tool === 'bow').length;
export const hareMax = (S, R = RULES) => (R.hares.spread ? Math.max(R.hares.max, R.hares.start + R.hares.perBow * bowsOf(S)) : R.hares.max);
export const hareRegrow = (S, R = RULES) => (R.hares.spread ? Math.min(R.hares.regrow, R.dayS / (R.hares.perDay * Math.max(1, bowsOf(S)))) : R.hares.regrow);
export const spawnHareNow = (S, R = RULES) => spawnHare(S, R);   // 27.11 охота: для проверок
function spawnHare(S, R = RULES) {
  if (!S.meadows.length) return;
  // Ж2: нора, где сейчас суша и нет постройки (S.hareOk из econ.js), подальше от других зайцев и не у жителя под ногами
  if (R.hares.spread) {
    const ok = S.hareOk || (() => true), open = S.meadows.filter((m) => ok(m.x, m.z));
    if (!open.length) return;
    const far = open.filter((m) => !S.hares.some((h) => dist(h, m) < R.hares.apart) && !S.people.some((p) => p.kind === 'peasant' && dist(p, m) < 1.5));
    // Ж1 (тест руками 6): нора в nearBow от лучника на обходе - заяц там, где его увидят. Лучник - тот, у кого рядом меньше
    // всего свободных зайцев (иначе все зайцы выходили у одного, второй за полдня не видел ни одного); таких нор нет - любая
    const nb = R.hares.nearBow, duty = (p) => p.kind === 'peasant' && p.tool === 'bow' && (!p.task || p.task.type === 'patrol' || p.task.type === 'hunt' || p.task.type === 'loot');
    let bows = nb ? S.people.filter(duty) : [];
    // 27.11 охота (HUNT_BY_GATE): у кого меньше зайцев в его полосе - тому заяц, и нора - в его полосе (иначе заяц мог
    // выйти в nearBow, но в чужой стороне, и все тянулись к одному месту)
    const lane = (p) => (HUNT_BY_GATE && S.huntGates && S.huntGates.length && bowHunter(p) && !p.laneOff ? huntLane(S, p, R) : null);
    if (bows.length > 1) { const near = (p) => { const L = lane(p); return S.hares.filter((h) => !h.by && (L ? inLane(S, L, h, R.hunt.slack) : dist(h, p) <= nb[1])).length; }; const lo = Math.min(...bows.map(near)); bows = bows.filter((p) => near(p) === lo); bows = [bows[(S.rnd() * bows.length) | 0]]; }
    let seen = bows.length ? far.filter((m) => bows.some((p) => { const d = dist(p, m); return d >= nb[0] && d <= nb[1]; })) : [];
    const L1 = bows.length ? lane(bows[0]) : null;
    if (L1) { const inL = far.filter((m) => inLane(S, L1, m) && dist(m, bows[0]) <= nb[1] * 1.6), both = inL.filter((m) => dist(m, bows[0]) >= nb[0]); seen = both.length ? both : inL.length ? inL : seen; }
    const pool = seen.length ? seen : far.length ? far : open, m = pool[(S.rnd() * pool.length) | 0], a = S.rnd() * Math.PI * 2, d = S.rnd() * 0.3;
    S.hares.push({ x: m.x + Math.cos(a) * d, z: m.z + Math.sin(a) * d, by: 0, id: S.ids++ }); S.events.push({ type: 'hareUp' });
    return;
  }
  const m = S.meadows[(S.rnd() * S.meadows.length) | 0], a = S.rnd() * Math.PI * 2, d = S.rnd() * (m.r || 0);
  S.hares.push({ x: m.x + Math.cos(a) * d, z: m.z + Math.sin(a) * d, by: 0, id: S.ids++ }); S.events.push({ type: 'hareUp' });
}
// место бродяги в лагере. Пункт 11 теста руками 2: вокруг костерка лагеря (c.fire), а не у шалаша.
// Тест руками 5, Ж4: по кругу (i / n) из 4 мест одно приходилось в шалаш (0.25 от его середины), ещё одно - за шалаш и
// бревно: в лагере было видно 2 бродяг из 4 (Водопой - 2 из 3). Ёмкость правил не резалась (c.n из layout), резал вид.
// c.arc { a0, span, r } - дуга по ту сторону костра от шалаша и лавки (econ.js считает её от поворота модели);
// без дуги - по кругу, как было (стартовый лагерь у палатки - без шалаша)
export const CAMP_ARC = true;
export function campSpot(c, i) {
  const f = c.fire || c;
  if (CAMP_ARC && c.arc) { const a = c.arc.a0 + (c.n > 1 ? i / (c.n - 1) : 0.5) * c.arc.span; return { x: f.x + Math.cos(a) * c.arc.r, z: f.z + Math.sin(a) * c.arc.r }; }
  const a = (i / c.n) * Math.PI * 2 + 0.6, rr = c.fire ? 0.5 : 0.7; return { x: f.x + Math.cos(a) * rr, z: f.z + Math.sin(a) * rr };
}
function spawnTramp(S, c, i) {
  const q = campSpot(c, i), p = addPerson(S, 'tramp', q.x, q.z, { camp: c.id, slot: i });
  c.slots[i] = p.id; c.wait[i] = 0; p.task = { type: 'camp' }; p.goal = { x: p.x, z: p.z, speed: 0 }; p.arrived = true; p.seq = S.seq++;
  S.events.push({ type: 'tramp', p: p.id, camp: c.id });
}

// ---------------------------------------------------------------- тотем
// скорость тотема, шаров в секунду: 1 за 40 с при трёх молящихся, меньше - до 0.45; ночью никто не молится.
// взял пока: днём без молящихся тотем идёт на 0.45 (так было в игре: "до 0.45 этой скорости")
export const totemRate = (praying, isNight = false, R = RULES) => (isNight ? 0 : (R.totem.low + (1 - R.totem.low) * Math.min(1, praying / R.totem.full)) / R.totem.every);
export const prayingNow = (S) => S.people.filter((p) => p.task && p.task.type === 'pray' && p.arrived).length;

// ---------------------------------------------------------------- для проверок
// ходьба по прямой со скоростями правил (в игре жителей водит картинка, она же зовёт arrive)
export function moveStraight(S, dt, R = RULES) {
  for (const p of S.people) {
    if (p.arrived || !p.goal) continue;
    const d = Math.hypot(p.goal.x - p.x, p.goal.z - p.z), s = p.goal.speed * dt;
    if (d <= s + 1e-9) { p.x = p.goal.x; p.z = p.goal.z; arrive(S, p.id, R); }
    else { p.x += (p.goal.x - p.x) / d * s; p.z += (p.goal.z - p.z) / d * s; }
    const b = p.task && p.task.b ? building(S, p.task.b) : null;
    if (b && b.cart && b.cart.state === 'moving' && b.cart.by === p.id) { b.cart.x = p.x; b.cart.z = p.z; }
  }
}
export function summary(S) {
  const roles = {}; for (const p of S.people) if (p.kind === 'peasant') roles[p.role || 'free'] = (roles[p.role || 'free'] || 0) + 1;
  return { day: S.day, phase: S.phase, faith: S.wallet.n, people: residents(S), beds: capacity(S), tramps: S.people.filter((p) => p.kind === 'tramp').length, decor: S.people.filter((p) => p.kind === 'decor').length, roles,
    buildings: S.buildings.map((b) => ({ id: b.id, type: b.type, state: b.state, store: b.store, cart: b.cart && { n: b.cart.n, state: b.cart.state }, rack: b.rack && b.rack.n, worker: b.worker })), queue: S.queue.map((j) => ({ b: j.b, key: j.key, work: +j.work.toFixed(1), need: j.need, builders: j.builders.length })), hares: S.hares.length,
    deer: S.deer.length, berries: S.berry ? S.berry.ripe : 0, boat: S.boat, far: S.plots.filter((p) => p.far).map((p) => ({ id: p.id, kind: p.kind, cleared: p.cleared, parts: p.parts, building: p.building })) };
}

// ---------------------------------------------------------------- внешние работы: ворота частокола (правило 23)
// Ворота строят и чинят плотники, по общей очереди нажатий, до двух на работу. Правила ворот (цена, прочность) - siege-rules.js:
// он платит и ждёт, здесь только кто и сколько работал. key - имя работы ('gate0'), at - где стоят строители, need - секунды
// first - вперёд очереди (решение Лёши 21:51: сломанные ворота утром строят первыми, потом новые здания)
export function orderWork(S, { key, x, z, need, kind = 'gate', face = null, first = false }) {
  if (S.queue.some((j) => j.key === key)) return null;
  const j = { id: S.ids++, b: null, key, kind, at: { x, z }, face: face || { x: 0, z: 0 }, work: 0, need, peasants: false, builders: [], first };
  if (first) { const k = S.queue.findIndex((q) => !q.first); if (k < 0) S.queue.push(j); else S.queue.splice(k, 0, j); } else S.queue.push(j);
  S.events.push({ type: 'workOrder', key });
  return j;
}
export const workOf = (S, key) => S.queue.find((j) => j.key === key) || null;
export const jobById = (S, id) => S.queue.find((j) => j.id === id) || null;
// убрать работу из очереди (ворота достроили в обход очереди - для проверок)
export function cancelWork(S, key, R = RULES) {
  const j = workOf(S, key); if (!j) return false;
  S.queue.splice(S.queue.indexOf(j), 1);
  for (const id of j.builders) { const p = byId(S, id); if (p && p.task && p.task.type === 'build') { p.task = null; plan(S, p, R); } }
  return true;
}

// ---------------------------------------------------------------- ночь: что могут украсть чудики (правило 37)
// Список целей для siege-rules.js: точка, вид, ключ. Порядок и "по пути ли" решают правила ночи.
// store - груз на складе постройки; rack - инструмент на стойке постройки (берут, только если склад пуст); cart - груз
// в брошенной тачке; rackIn - инструмент на стойке плотницкой или кузни; person - житель (tool - есть ли инструмент);
// faith - вера у костра; orb - созревший шар у тотема. Женщины, дети и кузнец ночью в домах - их не трогают.
export function nightTargets(S, R = RULES) {
  const out = [];
  for (const b of S.buildings) {
    if (b.state !== 'done') continue;
    if (R.prod[b.type]) {
      // поправка 3.6 (предложение спецификации, взял пока): склады и стойки дальних построек - на ветках без логова, чудики туда
      // не ходят: мука в доле и колоды в роще ночью целы. Брошенная на дороге телега - добыча, как всякая тачка
      if (b.far) { /* склад и стойка дальней постройки ночью целы */ }
      // направление "Дух": груз веры не стоит (дань - в постройке, её цели добавляет spirit.js), крадут стойку
      else if (b.store > 0 && !S.spirit) out.push({ key: 'store:' + b.id, kind: 'store', b: b.id, x: b.storePos.x, z: b.storePos.z });
      else if (b.rack && b.rack.n > 0) out.push({ key: 'rack:' + b.id, kind: 'rack', b: b.id, x: b.rackPos.x, z: b.rackPos.z });
      if (b.cart && b.cart.state === 'dropped' && b.cart.n > 0 && !S.spirit) out.push({ key: 'cart:' + b.id, kind: 'cart', b: b.id, x: b.cart.x, z: b.cart.z });
    } else if (b.rack && b.rack.n > 0) out.push({ key: 'rackIn:' + b.id, kind: 'rackIn', b: b.id, x: b.rackPos.x, z: b.rackPos.z });
  }
  // сторож на посту: post - где стоит (gate, tower, far, fire), side - чьи ворота; на башне рогатку не выбить (safe, правило 35)
  for (const p of S.people) if (p.kind === 'peasant') {
    const q = p.task && p.task.type === 'post' && p.arrived ? S.posts[p.id] : null;
    out.push({ key: 'person:' + p.id, kind: 'person', p: p.id, tool: !!p.tool, x: p.x, z: p.z, post: q ? q.kind : null, side: q ? q.side : -1, safe: !!q && (q.kind === 'tower' || q.kind === 'far'), raid: !!(p.task && p.task.type === 'raid') });   // raid - в походе (28.11: опоздавшим его не считают)
  }
  if (S.wallet.n > 0 && !S.spirit) out.push({ key: 'faith', kind: 'faith', x: S.fire.x, z: S.fire.z });   // у духа вера при себе, не у костра
  if (S.wallet.ripe > 0) out.push({ key: 'orb', kind: 'orb', x: S.totem.x, z: S.totem.z });
  return out;
}
// Взять цель: добыча { kind: 'cargo' | 'tool' | 'faith' | 'orb', cargo, tool } или null, если её уже нет
export function nightTake(S, t, R = RULES) {
  const b = t.b ? building(S, t.b) : null;
  let loot = null;
  if (t.kind === 'store' && b && b.store > 0) { b.store--; loot = { kind: 'cargo', cargo: R.prod[b.type].cargo }; }
  else if ((t.kind === 'rack' || t.kind === 'rackIn') && b && b.rack && b.rack.n > b.rack.reserved) { b.rack.n--; loot = { kind: 'tool', tool: b.rack.items.pop() || b.rack.tool }; }
  else if (t.kind === 'cart' && b && b.cart && b.cart.n > 0) { b.cart.n--; loot = { kind: 'cargo', cargo: R.prod[b.type].cargo }; }
  else if (t.kind === 'faith' && S.wallet.n > 0) { S.wallet.n--; loot = { kind: 'faith' }; }
  else if (t.kind === 'orb' && S.wallet.ripe > 0) { S.wallet.ripe--; loot = { kind: 'orb' }; }
  if (loot) S.events.push({ type: 'theft', ...loot, from: t.kind, b: t.b || null });
  return loot;
}
// Удар по жителю (правило 14): инструмент выбит и унесён, житель снова безработный крестьянин (место работника свободно).
// Второй удар за ночь - уходит в лагерь бродягой, место в доме освобождается. Возвращает выбитый инструмент или null.
// Тест руками 6, Б2 (правка исполнителя Б; o.steps - siege-rules.js RULES.hitSteps): удары по шагам, как в Kingdom.
// 1-й - инструмент (оружие) выбит, чудик уносит его, житель - безработный; 2-й (у жителя ничего в руках) - выбито одно
// очко веры из сумки (если есть, чудик уносит его) и житель уходит бродягой. Без o.steps - как было
export function nightHit(S, t, R = RULES, o = {}) {
  const p = byId(S, t.p); if (!p || p.kind !== 'peasant') return null;
  // поправка 3.6 (решение 22:06, пункт 10): нанятый, пойманный за воротами по дороге в деревню, - сразу снова бродяга, вера пропала
  if (p.newHire && !p.tool) { S.events.push({ type: 'knocked', p: p.id, tool: null }); toTramp(S, p, R); return null; }
  if (o.steps) {
    p.hits = (p.hits || 0) + 1;
    if (p.tool) { const loot = { kind: 'tool', tool: p.tool }; freeWork(S, p); p.role = null; p.tool = null; p.work = null; S.events.push({ type: 'knocked', p: p.id, tool: loot.tool }); return loot; }
    let loot = null; if (p.bag > 0) { p.bag--; loot = { kind: 'faith' }; }
    S.events.push({ type: 'knocked', p: p.id, tool: null, faith: loot ? 1 : 0 }); toTramp(S, p, R);
    return loot;
  }
  p.hits = (p.hits || 0) + 1;
  let loot = null;
  if (p.tool) {
    loot = { kind: 'tool', tool: p.tool };
    freeWork(S, p);
    p.role = null; p.tool = null; p.work = null;
    S.events.push({ type: 'knocked', p: p.id, tool: loot.tool });
  } else S.events.push({ type: 'knocked', p: p.id, tool: null });
  // направление "Дух" (бриф, пункт 7): выбили инструмент - снова бродяга, "несчастный". Взял пока: в режиме духа любой удар
  if (p.hits >= 2 || S.spirit) toTramp(S, p, R);
  return loot;
}
// житель уходит бродягой: в лагерь на поднятой земле, где есть пустое место; лагеря нет - уходит с острова
export const SAD_TRAMP = true;   // Ж7 (тест руками 6), см. toTramp
function toTramp(S, p, R) {
  leaveJob(S, p); dropCarry(S, p); freeWork(S, p);
  p.kind = 'tramp'; p.role = null; p.tool = null; p.work = null; p.home = null; p.hits = 0; p.newHire = false; p.waitDawn = null; p.game = 0;   // 28.11 охота-истукан: дичь бродяге не нужна
  // тест руками 6, Ж7 (с Б2): выбитый бредёт к ближайшему открытому лагерю (стартовый у палатки - тоже лагерь) шагом
  // R.sadSpeed, грустной походкой (econ.js: sad_walk, иногда встаёт). Ближайший лагерь со свободным местом; мест нигде нет -
  // к ближайшему открытому лагерю сверх мест (slot -1, стоит рядом, его можно нанять) и с острова не уходит (взял пока).
  // Пока бредёт - его можно нанять. SAD_TRAMP = false - как было (бегом в лагерь с местом, мест нет - уходит с острова)
  if (SAD_TRAMP) {
    // 27.11 Лёша: у стартового костра бродяги появляться не должны - туда выбитые не идут (только если других открытых лагерей нет)
    const open0 = S.camps.filter((c) => S.lands[c.key]), noStart = open0.filter((c) => c.key !== 'start'), open = noStart.length ? noStart : open0, near = (l) => l.reduce((m, c) => (!m || dist(c, p) < dist(m, p) ? c : m), null);
    const c = near(open.filter((q) => q.slots.indexOf(null) >= 0)) || near(open);
    if (c) {
      const i = c.slots.indexOf(null); if (i >= 0) { c.slots[i] = p.id; c.wait[i] = 0; }
      p.camp = c.id; p.slot = i; S.events.push({ type: 'tramped', p: p.id, camp: c.id, extra: i < 0 });
      go(S, p, 'camp', c, R.sadSpeed, { sad: true, fixed: true }); return;
    }
  }
  for (const c of S.camps) { if (!S.lands[c.key]) continue; const i = c.slots.indexOf(null); if (i < 0) continue;
    c.slots[i] = p.id; c.wait[i] = 0; p.camp = c.id; p.slot = i; S.events.push({ type: 'tramped', p: p.id, camp: c.id }); go(S, p, 'camp', c, R.runSpeed); return; }
  // взял пока: свободного места в лагерях нет (или лагерей ещё нет) - житель уходит совсем
  S.people.splice(S.people.indexOf(p), 1); S.events.push({ type: 'left', p: p.id });
}
// Костёр можно потушить, когда обнесено всё (правило 44): вера, шары у тотема, стойки плотницкой и кузни, инструменты у жителей.
// взял пока: стойки построек снаружи (лесопилка, навес, поле) не в счёт - чудик до них может и не дойти
export function canDouse(S) {
  if (S.spirit) return false;   // направление "Дух": проигрыш - только уничтожение духа, костёр не тушат
  if (S.wallet.n > 0 || S.wallet.ripe > 0) return false;
  if (S.buildings.some((b) => b.state === 'done' && !RULES.prod[b.type] && b.rack && b.rack.n > 0)) return false;
  return !S.people.some((p) => p.kind === 'peasant' && p.tool);
}
// Пролом: житель бежит прочь от чудиков (правило 37) - в точку (x, z); потом econ.js возвращает его к костру
// Оборона (defense-rules.js): послать сторожа на пост бегом, в поход шагом; выбитая рогатка; отпустить к обычным делам
export function toPost(S, id, q, R = RULES) { const p = byId(S, id); if (!p) return false; leaveJob(S, p); go(S, p, 'post', q, R.runSpeed, { post: q.kind }); return true; }
export function sendRaid(S, id, at, key, R = RULES) {
  const p = byId(S, id); if (!p) return false; leaveJob(S, p);
  if (p.bag > 0) { gain(S, p.bag, { x: p.x, z: p.z, from: 'hunt' }); p.bag = 0; }   // что при себе, сдаёт (правило 22е)
  go(S, p, 'raid', at, R.speed, { lair: key }); return true;
}
export function release(S, id, R = RULES) { const p = byId(S, id); if (!p) return false; leaveJob(S, p); p.task = null; plan(S, p, R); return true; }
// защитник логова выбил рогатку (правило 41): инструмента больше нет, житель - безработный и идёт домой
export function disarm(S, id, R = RULES) {
  const p = byId(S, id); if (!p || !p.tool) return null;
  const tool = p.tool; freeWork(S, p); p.role = null; p.tool = null; p.work = null; delete S.posts[p.id];   // ревью: как в nightHit - место у постройки (навес) свободно
  S.events.push({ type: 'knocked', p: p.id, tool }); release(S, id, R); return tool;
}
export function flee(S, id, at, R = RULES) { const p = byId(S, id); if (!p || p.kind === 'tramp' || p.kind === 'decor') return false; leaveJob(S, p); go(S, p, 'flee', at, R.runSpeed); return true; }
export function backToShelter(S, id, R = RULES) { const p = byId(S, id); if (!p || !p.task || p.task.type !== 'flee') return false; p.task = null; plan(S, p, R); return true; }

// ---------------------------------------------------------------- упавшая добыча: днём её собирают дети (правила 7, 35)
// S.ground - список { id, loot, x, z } из правил ночи (siege-rules.js S.ground); ребёнок берёт ближнюю, несёт к костру,
// там она становится верой: груз - как груз у костра (3), вера и шар - 1, инструмент - его цена (взял пока: 2)
export const groundValue = (loot, R = RULES) => (loot.kind === 'cargo' ? cargoFaithOf(loot.cargo, R) : loot.kind === 'tool' ? toolCost(loot.tool, R) : 1);
function kidsStep(S, R) {
  for (const p of S.people) {
    if (p.kind !== 'decor' || p.decor !== 'kid' || (p.task && (p.task.type === 'gather' || p.task.type === 'bring' || p.task.type === 'berry'))) continue;
    if (!kidWorks(S, p, R)) continue;   // Ж5: лишние дети только играют у дома
    // направление "Дух" (Д19, Д25): брошенные духом очки дети не трогают; куча у костра полна (S.pileRoom) - не носят
    const free = S.ground && !(S.spirit && S.pileRoom <= 0) ? S.ground.filter((g) => !g.by && g.dry !== false && !(S.spirit && g.coin)) : [];
    if (free.length) { let g = free[0]; for (const q of free) if (dist(q, p) < dist(g, p)) g = q; g.by = p.id; go(S, p, 'gather', g, R.runSpeed, { g }); continue; }
    // поправка 3.6: упавшего нет - корзина с ягодника мыса, если созрела и за ней ещё никто не бежит
    const B = S.berry; if (!B || B.ripe <= S.people.filter((q) => q.task && q.task.type === 'berry').length) return;
    go(S, p, 'berry', B, R.runSpeed);
  }
}
// ягодник (фон): поднят мыс и стоят 2 дома - за день созревает 4 корзины, по одной раз в 25 с
function berryStep(S, dt, R) {
  const B = S.berry; if (!B || !S.lands.east || houses(S) < R.berries.houses || B.today >= R.berries.perDay) return;
  B.t += dt; if (B.t >= R.berries.every) { B.t -= R.berries.every; B.ripe++; B.today++; S.events.push({ type: 'berries', n: B.ripe }); }
}
function pickBerry(S, p, R) {
  const B = S.berry; if (!B || B.ripe <= 0) { p.task = null; plan(S, p, R); return; }
  B.ripe--; p.carry = { kind: 'cargo', cargo: 'berries' }; S.events.push({ type: 'gathered', p: p.id, loot: p.carry }, { type: 'berries', n: B.ripe });
  go(S, p, 'bring', campDrop(S), R.runSpeed);   // 28.11 охота-истукан: к истукану (campDrop), без духа - к костру
}
// засидка построена: на лугу появляются олени (поправка 3.6)
function standUp(S, b, R) { S.deerOn = true; S.deerMeadow = (S.plots[b.plot] && S.plots[b.plot].meadow) || { x: b.x, z: b.z, r: 1.2 }; for (let i = S.deer.length; i < R.deer.start; i++) spawnDeer(S); }
function spawnDeer(S) {
  const m = S.deerMeadow; if (!m) return;
  const a = S.rnd() * Math.PI * 2, d = S.rnd() * (m.r || 0);
  S.deer.push({ x: m.x + Math.cos(a) * d, z: m.z + Math.sin(a) * d, by: 0, id: S.ids++ }); S.events.push({ type: 'deerUp' });
}
// часть корабля разобрана: обломки на песок (их несут дети), следующая часть - в очередь; после последней - лодка рыбакам
function wreckPart(S, j, R) {
  const p = S.plots[j.plot]; p.parts++;
  for (let i = 0; i < R.wreck.debris; i++) { const a = i / R.wreck.debris * Math.PI * 2 + p.parts, at = p.work || p; S.ground.push({ id: 'w' + S.ids++, loot: { kind: 'cargo', cargo: 'debris' }, x: at.x + Math.cos(a) * 0.5, z: at.z + Math.sin(a) * 0.45 }); }
  S.events.push({ type: 'wreckPart', plot: j.plot, parts: p.parts });
  if (p.parts < R.wreck.parts) plotWork(S, j.plot, 'wreck', R);   // взял пока: одно нажатие - весь корабль, части идут подряд
  else { S.boat = true; S.events.push({ type: 'boat' }); }
}
function pickUp(S, p, R) {
  const g = p.task.g, i = S.ground ? S.ground.indexOf(g) : -1;
  if (i < 0) { p.task = null; plan(S, p, R); return; }
  S.ground.splice(i, 1); p.carry = g.loot; S.events.push({ type: 'gathered', p: p.id, gid: g.id, loot: g.loot });
  go(S, p, 'bring', campDrop(S), R.runSpeed);   // 28.11 охота-истукан: к истукану (campDrop), без духа - к костру
}
function bringIn(S, p, R, from = 'kids') {
  if (p.carry) { const n = groundValue(p.carry, R); gain(S, n, { x: p.x, z: p.z, from, loot: p.carry }); p.carry = null; }
  p.task = null; plan(S, p, R);
}
// колокол или удар: ребёнок роняет найденное там, где стоит
function dropCarry(S, p) {
  if (!p.carry || !S.ground) return;
  S.ground.push({ id: 'k' + S.ids++, loot: p.carry, x: p.x, z: p.z }); S.events.push({ type: 'dropped', p: p.id, loot: p.carry }); p.carry = null;
}
