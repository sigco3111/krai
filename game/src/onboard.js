// Онбординг режима "Дух" (тест руками 2, пункт 12, решения Лёши 26.11 12:45 и 12:47). Цепочка коротких подсказок:
// каждая - когда нужна, 3-6 слов, зелёный круг на земле и стрелка над местом; исчезает после действия и больше не
// показывается (память браузера, ключ ONB_KEY; ?new стирает его в main.js). Шаги можно делать не по порядку: шаг,
// чьё условие уже выполнено, засчитывается сам. После последнего шага подсказки больше не навязываются.
//   1 hire  - дать 2 очка бродягам у палатки (подойти, пробел / тап);
//   2 land  - стрелка к бурлящей воде у берега: поднять долину;
//   3 build - зелёный круг плотницкой в деревне: построить;
//   4 tool  - купить молот у плотницкой: нанятый берёт его и становится плотником;
//   5 house - когда есть плотник: стрелка к площадке под дом; у площадки - "집 - 주민 자리", после постройки -
//             значок мест над домом (spirit.js bedsStep) и "자리가 없어요 - 떠돌이가 오지 않습니다";
//   5б smithy - (тест руками 5, П1) после дома: зелёный круг кузни - "Построй лачугу лучника" (на её стойке лук);
//   6 dusk  - первый колокол, дух за стенами: "Вернись за стены".
//   Тест руками 6, П1 (ONB6 = true): цепочка заново - бродяги (3) -> земля -> плотницкая -> молот -> лачуга лучника
//   (кузня) -> 2 лука (2 лучника) -> дом (что такое дом) -> первый колокол. Пока не построен дом, день стоит (П2, holdDay).
//   ONB6 = false - порядок теста руками 5 (дом раньше кузни, один лук).
//   archer  - (тест руками 3, п. 14) куплен первый лук или нанят первый лучник: стрелка над лучником (или над стойкой
//             лука), "궁수: 낮에는 사냥, 밤에는 방어", 7 с. Вне очереди: показывается сразу, даже если шаги выше
//             ещё не сделаны (prio); ночная "Вернись за стены" главнее.
//   tribute - (27.11 UI) у постройки добычи накопилась дань: круг у склада, "공물이 준비됐어요 - 다가가서 받으세요"; последний шаг.
// На телефоне (mobile-input.js touchDevice) вместо пробела - касание.
import * as THREE from 'three';
import * as E from './econ-rules.js';
import { height } from './terrain.js';
import { RULES as SR } from './siege-rules.js';
import { touchDevice } from './mobile-input.js';
import { LAY } from './layout.js';

export const ONB_KEY = 'island-onb-v1';
const ARCHER_STEP = true;   // П1 (тест руками 5): шаг "Построй лачугу лучника" после дома; false - как было
const ONB6 = true;         // П1 (тест руками 6): новая цепочка (см. шапку); false - цепочка теста руками 5
const HOLD_DAY = true;     // П2 (тест руками 6): пока идёт онбординг до дома включительно, время суток стоит днём; false - как было
const HOLD_MAX = 900;      // взял пока: страховка - дольше 15 мин игры день не держим (дом так и не построили)
// Ревью раунда 6: в стоящем дне два лучника охотятся без ночей и набегов (зайцы отрастают раз в 25 с) - до 15 мин даровой охоты,
// если тянуть с домом. После шага "2 лука" день держим не дольше HOLD_AFTER_BOWS (взял пока: 2 мин; дом - 2 веры и 20 с стройки).
// 0 - без этого предела, как было
const HOLD_AFTER_BOWS = 120;
export const ONB_HIRE = 3, ONB_BOWS = 2;   // П1: бродяг у палатки и луков на старте (econ.js START_CAMP.n, spirit.js ONB_FAITH)
// Тест руками 7, П1: в онбординге второй молот не продаётся, пока не куплены 2 лука - стойка молота пишет "сначала 2 лука",
// кружков оплаты нет (spirit.js places: dbg.rackLock). После шага "2 лука" (или после первой ночи) - как обычно. false - как было
const HAMMER_LOCK = true;
const TRIB_STEP = true;   // 27.11 UI: шаг "дань" (см. STEPS)
// 27.11 UI (правка Лёши 18:16: "стрелки над зелёными кружками сделать пониже"): над зелёным кругом стрелка ниже и мельче -
// острие на 0.7 над землёй (было 1.5), стрелка 0.75 от прежней, качается на 0.1 (было 0.18): верх стрелки (около 1.27) ниже
// кружков оплаты и значка покупки (spirit.js: от 1.15 над землёй + 24 px вверх). Надпись - над стрелкой; если на экране
// кружки оплаты того же места - над ними. Шаги без круга (над домом, над лучником - at.y) - как было. LOW_ARROW = false - как было
const LOW_ARROW = true, ARROW_Y = 0.7, ARROW_S = 0.75, ARROW_BOB = 0.1;

// 28.11 Лёша (продолжение онбординга): после дома у духа остаётся 3 очка - ровно на три куска частокола (цена 1). Шаги:
//   walls    - "Построй стену" (3 куска, стрелка к ближнему свободному участку);
//   wallcoin - на четвёртый кусок очков нет: к этому моменту охотник уже принёс очко в сумке - стрелка на него, "Забери очко";
//   wall4    - с очком в кошельке: достроить четвёртый кусок;
//   pond     - подсказать следующую землю: Водопой (озеро и бродяги), стрелка к бурлящей воде у берега.
// Пока идёт онбординг до четвёртого куска включительно, третий лук не продаётся (rackLock, надписи над стойкой нет): два очка
// на лук съели бы стены. WALL_STEPS = false - этих шагов и запрета третьего лука нет, как было
const WALL_STEPS = true, WALLS_FIRST = 3;

export function createOnboard(ctx, { spirit, econ, regions, camera, siege }) {
  const ES = econ.state, sd = spirit.dbg, touch = touchDevice();
  const key = touch ? '탭' : '스페이스', hold = touch ? '손가락을 누른 채로' : '스페이스를 누른 채로';
  // тексты шагов: коротко, по-разному для клавиатуры и пальца
  const T = {
    hire: ONB6 ? '떠돌이 셋을 고용하세요: 다가가서 ' + key : '떠돌이를 고용하세요: 다가가서 ' + key,
    land: '땅을 올리세요: ' + hold,
    build: '초록 원: ' + hold,
    tool: '망치를 사면 목수가 됩니다',
    house: '집을 지으세요: ' + hold,
    houseNear: ONB6 ? '집 - 새 주민 4자리' : '집 - 주민 자리',
    houseInfo: ONB6 ? '집에 자리가 없어요 - 떠돌이가 오지 않습니다' : '자리가 없어요 - 떠돌이가 오지 않습니다',
    dusk: '밤이에요! 성벽 안으로 돌아오세요',
    archer: '궁수: 낮에는 사냥, 밤에는 방어',
    smithy: '궁수 오두막을 지으세요: ' + hold,   // П1 (тест руками 5): лачуга лучника - кузня (smithy), на её стойке лук
    smithyNear: '궁수 오두막 - 활을 살 수 있어요',
    bows: (n) => '활 2개를 사세요: ' + hold + ' (' + n + '/2)',   // П1 (тест руками 6): на старте два лучника
    bowsNear: (n) => '활 - 궁수: 사냥과 방어 (' + n + '/2)',
    wall: (n) => '성벽을 지으세요: ' + hold + ' (' + n + '/' + WALLS_FIRST + ')',
    wallNear: (n) => '성벽: ' + hold + ' (' + n + '/' + WALLS_FIRST + ')',
    wallCoin: '점이 떨어졌어요: 사냥꾼에게서 점을 받으세요',
    wallCoinIdol: '점이 떨어졌어요: 우상에게서 점을 받으세요',   // 28.11 охота-истукан: охотник оставил очки у истукана (econ-rules.js HUNT_TOTEM)
    wallWait: '사냥꾼이 곧 점을 가져옵니다 - 기다리세요',
    wall4: '성벽 네 번째 조각을 마저 지으세요: ' + hold,
    pond: '물웅덩이를 올리세요: 호수와 떠돌이, ' + hold,
    pondCoin: E.HUNT_TOTEM ? '물웅덩이: 호수와 떠돌이 - 점 필요 (사냥꾼 또는 우상에게서)' : '물웅덩이: 호수와 떠돌이 - 사냥꾼에게서 점 필요',   // 28.11 охота-истукан
    tribute: '공물이 준비됐어요 - 다가가서 받으세요',   // 27.11 UI: шаг "дань" (spirit.js TRIBUTE_HINT)
  };
  let done = {}; try { done = JSON.parse(localStorage.getItem(ONB_KEY) || '{}') || {}; } catch (err) { done = {}; }
  let wiped = false;   // П3 (тест руками 5): "Начать заново" стёр шаги - до перезагрузки страницы больше не пишем (иначе уже выполненные шаги записались бы снова)
  const save = () => { if (wiped) return; try { localStorage.setItem(ONB_KEY, JSON.stringify(done)); } catch (err) { /* нет памяти */ } };
  const mark = (k) => { if (done[k]) return; done[k] = 1; save(); };   // события статистики шагов шлёт krai-watch.js (onboarding.step), здесь не дублируем

  // ---------------------------------------------------------------- где что
  const startTramps = () => ES.people.filter((p) => p.kind === 'tramp' && p.task && p.task.type === 'camp' && ES.camps[p.camp] && ES.camps[p.camp].key === 'start');
  const anyTramps = () => ES.people.filter((p) => p.kind === 'tramp' && p.task && p.task.type === 'camp' && ES.lands[ES.camps[p.camp] && ES.camps[p.camp].key]);
  const has = (type, st) => ES.buildings.some((b) => b.type === type && (!st || b.state === st));
  const carpenter = () => ES.people.some((p) => p.kind === 'peasant' && p.role === 'carpenter');
  const fig = (p) => { const v = econ.figureOf(p.id); return v ? { x: v.x, z: v.z } : { x: p.x, z: p.z }; };
  const nearest = (list) => { let b = null, bd = 1e9; for (const q of list) { const d = Math.hypot(q.x - sd.sp.x, q.z - sd.sp.z); if (d < bd) { bd = d; b = q; } } return b; };
  // площадка дома: свободная площадка деревни с назначением "дом" (spirit.js plotType), ближняя к духу
  const housePlot = () => nearest(ES.plots.filter((q) => E.plotOpen(ES, q.id) && sd.plotType(q.id) === 'house' && q.kind === 'core'));
  let houseT = -1, duskSeen = false, duskT = 0, archerT = 0;
  // п. 14: лук на стойке кузни (куплен) или житель с луком (лучник - роль guard с луком)
  const archer = () => ES.people.find((p) => p.kind === 'peasant' && p.tool === 'bow') || null;
  const bowRack = () => ES.buildings.find((b) => b.rack && b.rack.items && b.rack.items.includes('bow')) || null;
  // П1 (тест руками 6): сколько луков куплено - у жителей и на стойках; стойка лука у кузни (как spirit.js places: лук - левая)
  const bowsN = () => ES.people.filter((p) => p.kind === 'peasant' && p.tool === 'bow').length + ES.buildings.reduce((s, b) => s + (b.rack && b.rack.items ? b.rack.items.filter((t) => t === 'bow').length : 0), 0);
  const smithyRackAt = () => { const b = ES.buildings.find((q) => q.type === 'smithy' && q.state === 'done' && q.rackPos); if (!b) return null; const tools = E.rackTools(b), i = Math.max(0, tools.indexOf('bow')), o = tools.length > 1 ? (i - 0.5) * 0.9 : 0; return { x: b.rackPos.x + Math.cos(b.rot || 0) * o, z: b.rackPos.z - Math.sin(b.rot || 0) * o }; };
  // 27.11 UI: ближний к духу склад постройки добычи с данью (spirit.js sources: ключ 'b' + id)
  const tribAt = () => nearest((sd.sources ? sd.sources() : []).filter((q) => q.key[0] === 'b' && q.n > 0));
  const peasantsN = () => ES.people.filter((p) => p.kind === 'peasant').length;
  // П1 (тест руками 7): молотов куплено - у жителей (плотники) и на стойках плотницкой (в том числе уже оплаченные, но не взятые)
  const hammersN = () => ES.people.filter((p) => p.kind === 'peasant' && (p.tool === 'hammer' || p.role === 'carpenter')).length + ES.buildings.reduce((s, b) => s + (b.rack && b.rack.items ? b.rack.items.filter((t) => t === 'hammer').length : 0), 0);
  // spirit.js спрашивает у каждой стойки: null - можно, иначе код причины (WHY.bows2). Только в цепочке ONB6, пока шаг "2 лука"
  // не пройден и первой ночи не было (старые сохранения без этого шага не запираем навсегда)
  if (HAMMER_LOCK && ONB6) sd.rackLock = (b, tool) => (tool === 'hammer' && !done.bows && !done.dusk && bowsN() < ONB_BOWS && hammersN() >= 1 ? 'bows2'
    : WALL_STEPS && tool === 'bow' && bowsN() >= ONB_BOWS && !done.wall4 && !done.dusk ? 'bows3' : null);   // 28.11: третий лук - после четвёртого куска стены
  // 28.11: частокол (siege.state.plots) и очки в кошельке духа (ctx.faith.n)
  const SGS = siege && siege.state, purse = () => (ctx.faith ? ctx.faith.n : 0);
  const wallsN = () => (SGS ? SGS.plots.filter((q) => q.state === 'building' || q.state === 'built').length : 0);
  // ближний к духу участок, который можно строить впервые (или заново): круг на воротах участка, как кружки оплаты духа
  const wallAt = () => { if (!SGS) return null; const l = SGS.plots.filter((q) => (q.state === 'none' || q.state === 'broken') && siege.canBuild(q.i)).map((q) => LAY.ring1.gates[q.i]).filter(Boolean); const g = nearest(l); return g && { x: g.x, z: g.z, r: 1.0 }; };
  // очко охотника: ближняя сумка (источник 'h' + id) с очками, иначе дань у склада; нет ни того ни другого - охотник ещё на охоте
  // 28.11 охота-истукан (econ-rules.js HUNT_TOTEM): после сумки - стопка над истуканом (источник 'fire' стоит у истукана)
  const coinAt = () => { const h = nearest((sd.sources ? sd.sources() : []).filter((q) => q.key[0] === 'h' && q.n > 0)); if (h) return { x: h.x, z: h.z, r: 0.6 };
    const ip = E.HUNT_TOTEM ? (sd.sources ? sd.sources() : []).find((q) => q.key === 'fire' && q.n > 0) : null; if (ip) return { x: ip.x, z: ip.z, r: 0.8, idol: true };
    const t = tribAt(); if (t) return { x: t.x, z: t.z, r: 0.7 };
    const a = archer(); if (a) { const f = fig(a); return { x: f.x, z: f.z, r: 0, noRing: true, y: 1.9, wait: true }; } return null; };
  const near = (at, d = 2.6) => !!at && Math.hypot(at.x - sd.sp.x, at.z - sd.sp.z) < d;
  // шаги: avail - когда показывать, ok - выполнен, at - куда стрелка, r - круг на земле, text
  const STEPS = [
    { k: 'hire', ok: () => peasantsN() >= (ONB6 ? ONB_HIRE : 2) || (!startTramps().length && ES.people.some((p) => p.kind === 'peasant')),
      avail: () => startTramps().length > 0 && ES.phase === 'day', at: () => { const p = nearest(startTramps().map(fig)); return p && { ...p, r: 0.45 }; }, text: () => T.hire },
    { k: 'land', ok: () => regions.byKey.village.state >= 1, avail: () => true, at: () => { const s = sd.shore().village; return s && { x: s.x, z: s.z, r: 0.75 }; }, text: () => T.land },
    { k: 'build', ok: () => has('carpentry'), avail: () => regions.byKey.village.state >= 3 && ES.phase === 'day', at: () => { const q = ES.plots.find((p) => sd.plotType(p.id) === 'carpentry' && p.kind === 'core'); return q && E.plotOpen(ES, q.id) && { x: q.x, z: q.z, r: 1.0 }; }, text: () => T.build },
    { k: 'tool', ok: () => carpenter() || ES.buildings.some((b) => b.type === 'carpentry' && b.rack && (b.rack.n > 0 || b.rack.reserved > 0)), avail: () => has('carpentry', 'done') && ES.phase === 'day',
      at: () => { const b = ES.buildings.find((q) => q.type === 'carpentry' && q.state === 'done'); return b && { x: b.rackPos.x, z: b.rackPos.z, r: 0.45 }; }, text: () => T.tool },
    // П1 (тест руками 6): кузня сразу после молота, затем 2 лука; дом - после луков
    ...(ONB6 ? [
      { k: 'smithy', ok: () => has('smithy'), avail: () => carpenter() && ES.phase === 'day', at: () => { const q = ES.plots.find((p) => sd.plotType(p.id) === 'smithy' && p.kind === 'core'); return q && E.plotOpen(ES, q.id) && { x: q.x, z: q.z, r: 1.0 }; },
        text: (at) => (at && Math.hypot(at.x - sd.sp.x, at.z - sd.sp.z) < 2.6 ? T.smithyNear : T.smithy) },
      { k: 'bows', ok: () => bowsN() >= ONB_BOWS, avail: () => has('smithy', 'done') && ES.phase === 'day', at: () => { const a = smithyRackAt(); return a && { x: a.x, z: a.z, r: 0.45 }; },
        text: (at) => (at && Math.hypot(at.x - sd.sp.x, at.z - sd.sp.z) < 1.8 ? T.bowsNear(bowsN()) : T.bows(bowsN())) },
    ] : []),
    { k: 'house', ok: () => has('house'), avail: () => carpenter() && ES.phase === 'day' && (!ONB6 || !!done.bows), at: () => { const q = housePlot(); return q && { x: q.x, z: q.z, r: 1.0 }; },
      text: (at) => (at && Math.hypot(at.x - sd.sp.x, at.z - sd.sp.z) < 2.6 ? T.houseNear : T.house) },
    { k: 'houseInfo', ok: () => houseT > 7, avail: () => has('house', 'done'), at: () => { const b = ES.buildings.find((q) => q.type === 'house' && q.state === 'done'); return b && { x: b.x, z: b.z, r: 0, noRing: true, y: 2.0 }; }, text: () => T.houseInfo },
    // П1 (тест руками 5): после дома - лачуга лучника (кузня, площадка у северных ворот, spirit.js CORE_ROLE): там продаётся лук
    { k: ONB6 ? 'smithy5' : 'smithy', ok: () => ONB6 || has('smithy'), avail: () => !ONB6 && ARCHER_STEP && has('house') && ES.phase === 'day', at: () => { const q = ES.plots.find((p) => sd.plotType(p.id) === 'smithy' && p.kind === 'core'); return q && E.plotOpen(ES, q.id) && { x: q.x, z: q.z, r: 1.0 }; },
      text: (at) => (at && Math.hypot(at.x - sd.sp.x, at.z - sd.sp.z) < 2.6 ? T.smithyNear : T.smithy) },
    { k: 'dusk', ok: () => duskSeen && (Math.hypot(sd.sp.x, sd.sp.z) < SR.ringR - 0.4 || duskT > 30 || ES.phase === 'day'), avail: () => ES.phase !== 'day' && sd.born && Math.hypot(sd.sp.x, sd.sp.z) > SR.ringR - 0.4,
      at: () => ({ x: 0, z: 0, r: 1.2 }), text: () => T.dusk, urgent: true },
    { k: 'archer', ok: () => archerT > 7, avail: () => (!ONB6 || !!done.bows) && !!(archer() || bowRack()), prio: true,   // П1 (6): после двух луков, не поверх шага "купи 2 лука"
      at: () => { const p = archer(); if (p) { const f = fig(p); return { x: f.x, z: f.z, r: 0, noRing: true, y: 1.9 }; } const b = bowRack(); return b && b.rackPos && { x: b.rackPos.x, z: b.rackPos.z, r: 0, noRing: true, y: 1.6 }; },
      text: () => T.archer },
    // 27.11 UI (отзыв игрока 27.11 17:59: "непонятно, как собирать дань"): у постройки добычи накопилась дань - круг у её склада
    // и стрелка, "공물이 준비됐어요 - 다가가서 받으세요"; выполнен, когда дух впервые забрал дань у постройки (spirit.js dbg.tribB).
    // Последний в цепочке: номера прежних шагов не сдвигаются. TRIB_STEP = false - шага нет, как было
    // 28.11: продолжение цепочки после дома (см. WALL_STEPS). prio - показываются раньше обычных; в конце массива: номера прежних шагов не сдвигаются
    ...(WALL_STEPS && siege ? [
      { k: 'walls', prio: true, ok: () => wallsN() >= WALLS_FIRST, avail: () => has('house', 'done') && !!done.houseInfo && ES.phase === 'day' && !!wallAt(), at: () => wallAt(), text: (at) => (near(at) ? T.wallNear(wallsN()) : T.wall(wallsN())) },
      { k: 'wallcoin', prio: true, ok: () => wallsN() >= WALLS_FIRST && (purse() >= 1 || wallsN() >= WALLS_FIRST + 1), avail: () => ES.phase === 'day' && wallsN() >= WALLS_FIRST && wallsN() < WALLS_FIRST + 1 && purse() < 1 && !!coinAt(),
        at: () => coinAt(), text: (at) => (at && at.wait ? T.wallWait : at && at.idol ? T.wallCoinIdol : T.wallCoin) },
      { k: 'wall4', prio: true, ok: () => wallsN() >= WALLS_FIRST + 1, avail: () => ES.phase === 'day' && wallsN() >= WALLS_FIRST && purse() >= 1 && !!wallAt(), at: () => wallAt(), text: () => T.wall4 },
      { k: 'pond', prio: true, ok: () => regions.byKey.pond.state >= 1, avail: () => ES.phase === 'day' && wallsN() >= WALLS_FIRST + 1, at: () => { const s = sd.shore().pond; return s && { x: s.x, z: s.z, r: 0.75 }; }, text: () => (purse() < 1 ? T.pondCoin : T.pond) },
    ] : []),
    ...(TRIB_STEP ? [{ k: 'tribute', ok: () => (sd.tribB || 0) > 0, avail: () => ES.phase === 'day' && !!tribAt(), at: () => { const s = tribAt(); return s && { x: s.x, z: s.z, r: 0.7 }; }, text: () => T.tribute }] : []),
  ].filter((q) => q.k !== 'smithy5');   // П1 (6): шаг кузни теста руками 5 при ONB6 не нужен - кузня стоит раньше в цепочке

  // ---------------------------------------------------------------- картинка: зелёный круг, стрелка, надпись
  const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.45, 1.9, 0.6), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1.0, 40).rotateX(-Math.PI / 2), ringMat); ring.renderOrder = 7; ring.visible = false; ctx.world.add(ring);
  const fillMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.3, 1.2, 0.4), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const fill = new THREE.Mesh(new THREE.CircleGeometry(0.86, 40).rotateX(-Math.PI / 2), fillMat); fill.renderOrder = 7; fill.visible = false; ctx.world.add(fill);
  const arrowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.6, 2.0, 0.7), fog: false });
  const arrow = new THREE.Group(); ctx.world.add(arrow); arrow.visible = false;
  { const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.34, 4), arrowMat); cone.rotation.x = Math.PI; cone.position.y = 0.17; arrow.add(cone);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 6), arrowMat); stem.position.y = 0.48; arrow.add(stem); }
  const css = document.createElement('style');
  css.textContent = `.onb{position:fixed;z-index:4;pointer-events:none;transform:translate(-50%,-100%);font:600 13px/1.2 system-ui,sans-serif;color:#10260f;background:rgba(190,255,180,.95);border-radius:999px;padding:6px 11px;white-space:nowrap;max-width:calc(100vw - 16px);overflow:hidden;text-overflow:ellipsis;box-shadow:0 1px 6px rgba(0,0,0,.45);transition:opacity .25s}
.onb.edge{transform:translate(-50%,-50%)}.onb.urgent{background:rgba(255,214,150,.97);color:#2a1606}.onb i{font-style:normal;display:inline-block;margin-right:5px}`;
  document.head.appendChild(css);
  const qs = (q) => (document.querySelector ? document.querySelector(q) : null), topEls = ['.hud.faith', '.hud.folk', '.hud.dial:not(.load-dial)', '.hud.bar'].map(qs);   // 27.11 UI: плашки вверху экрана
  const slotsEl = qs('.hud.sp-hint');   // 27.11 UI: кружки оплаты духа (spirit.js hintEl)
  const label = document.createElement('div'); label.className = 'hud onb'; label.hidden = true; label.setAttribute('role', 'status'); document.body.appendChild(label);
  const _p = new THREE.Vector3();
  let cur = null, time = 0, shownK = '', holdT = 0, holdBowsT = 0;
  // П2 (тест руками 6): день стоит, пока не построен первый дом (шаг "дом" включительно) - main.js не двигает часы суток.
  // Только для новой партии: первая ночь уже была (done.dusk) или дом стоит - сутки идут как обычно
  const holdDay = () => HOLD_DAY && ONB6 && !done.dusk && !done.houseInfo && !has('house', 'done') && holdT < HOLD_MAX && !(HOLD_AFTER_BOWS > 0 && holdBowsT >= HOLD_AFTER_BOWS);

  function pickStep() {
    for (const s of STEPS) if (!done[s.k] && s.ok()) { if (s.k !== 'dusk' || duskSeen) mark(s.k); }
    const urgent = STEPS.find((s) => s.urgent && !done[s.k] && s.avail());
    if (urgent) return urgent;
    const prio = STEPS.find((s) => s.prio && !done[s.k] && s.avail());
    if (prio) return prio;
    return STEPS.find((s) => !s.urgent && !done[s.k] && s.avail()) || null;
  }
  function update(dt) {
    time += dt; if (holdDay()) { holdT += dt; if (done.bows) holdBowsT += dt; }
    if (!sd.born) { hide(); return; }
    if (ES.phase !== 'day') { if (!duskSeen) duskSeen = true; duskT += dt; }
    if (has('house', 'done')) houseT += dt; else houseT = -1;
    const s = pickStep(); cur = s; sd.onbStep = s ? s.k : null;   // 27.11 UI: spirit.js не дублирует подсказку дани, пока шаг "дань" на экране
    if (s && s.k === 'archer') archerT += dt;
    sd.bedsAll = !!s && (s.k === 'house' || s.k === 'houseInfo');   // шаг "дом": значки мест над всеми домами рядом
    const at = s && s.at(); if (!s || !at) { hide(); return; }
    const y0 = Math.max(height(at.x, at.z), 0), pulse = 0.5 + 0.5 * Math.sin(time * 4);
    // круг на земле: светится зелёным, дышит
    if (!at.noRing && at.r > 0) { ring.visible = fill.visible = true; ring.position.set(at.x, y0 + 0.07, at.z); fill.position.copy(ring.position); ring.scale.setScalar(at.r); fill.scale.setScalar(at.r); const nk = ES.phase !== 'day' ? 0.4 : 1; ringMat.opacity = (0.55 + 0.35 * pulse) * nk; fillMat.opacity = (0.1 + 0.08 * pulse) * nk * nk; }   // ночью на тёмной земле свет сильнее - тише
    else { ring.visible = fill.visible = false; }   // ревью: у шага без круга круг прячется (раньше это было в комментарии)
    const low = LOW_ARROW && !at.y, ay = at.y || (low ? ARROW_Y : 1.5);   // 27.11 UI: стрелка над зелёным кругом - ниже
    arrow.visible = true; arrow.scale.setScalar(low ? ARROW_S : 1); arrow.position.set(at.x, y0 + ay + (low ? ARROW_BOB : 0.18) * Math.sin(time * 3.2), at.z); arrow.rotation.y = time * 1.6;
    const text = s.text(at); if (label.dataset.t !== text) { label.dataset.t = text; label.innerHTML = '<i></i>' + text; }
    label.classList.toggle('urgent', !!s.urgent);
    // надпись над стрелкой; место вне кадра - у края экрана со стрелкой в его сторону
    _p.set(at.x, y0 + ay + 0.75, at.z).project(camera);
    const behind = _p.z > 1, off = behind || Math.abs(_p.x) > 0.94 || Math.abs(_p.y) > 0.94;
    let sx = (_p.x + 1) / 2 * innerWidth, sy = (1 - _p.y) / 2 * innerHeight;
    if (off) { let dx = behind ? -_p.x : _p.x, dy = behind ? _p.y : -_p.y; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l; const kx = (innerWidth / 2 - 90) / Math.max(1e-3, Math.abs(dx)), ky = (innerHeight / 2 - 70) / Math.max(1e-3, Math.abs(dy)), k = Math.min(kx, ky); sx = innerWidth / 2 + dx * k; sy = innerHeight / 2 + dy * k; label.firstChild.textContent = ARROWS[Math.round((Math.atan2(dy, dx) / (Math.PI / 4) + 8)) % 8]; }
    else label.firstChild.textContent = '';
    label.classList.toggle('edge', off); label.hidden = false; { const hw = label.offsetWidth / 2 + 8; sx = Math.min(innerWidth - hw, Math.max(hw, sx)); }   // не за край экрана (телефон 26.11)
    // 27.11 UI: надпись не на плашки вверху (вера, жители, циферблат, меню) - сдвигаем ниже них; у края она по центру (edge)
    { const hw = label.offsetWidth / 2, lh = label.offsetHeight || 26, up = off ? lh / 2 : lh;
      for (const e of topEls) { if (!e || e.hidden) continue; const r = e.getBoundingClientRect(); if (r.width < 2 || r.bottom > innerHeight / 2) continue;
        if (sx + hw > r.left - 4 && sx - hw < r.right + 4 && sy - up < r.bottom + 6) sy = r.bottom + 6 + up; } }
    if (low && !off && slotsEl && !slotsEl.hidden) { const r = slotsEl.getBoundingClientRect(), hw = label.offsetWidth / 2; if (r.width > 0 && sx + hw > r.left && sx - hw < r.right && sy > r.top - 6) sy = r.top - 6; }   // 27.11 UI: надпись не на кружки оплаты и значок
    label.style.left = sx.toFixed(1) + 'px'; label.style.top = sy.toFixed(1) + 'px';
    if (shownK !== s.k) shownK = s.k;
  }
  const ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
  function hide() { ring.visible = fill.visible = arrow.visible = false; label.hidden = true; cur = null; sd.bedsAll = false; sd.onbStep = null; }
  const active = () => !!cur;
  const finished = () => STEPS.every((s) => done[s.k]);
  // порядок шагов цепочки (для статистики: номер шага с 1 - ORDER.indexOf(k) + 1)
  const ORDER = STEPS.map((q) => q.k);
  return { update, active, finished, ORDER, holdDay, get step() { return cur ? cur.k : null; }, get text() { return cur ? label.dataset.t || '' : ''; }, done: () => ({ ...done }), reset: () => { done = {}; save(); }, wipe: () => { wiped = true; try { localStorage.removeItem(ONB_KEY); } catch (err) { /* нет памяти */ } }, T, touch };
}
