// Правила ночи: частокол, логова, набег чудиков, кражи, рассвет, проигрыш. Только числа и логика, без картинки:
// здесь нет three.js и страницы, поэтому правила проверяются на голом node (game/tests/siege.test.mjs).
// Картинка и склейка с игрой - в siege.js: она строит маршруты, рисует стену, логова и чудиков по этому состоянию.
// Спецификация - 2026-11-25_spec-day-night-economy.md (правила 1-7, 23-24, 26-27, 30-37, 44, числа прогона 3.4б, набор Б2)
// и 2026-11-25_spec-chudik-behavior.md (состояния чудика и их длительность).
//
// Как устроено:
// - маршрут (route) - ломаная по дороге от места выхода чудика до костра: pts, длина len, расстояние ring от выхода до
//   кольца частокола. Выход - из моря у конца дороги (земля логова под водой) или из самого логова (земля поднята);
// - участок (plot) - сторона кольца: ворота и стена до середины к соседним воротам (поправка 3.3, правило 26).
//   Участков 4, дорог 8: дороги стороны сливаются до кольца и входят одними воротами. S.sideOf[дорога] - номер стороны;
// - логово (lair) - 6 штук (правило 30): тянет жребий в полдень, показывает знак, шлёт чудиков по своим дорогам;
// - чудик (walker) - идёт по дороге (d - пройдено от выхода) до добычи или до ворот, за воротами - напрямую (x, z);
//   берёт одно и несёт к месту выхода. Из моря - одна ходка, из логова на суше и из большого - возвращается за новым;
// - мир (env) - экономика дня: что можно украсть и где (econ-rules.js nightTargets / nightTake / nightHit / canDouse).
//   Правила о жителях и постройках ничего не знают: только точки, вид добычи и "получилось ли взять".
// Всё время - в секундах игры: шаг step(S, dt, env) двигает ночь (и утро после неё) на dt.
import { LAY, WICKET_WALL } from './layout.js';   // только числа раскладки, без three.js: правила по-прежнему проверяются на голом node; 27.11 кольцо: WICKET_WALL - глухая стена без проёма

// Все числа из спецификации в одном месте. Метка [проба] в спецификации значит: меняй здесь свободно.
export const RULES = {
  // Радиус первого кольца вокруг костра (0, 0): правило 26, раскладка 2 (layout.js LAY.ring1.R)
  ringR: LAY.ring1.R,
  plots: 4,            // участков (сторон) - поправка 3.3
  // Перенос Kingdom (2026-11-26_kingdom-transfer.md): ворот двое - север и юг; восток и запад - глухая стена с калиткой
  // для своих (layout.js SIDES around). Чудик с дороги, которая упирается в построенную стену с калиткой, идёт вдоль
  // частокола к воротам (обход, aroundLine). Пока стена с калиткой не построена, он входит в дыру, как раньше.
  aroundGap: 0.45,     // обход идёт в 0.45 от кольца снаружи
  landMin: 0.12,       // точка дуги считается сушей выше этой высоты
  landShare: 0.7,      // участок строится, если суша не меньше 70% точек дуги
  arcSamples: 24,      // сколько точек дуги проверяем
  // Ворота (правило 23, набор Б2 прогона 3.4б): ур. 1 - 1 вера, 10 с работы плотников; ур. 2 - +3, 20 с [второго уровня в коде ещё нет]
  cost: 1, buildS: 10,
  cost2: 6, buildS2: 20,   // 27.11 Лёша: 6 (было 3) - экономика щедрая
  // уровни ворот (перенос Kingdom: стены 25 / 50 / 200 - прочность 1 : 2 : 8, цены 1, 3, 5): улучшение - startUpgrade
  cost3: 12, buildS3: 30, gateMax: 3,   // 27.11: 12 (было 5)
  repairCost: 3, repairS: 8,   // 27.11: 3 (было 1)  // починка сломанных ворот (правило 23): плотники, 1 вера, 8 с
  // Сутки игры, 270 с (правило 1): день, закат (колокол, ворота ещё открыты), ночь. main.js берёт длину отсюда же.
  dayS: 150, duskS: 20, nightS: 100,
  noonS: 75,           // полдень: жребий логов и знаки (правила 32, 34; в прогоне - 75-я секунда дня)
  // Прочность ворот в чудико-секундах (правило 27, набор Б2): двое ломают вдвое быстрее одного. Ур. 1 - 150, ур. 2 - 330
  // [перенос Kingdom 26.11; было 200 и 330] стена Kingdom ур. 1 держит 19 выстрелов лучника (25 ударов при выстреле раз в 1.3 с);
  // у нас чудик живёт 2 попадания по 2.5 с: те же 19 "смертей" - около 100 чудико-секунд. Дальше 1 : 2 : 4 (в Kingdom 1 : 2 : 8;
  // при 8 ворота ур. 3 не ломались вовсе и поздние ночи были пустыми - прогон A)
  gateHP: 100,
  gateHP2: 200, gateHP3: 400,
  // жребий в полдень (правило 32, первая ночь - набор Б2)
  // 27.11 Лёша (вариант А): каждое проснувшееся логово на суше нападает каждую ночь (было 0.70 после отдыха и 0.35 после набега),
  // зато волна каждого x0.7 (raidK). Логова под водой - жребий как раньше
  draw: { rested: 1.0, went: 1.0, sea: 0.30, seaFirst: 0.15, falseSign: 0.25 },
  raidK: 2.0,          // 28.11 Лёша: "увеличим волны, раз ГГ может драться" (бумеранг) - x2.0 (было 1.47)
  // было 1.47:         // 27.11: 2.1 x 0.7 - все логова нападают каждую ночь (вариант А).          // [перенос Kingdom; было 1.3] чудик слабее (2 попадания вместо 3), выстрел чаще - их больше (прогоны A-F)
  // волна логова в ночь N (со второй): (начало + рост x (N - 1)) x raidK. [перенос Kingdom: рост по ночам линейный, как кривая
  // мелких жадных 2-3-3-4-4-5; было: большое 2 + 2(N-1), на суше 2 + N/3, под водой 1 + N/4]. ramp - разгон: ночи 2, 3, 4 идут
  // в 0.4, 0.65, 0.85 силы (в Kingdom первые 5 дней на острове волна растёт от 0.2 до 1.0)
  // 28.11 Лёша ("челленджа нет, 6-7 лучников выносят всех"): рост наземного логова 2/3 за ночь (было 1/3)
  wave: { first: 1, big: [1, 1.6], land: [2, 2 / 3], sea: [1, 0.25], ramp: [0.4, 0.65, 0.85] },
  spawnS: 50,          // логова начинают выпускать чудиков в первые 50 с ночи (правило 33)
  // [перенос Kingdom] волна выходит из портала за 10 с из 75 с ночи: у нас логово выпускает своих пачкой за burstS
  burstS: 5,           // 28.11: пачка за 5 с (было 12) - приходят кучей, лучники не выбивают по одному
  // [перенос Kingdom; было 0.45 - как житель] жадный идёт 2.0 при беге жителя 1.6-1.8 и галопе 3.6: быстрее бегущего
  // жителя (0.70), вдвое медленнее бега духа (1.5)
  speed: 0.9,          // 28.11: 0.9 (было 0.75) - быстрее бегущего жителя, опоздавшему не убежать
  fleeSpeed: 1.0,      // бег на рассвете [было 0.9]
  // [перенос Kingdom] жадный с добычей уходит 4.0 - быстрее галопа 3.6: у нас с добычей 1.6 при беге духа 1.5. 0 - как шёл
  lootSpeed: 1.6,
  // рассвет (решение Лёши 26.11 11:07): true - чудики бегут и сгорают (правило 7, как было); false - как в Kingdom: не уходят и
  // не горят, идут дальше, пока не схватят добычу (и уйдут с ней) или не погибнут; новые не выходят, ворота днём открыты
  dawnBurn: false,
  // длительности состояний (поведение чудика, клипы chudik.glb)
  emergeS: 3.83,       // вылезание: начинается за 3.83 с до своей секунды, чтобы к ней чудик уже стоял (решение Лёши 17:15)
  grabS: 0.5,          // схватить: кража считается в конце клипа
  // 27.11 Лёша: атака как в Kingdom - моментально. Замах 0.45 с (было 1.3); клип удара ускоряется под него (siege.js hitTs)
  hitS: 0.45,          // один удар по жителю или тачке
  cheerS: 2.4, cheerP: 0.15,   // пляска с добычей: редко (решение Лёши 17:15)
  scratchS: 4.7,       // брать нечего: чешет голову и уходит пустым
  diveS: 1.0, diveRunS: 0.5,   // уходит в воду или нору: из шага за 1 с, с бега за 0.5 с
  burnAfter: 12,       // кто не скрылся за 12 с от начала рассвета - сгорает (правило 7, [проба])
  burnS: 4.3,          // горит: вскинулся (1 с) и упал (3.3 с), потом исчезает
  deadS: 3.5,          // убитый падает и тает
  // [перенос Kingdom; было 3] мелкий жадный - 1 здоровье, в маске - 7; у нас чудик - 2 попадания, чудик большого логова - 3
  hitsToKill: 2,
  hitsBig: 3,
  // месть (правило 43). [перенос Kingdom; было: идут все оставшиеся, x1.15] месть портала выходит с одной стороны и вдвое-вчетверо
  // плотнее обычной волны стороны: у нас мстят логова тех же ворот, что и разорённое (нет таких - все оставшиеся), x1.5;
  // логова других ворот тянут обычный жребий
  revengeK: 1.5,
  stealR: 1.4,         // вера у костра: берёт, подойдя на 1.4
  gateGap: 0.3,        // на каком расстоянии от кольца чудик встаёт у ворот
  // Добыча снаружи: чудик ходит только по дороге (правило 31) и берёт то, мимо чего идёт. reachR - как далеко от оси
  // дороги он дотягивается. 2.0: достаёт склад лесопилки Западного леса (1.86 от дороги 2) и рыбаков (0.98);
  // склады полей у стен лежат в 3.7-5.5 от дорог - до них чудик не доходит (взял пока: так, поле у стен безопасно)
  reachR: 2.0,
  pickR: 2.5,          // упавшую добычу подбирает чудик без добычи в 2.5 от неё (решение Лёши 17:17)
  catchR: 0.5,         // житель пойман, если чудик подошёл на 0.5
  lairMouth: 1.0,      // устье норы: в 1.0 от середины логова на суше (coded-eco.js lair, userData.exit)
  retargetS: 0.5,      // как часто чудик пересматривает цель
  // тест руками 5, Б4: частокол - стена и после пролома. Внутрь и наружу только через проём сломанных ворот (или дыру
  // непостроенного участка): шаг сквозь стену не делается, чудик скользит вдоль неё, цель за стеной не выбирается.
  // false - как было (после пролома шли к упавшей добыче и за жителем напрямую, сквозь колья)
  wallHolds: true,
  // тест руками 5, Б5: чудик внутри кольца, как в Kingdom: бьёт ближнего - сторожа, жителя с сумкой, духа (дух - spiritStep).
  // knock - сколько ударов держит инструмент: лук выбивается с 1, копьё держится 2 (тот же счёт у защитника логова, Б7).
  // toolDrop - выбитый внутри кольца инструмент падает на землю (чудик его не уносит; снаружи опоздавшего - уносит, как было и не подбирает; днём дети несут его к костру).
  // nearFirst - внутри кольца житель с инструментом или сумкой в одном ряду с верой и данью, ближний первым (было: последним)
  knock: { bow: 1, spear: 2 }, toolDrop: true, nearFirst: true,
  // тест руками 7, Б3 (Лёша 11:36, как монеты в Kingdom): добыча, выпавшая у убитого чудика (унесённый инструмент или очко),
  // притягивает чудиков: ближний живой в lureR (без добычи, не за стеной) сразу бежит к ней, хватает и уходит, как с украденным.
  // Берёт один (пометка g.lureBy), второй к той же не бежит. Убили и его - снова падает и снова манит. Дух и дети подбирают, кто
  // первый. Чудиков нет (днём) - лежит, как раньше. lureR 6 - взял пока. lure = false - как было
  lure: true, lureR: 6,
  // тест руками 6, Б2: удары по жителю по шагам (как в Kingdom), заменяет "выбитый лук падает, дети несут к костру" (toolDrop):
  // 1-й удар - чудик забирает инструмент или оружие и убегает с ним, как с добычей (на землю не падает; убили - падает);
  // житель остаётся безработным. 2-й удар (в руках пусто) - выбивает 1 очко веры из сумки (если есть), чудик хватает его и
  // убегает; житель уходит бродягой к лагерю (econ-rules.js nightHit o.steps, toTramp; походка - Ж7). Остаток сумки падает
  // на землю. Копьё по-прежнему держит knock.spear ударов (решение раунда 5, взял пока). false - как было (toolDrop)
  hitSteps: true,
  // тест руками 6, Б1 (поправка Лёши 08:06): чудик внутри кольца, который гонится за духом, цепляется за жителя на пути:
  // житель ближе villR (и не на башне) - чудик бросает духа, бьёт жителя по hitSteps и уходит с добычей. Жителей рядом
  // нет - гонится за духом, как раньше. villR [взял пока] - чуть больше дальности, с которой чудик хватает монету (grabR 1.4).
  // 0 - как было (гонящийся жителей не трогает)
  villR: 1.8,
  // 28.11 Лёша ("девка не успела в ворота, а черти её заигнорили"): опоздавший житель снаружи - цель. Чудик снаружи (не
  // прошедший ворота) видит жителя не на посту в lateR от себя, без стены между ними, - сходит с дороги и бежит к нему; удар -
  // по hitSteps (инструмент, потом вера и в бродяги). Потерял - назад на дорогу (returnToRoad). 0 - как было (только у дороги)
  lateR: 5,
  // 28.11 громила: с ночи from каждое наземное логово в набеге выпускает первым громилу (входит в счёт волны): держит hits
  // попаданий, идёт в spK скорости, колотит ворота за bang чудиков. Принимает стрелы, пока мелкие прорываются. null - как было
  brute: { from: 4, hits: 5, spK: 0.7, bang: 2 },
};

const TAU = Math.PI * 2;
const wrap = (a) => { a %= TAU; return a < 0 ? a + TAU : a; };   // угол в 0..2pi
// Детерминированный случайный ряд (тот же, что util.js mulberry32): одна и та же ночь раскладывается одинаково
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------- логова (правила 30-34)

// Логова из раскладки: key, roads; sea - большое (омут в море). land - поднята ли земля логова (у большого - никогда).
export function createLairs(list = LAY.lairs) {
  // shown - логово показалось (на рассвете после первой вылазки, правило 40): на него можно идти походом (defense-rules.js)
  return list.map((l) => ({ key: l.key, name: l.name, roads: l.roads.slice(), big: !!l.sea, land: false, raisedDay: -1, went: false, raid: false, sign: false, cleared: false, shown: false }));
}
// Сколько шлёт логово в набеге в ночь N (правило 33, набор Б2): первая ночь - по одному; дальше - формула x1.3 с округлением
export function lairCount(l, N, R = RULES) {
  if (N <= 1) return R.wave.first;
  const [b, g] = l.big ? R.wave.big : l.land ? R.wave.land : R.wave.sea;
  const k = R.wave.ramp && R.wave.ramp[N - 2] !== undefined ? R.wave.ramp[N - 2] : 1;
  return Math.max(1, Math.round((b + g * (N - 1)) * R.raidK * k));
}
// С какой вероятностью логово идёт в набег в ночь N (правило 32). day - какой сейчас день (= N)
export function raidChance(l, N, R = RULES) {
  if (!l.big && !l.land) return N <= 1 ? R.draw.seaFirst : R.draw.sea;   // под водой
  if (N > 1 && !l.big && l.raisedDay === N) return 1;                    // земля поднята сегодня - наверняка (кроме первой ночи)
  return l.went ? R.draw.went : R.draw.rested;
}
// Земля логова поднята (или подъём восстановлен из сохранения: old - давно, не "сегодня")
export function setLairLand(S, key, up, { old = false } = {}, R = RULES) {
  const l = S.lairs.find((q) => q.key === key); if (!l || l.big || l.land === !!up) return;
  l.land = !!up; if (!up) return;
  const day = S.night + 1; l.raisedDay = old ? -1 : day;
  if (old) l.shown = true;   // взял пока: земля поднята давно (сохранение, ?all) - логово уже показалось
  // подняли после полудня (жребий уже был) и до ночи: всё равно идёт этой ночью; кроме первой ночи (правило 32, крайние случаи)
  if (!old && S.drawn === day && !S.isNight && day > 1 && !l.raid) { l.raid = true; l.sign = true; S.events.push({ type: 'signs', late: key }); }
}
// Полуденный жребий для ночи N: кто идёт, где знаки. Никто не вытянул - идёт одно случайное. rnd - случайный ряд
export function noonDraw(S, N = S.night + 1, R = RULES) {
  const r = rng((S.seed || 1) * 7919 + N * 104729);
  const alive = S.lairs.filter((l) => !l.cleared);
  for (const l of alive) { l.raid = r() < raidChance(l, N, R); l.sign = l.raid || r() < R.draw.falseSign; }
  // месть (правило 43): в ночь после зачистки жребия нет - идут все оставшиеся, знаки у всех
  if (S.revenge === N) for (const l of revengeLairs(S)) { l.raid = true; l.sign = true; }
  if (alive.length && !alive.some((l) => l.raid)) { const l = alive[Math.floor(r() * alive.length)]; l.raid = true; l.sign = true; }
  S.drawn = N;
  S.events.push({ type: 'signs', night: N, raid: alive.filter((l) => l.raid).map((l) => l.key), sign: alive.filter((l) => l.sign).map((l) => l.key) });
  return alive.filter((l) => l.raid).map((l) => l.key);
}
// Кто мстит: логова тех же ворот, что и разорённое (S.revengeSide - сторона его ворот); нет таких или сторона не записана
// (старое сохранение, проверка без обходов) - все оставшиеся
export function revengeLairs(S) {
  const alive = S.lairs.filter((l) => !l.cleared); if (!(S.revengeSide >= 0)) return alive;
  const same = alive.filter((l) => l.roads.some((r) => gateSide(S, r) === S.revengeSide));
  return same.length ? same : alive;
}
// Очередь ночи N: кто, по какой дороге и на какой секунде выходит (вперемешку за первые spawnS секунд)
export function planNight(S, N, R = RULES) {
  const r = rng((S.seed || 1) * 31337 + N * 7919), q = [];
  for (const l of S.lairs) {
    if (!l.raid || l.cleared) continue;
    const n = S.revenge === N && revengeLairs(S).includes(l) ? Math.round(lairCount(l, N, R) * R.revengeK) : lairCount(l, N, R);   // месть - x revengeK
    // логово выпускает своих пачкой: начало - в первые spawnS секунд, вся пачка - за burstS (перенос Kingdom)
    const b = Math.min(R.burstS, R.spawnS), t0 = r() * (R.spawnS - b);
    const brute = !!R.brute && l.land && !l.big && N >= R.brute.from;   // 28.11 громила - первым, впереди пачки
    for (let k = 0; k < n; k++) q.push({ t: brute && k === 0 ? t0 : t0 + r() * b, lane: l.roads[k % l.roads.length], lair: l.key, ...(brute && k === 0 ? { brute: true } : {}) });   // две дороги - делит поровну
  }
  return q.sort((a, b) => a.t - b.t);
}

// ---------------------------------------------------------------- дороги и маршруты (геометрия без картинки)

// Дороги игры записаны отрезками (terrain.js PATHS): отрезок, который начинается рядом с концом предыдущего, его продолжает.
export function joinPaths(segs, join = 1.2) {
  const lines = [];
  for (const s of segs) {
    const cur = lines[lines.length - 1], end = cur && cur[cur.length - 1];
    if (end && Math.hypot(s[0] - end[0], s[1] - end[1]) < join) { if (Math.hypot(s[0] - end[0], s[1] - end[1]) > 1e-6) cur.push([s[0], s[1]]); cur.push([s[2], s[3]]); }
    else lines.push([[s[0], s[1]], [s[2], s[3]]]);
  }
  return lines;
}
// где ломаная (от центра наружу) впервые пересекает окружность радиуса R: точка и угол
export function ringCross(line, R) {
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], ra = Math.hypot(ax, az), rb = Math.hypot(bx, bz);
    if (ra <= R && rb >= R) {
      let lo = 0, hi = 1; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (Math.hypot(ax + (bx - ax) * m, az + (bz - az) * m) < R) lo = m; else hi = m; }
      const x = ax + (bx - ax) * lo, z = az + (bz - az) * lo; return { x, z, angle: wrap(Math.atan2(z, x)) };
    }
  }
  return null;
}
// Маршрут из ломаной "от выхода к костру": накопленные длины и где кольцо
export function makeRoute(inward, R = RULES, sea = true) {
  const pts = inward.map((p) => [p[0], p[1]]), cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  let ring = -1;
  if (Math.hypot(pts[0][0], pts[0][1]) > R.ringR) for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    if (Math.hypot(bx, bz) <= R.ringR) { let lo = 0, hi = 1; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (Math.hypot(ax + (bx - ax) * m, az + (bz - az) * m) > R.ringR) lo = m; else hi = m; } ring = cum[i - 1] + (cum[i] - cum[i - 1]) * lo; break; }
  }
  return { pts, cum, len: cum[cum.length - 1], ring, sea, exit: pts[0] };
}
// Маршрут чудика по дороге line (от костра наружу). fromLair: земля логова поднята - выход в самом логове (конец дороги);
// иначе - из моря там, где дорога упирается в воду (правило 31). Вся дорога на суше, а логово под водой - тянем её прямо до воды.
export function laneRoute(line, height, R = RULES, fromLair = false) {
  const step = 0.15, pts = [[0, 0], ...line.filter((p) => Math.hypot(p[0], p[1]) > 0.05)];
  if (fromLair) {   // из логова: выход - устье норы, в R.lairMouth от середины логова по дороге
    const rt = makeRoute(pts.slice().reverse(), R, false), m = Math.min(R.lairMouth, rt.len * 0.2), p0 = pointAt(rt, m);
    const i = rt.cum.findIndex((c) => c > m);
    return makeRoute([[p0.x, p0.z], ...rt.pts.slice(i)], R, false);
  }
  const walk = [[0, 0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / step));
    for (let k = 1; k <= n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n; walk.push([x, z]); if (height(x, z) < 0) return makeRoute(trim(walk).reverse(), R, true); }
  }
  const [px, pz] = pts[pts.length - 2], [ex, ez] = pts[pts.length - 1], dl = Math.hypot(ex - px, ez - pz) || 1, dx = (ex - px) / dl, dz = (ez - pz) / dl;
  for (let s = step; s < 14; s += step) { const x = ex + dx * s, z = ez + dz * s; walk.push([x, z]); if (height(x, z) < 0) return makeRoute(trim(walk).reverse(), R, true); }
  return null;
  // оставляем только углы ломаной и последнюю точку: маршрут короче, а форма та же
  function trim(w) { const keep = [w[0]]; for (let i = 1; i < w.length - 1; i++) { const a = keep[keep.length - 1], b = w[i], c = w[i + 1]; const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (Math.abs(cr) > 1e-4) keep.push(b); } keep.push(w[w.length - 1]); return keep; }
}
// точка маршрута на расстоянии d от выхода и направление дороги (внутрь, к костру)
export function pointAt(rt, d, out = { x: 0, z: 0, dx: 0, dz: 1 }) {
  const p = rt.pts, c = rt.cum; d = Math.max(0, Math.min(rt.len, d));
  let i = 1; while (i < p.length - 1 && c[i] < d) i++;
  const L = (c[i] - c[i - 1]) || 1, k = (d - c[i - 1]) / L;
  out.x = p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k; out.z = p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k;
  out.dx = (p[i][0] - p[i - 1][0]) / L; out.dz = (p[i][1] - p[i - 1][1]) / L;
  return out;
}
// ближайшая к точке (x, z) точка маршрута между d0 и d1: { d, off } (off - расстояние от оси дороги)
export function project(rt, x, z, d0 = 0, d1 = rt.len) {
  let best = null; const p = rt.pts, c = rt.cum;
  for (let i = 1; i < p.length; i++) {
    if (c[i] < d0 || c[i - 1] > d1) continue;
    const [ax, az] = p[i - 1], [bx, bz] = p[i], vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
    let t = ((x - ax) * vx + (z - az) * vz) / L2; const L = Math.sqrt(L2);
    t = Math.max((d0 - c[i - 1]) / L, Math.min((d1 - c[i - 1]) / L, Math.max(0, Math.min(1, t))));
    const off = Math.hypot(ax + vx * t - x, az + vz * t - z);
    if (!best || off < best.off) best = { d: c[i - 1] + L * t, off };
  }
  return best;
}

// Обход (перенос Kingdom: ворот двое): дорога упирается в глухую стену с калиткой, чудик идёт вдоль частокола к воротам.
// line - дорога от костра наружу; gateTo - ворота, к которым ведёт обход: { x, z }. Ответ - ломаная "от костра наружу":
// костёр - ворота - дуга в aroundGap от кольца до своей дороги - дальше дорога до конца. null - дорога не доходит до кольца
export function aroundLine(line, gateTo, R = RULES) {
  const Ra = R.ringR + R.aroundGap, pts = [[0, 0], ...line];
  let k = -1; for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i - 1][0], pts[i - 1][1]) <= Ra && Math.hypot(pts[i][0], pts[i][1]) >= Ra) { k = i; break; }
  const c = k < 0 ? null : ringCross([pts[k - 1], pts[k]], Ra); if (!c) return null;
  const a0 = Math.atan2(gateTo.z, gateTo.x); let d = c.angle - a0; d = Math.atan2(Math.sin(d), Math.cos(d));
  const n = Math.max(2, Math.ceil(Math.abs(d) * Ra / 0.6)), out = [[gateTo.x * 0.36, gateTo.z * 0.36], [gateTo.x, gateTo.z]];
  for (let i = 0; i <= n; i++) { const a = a0 + d * i / n; out.push([Math.cos(a) * Ra, Math.sin(a) * Ra]); }
  for (let i = k; i < pts.length; i++) out.push([pts[i][0], pts[i][1]]);
  return out;
}
// Сторона с калиткой? (S.around[i] - к воротам какой стороны идёт обход; -1 - у стороны свои ворота)
export const isWicket = (S, i) => !!S.around && S.around[i] >= 0;
// 27.11 ворота (баг Лёши 14:42 "люди проходят насквозь закрытых ворот", "и бутафорные, и нет"): частокол для жителей
// (siege.js life.setFence -> life.js wallAt). Стена стоит на построенном, сломанном и чинящемся участке. Раньше чинящийся
// (building + repair) был для жителей дырой целиком: стены стоят, ворота встают и ночью закрыты (siege.js wallStep), а жители
// шли сквозь стену и сквозь ворота. Проём ворот: сломанные - распахнуты; целые и чинящиеся - открыты, пока S.shut нет
// (день, закат, колокол до закрытия), ночью закрыты - как их видно. Глухая стена (blind: калитка при WICKET_WALL) - без проёма.
// Отрезок пересекает стену (villagerBlocks) - то же для проверок и тестов. GATE_SOLID = false - как было (чинящийся - дыра)
export const GATE_SOLID = true;
export const villagerWall = (p) => !!p && !!p.land && (p.state === 'built' || p.state === 'broken' || (GATE_SOLID && p.state === 'building' && !!p.repair));
export const villagerGateOpen = (S, p, blind = false) => p.state === 'broken' || (!S.shut && !(blind && p.wicket));
// 27.11 кольцо (отзыв 18:00 "стену построил, ворота закрылись, но черти как-то внутрь проникли"; tools/breach-check.mjs).
// Пути внутрь без пролома, которые были:
// 1) рассвет: S.shut снимается, и колотящие у целых ворот (и все, кто подходит днём) входили в открытые ворота;
// 2) ворота на починке (building + repair): стены стоят, ворота встают и ночью закрыты (для жителей - GATE_SOLID), а для
//    чудика участок был дырой целиком - шли и в ворота, и сквозь стоящий частокол (погоня, возврат на дорогу, приманка);
// 3) глухая стена (WICKET_WALL) днём имела для чудика "проём калитки" 0.5 - калитки нет, стена сплошная;
// 4) отброс тараном и вспышкой (sacred.js, ramFx) двигает чудика между шагами без проверки стены: хорда отброса у кольца;
// 5) глухую стену, достроенную ночью, колотили чудики с прямой дороги (вышли, пока её не было) и проламывали её - проём
//    без видимой дыры; 6) удар по жителю через стену (житель зашёл за частокол за время замаха).
// RING_SOLID: ворота, которые стоят (целые или на починке), для чудика снаружи закрыты всегда - днём он не входит, а уходит
// (чешет голову и домой); стена на починке - стена; глухая стена - без проёма; перенос между шагами сквозь стену откатывается;
// у достроенной глухой стены чудик идёт в обход к воротам; удар через стену мимо. Наружу - как было (ночью закрыто).
// false - как было
export const RING_SOLID = true;
// ворота участка стоят: целые или встают на починке (ночью закрыты, их колотят и ломают снова)
export const standing = (p) => !!p && (p.state === 'built' || (RING_SOLID && p.state === 'building' && !!p.repair));
const blindWall = (p) => !!p && !!p.wicket && WICKET_WALL;
// 27.11 кольцо: у ворот i снаружи стоит чудик (колотит, подходит, чешет голову) - ворота закрыты и днём (siege.js картинка
// и забор жителей), иначе чудик стоит перед распахнутыми воротами и не входит. r - насколько близко к воротам
export function besieged(S, i, r = 1.6) {
  const p = S.plots[i]; if (!p || !standing(p)) return false;
  const gx = Math.cos(p.angle) * RULES.ringR, gz = Math.sin(p.angle) * RULES.ringR;
  return S.walkers.some((w) => !w.passed && ['in', 'bang', 'scratch', 'grab', 'hit', 'cheer'].includes(w.state) && sideW(S, w) === i && Math.hypot(w.x - gx, w.z - gz) < r);
}
// gate - полуширина проёма ворот для жителей (life.js: 0.3); pass(p) - крючок: этот житель проходит закрытые ворота участка p
export function villagerBlocks(S, x0, z0, x1, z1, { R = RULES.ringR, gate = 0.3, blind = false, pass = null } = {}) {
  const dx = x1 - x0, dz = z1 - z0, A = dx * dx + dz * dz, B = 2 * (x0 * dx + z0 * dz), C = x0 * x0 + z0 * z0 - R * R, D = B * B - 4 * A * C;
  if (A < 1e-12 || D <= 0) return false;
  const q = Math.sqrt(D);
  for (const t of [(-B - q) / (2 * A), (-B + q) / (2 * A)]) {
    if (t < 0 || t > 1) continue;
    const a = wrap(Math.atan2(z0 + dz * t, x0 + dx * t));
    for (const p of S.plots) {
      if (wrap(a - p.a0) >= p.a1 - p.a0) continue;
      if (!villagerWall(p)) break;
      const d = Math.abs(Math.atan2(Math.sin(a - p.angle), Math.cos(a - p.angle))) * R;
      if (d > gate || (blind && p.wicket)) return true;   // вне проёма или глухая стена
      if (!villagerGateOpen(S, p, blind) && !(pass && pass(p))) return true;   // ворота закрыты
      break;
    }
  }
  return false;
}
// К воротам какой стороны сейчас идёт чудик с дороги lane: стена с калиткой построена - в обход, иначе - в свою сторону
export function gateSide(S, lane) { const s = S.sideOf[lane], p = S.plots[s]; return isWicket(S, s) && p && p.state === 'built' ? S.around[s] : s; }
export const goesAround = (S, lane) => gateSide(S, lane) !== S.sideOf[lane];
// сторона чудика: записана при выходе (обход); у старых и проверочных - сторона его дороги
export const sideW = (S, w) => (w.side !== undefined && w.side >= 0 ? w.side : S.sideOf[w.lane]);

// ---------------------------------------------------------------- участки (стороны кольца)

// Участки по углам ворот на кольце: каждый тянется от середины до середины между соседними воротами.
export function makePlots(angles) {
  const order = angles.map((a, i) => ({ a: wrap(a), i })).sort((p, q) => p.a - q.a), n = order.length;
  const plots = angles.map((a, i) => ({ i, angle: wrap(a), a0: 0, a1: 0, land: false, state: 'none', t: 0, need: 0, level: 0, dmg: 0 }));
  order.forEach((o, k) => {
    const prev = order[(k - 1 + n) % n], next = order[(k + 1) % n];
    let dPrev = wrap(o.a - prev.a), dNext = wrap(next.a - o.a); if (n === 1) { dPrev = dNext = Math.PI; }
    plots[o.i].a0 = o.a - dPrev / 2; plots[o.i].a1 = o.a + dNext / 2;
  });
  return plots;
}
// Суша ли под участком: не меньше landShare точек дуги выше landMin
export function landShareOf(plot, height, R = RULES) {
  let dry = 0; const n = R.arcSamples;
  for (let k = 0; k < n; k++) { const a = plot.a0 + (plot.a1 - plot.a0) * (k + 0.5) / n; if (height(Math.cos(a) * R.ringR, Math.sin(a) * R.ringR) > R.landMin) dry++; }
  return dry / n;
}
// ready - поднята ли долина: пока деревни нет, кольцо не размечается
export function updateLand(S, height, R = RULES, ready = true) { for (const p of S.plots) p.land = ready && landShareOf(p, height, R) >= R.landShare; }
// Можно ли нажать на участок: размечен (не построен) или сломан, стоит на суше, и сейчас не ночь
export const canBuild = (S, i) => { const p = S.plots[i]; return !!p && (((p.state === 'none' || p.state === 'broken') && p.land && !S.isNight) || canUpgrade(S, i)); };
export const buildCost = (S, i, R = RULES) => (canUpgrade(S, i, R) ? upgradeCost(S, i, R) : S.plots[i] && S.plots[i].state === 'broken' ? R.repairCost : R.cost);
// Нажатие на участок: плата, участок ждёт плотников (правило 23). pay(n) списывает n веры и отвечает, получилось ли.
// Ответ: 'ok' - работа встала в очередь; 'nofaith' - веры нет; 'no' - нельзя. Сломанные ворота - починка (1 вера, 8 с).
export function startBuild(S, i, pay, R = RULES) {
  if (canUpgrade(S, i, R)) return startUpgrade(S, i, pay, R);   // целые ворота: нажатие - улучшение
  if (!canBuild(S, i)) return 'no';
  const p = S.plots[i], repair = p.state === 'broken';
  if (!pay(repair ? R.repairCost : R.cost)) return 'nofaith';
  p.state = 'building'; p.t = 0; p.need = repair ? R.repairS : R.buildS; p.repair = repair; p.dmg = 0;
  S.events.push({ type: 'build', plot: i, repair });
  return 'ok';
}
// Работа плотников над участком: sec секунд работы (в игре её считает очередь стройки экономики, econ-rules.js)
export function workOn(S, i, sec) {
  const p = S.plots[i]; if (!p || p.state !== 'building') return false;
  p.t = Math.min(p.need, p.t + sec);
  if (p.t >= p.need - 1e-9) { p.state = 'built'; p.level = Math.max(1, p.level); p.dmg = 0; S.events.push({ type: 'built', plot: i }); return true; }
  return false;
}
// Какая дорога к каким воротам: ближайшие по углу ворота к месту, где дорога пересекает кольцо
export function laneSides(lines, gateAngles, R = RULES) {
  return lines.map((l) => { const c = ringCross(l, R.ringR); if (!c) return -1; let best = -1, bd = 9;
    gateAngles.forEach((g, i) => { const d = Math.abs(Math.atan2(Math.sin(c.angle - g), Math.cos(c.angle - g))); if (d < bd) { bd = d; best = i; } }); return best; });
}
export const gateHP = (p, R = RULES) => (p.level >= 3 ? R.gateHP3 : p.level >= 2 ? R.gateHP2 : R.gateHP);
// Улучшение ворот (перенос Kingdom, уровни стен): днём, ворота стоят целые, не калитка. Пока плотники работают, ворота
// держат по-старому; готово - уровень выше, побои сняты. Цена и работа - cost2 / buildS2, cost3 / buildS3
export const upgradeCost = (S, i, R = RULES) => { const p = S.plots[i]; return p ? R['cost' + (p.level + 1)] : undefined; };
export const canUpgrade = (S, i, R = RULES) => { const p = S.plots[i]; return !!p && p.state === 'built' && !p.wicket && !p.up && p.level >= 1 && p.level < R.gateMax && !S.isNight; };
export function startUpgrade(S, i, pay, R = RULES) {
  if (!canUpgrade(S, i, R)) return 'no';
  const p = S.plots[i]; if (!pay(R['cost' + (p.level + 1)])) return 'nofaith';
  p.up = { t: 0, need: R['buildS' + (p.level + 1)] }; S.events.push({ type: 'upgrade', plot: i, level: p.level + 1 });
  return 'ok';
}
export function workUp(S, i, sec) {
  const p = S.plots[i]; if (!p || !p.up || p.state !== 'built') return false;
  p.up.t = Math.min(p.up.need, p.up.t + sec);
  if (p.up.t >= p.up.need - 1e-9) { p.level++; p.up = null; p.dmg = 0; S.events.push({ type: 'upgraded', plot: i, level: p.level }); return true; }
  return false;
}

// ---------------------------------------------------------------- состояние

// angles - углы ворот (по участку); sideOf - сторона каждой дороги; lairs - логова (по умолчанию из раскладки)
export function createState(angles, sideOf = null, { lairs = LAY.lairs, seed = 1, around = null } = {}) {
  const plots = makePlots(angles); if (around) plots.forEach((p, i) => { p.wicket = around[i] >= 0; });
  return { plots, around: around ? around.slice() : null, sideOf: sideOf ? sideOf.slice() : angles.map((_, i) => i), lairs: createLairs(lairs), seed,
    night: 0, drawn: 0, isNight: false, nightT: 0, shut: false, dawnT: -1, queue: [], walkers: [], ground: [], nextId: 1, groundId: 1,
    breach: [], came: 0, stolen: 0, held: 0, loot: [], lost: false, last: null, events: [], revenge: 0 };
}
// Забрать одно очко веры: сначала собранное, потом созревший шар у тотема (для простого мира без экономики)
export function takeFaith(F) { if (F.n > 0) { F.n--; return true; } if (F.ripe > 0) { F.ripe--; return true; } return false; }

// Закат кончается: за emergeS до ночи начинают вылезать первые чудики. ready - поднята ли долина (без неё набега нет).
// Жребий должен быть уже вытянут (noonDraw); если нет (долину подняли под вечер) - тянем сейчас.
export function beginNight(S, { ready = true } = {}, R = RULES) {
  if (S.isNight || !ready || S.lost) return false;
  const N = S.night + 1; if (S.drawn !== N) noonDraw(S, N, R);
  S.night = N; S.isNight = true; S.nightT = -R.emergeS; S.shut = false; S.dawnT = -1;
  S.came = 0; S.stolen = 0; S.held = 0; S.loot = []; S.breach = S.plots.map(() => false); S.knocks = {};
  S.walkers = S.walkers.filter((w) => w.state !== 'gone');
  S.queue = planNight(S, N, R);
  S.events.push({ type: 'night', night: N, raid: S.lairs.filter((l) => l.raid).map((l) => l.key), count: S.queue.length, revenge: S.revenge === N });
  return true;
}
// Рассвет: все бегут к месту выхода вдвое быстрее; кто не вышел - не выходит; кто вылезал - тонет назад.
// Побитые (не сломанные) ворота плотники правят даром (правило 24, взял пока: сразу на рассвете); сломанные стоят сломанными.
export function dawn(S, R = RULES) {
  if (!S.isNight) return false;
  S.isNight = false; S.shut = false; S.queue = []; S.dawnT = 0;
  for (const w of S.walkers) {
    if (w.state === 'emerge') setState(S, w, 'sink');
    else if (!R.dawnBurn) { w.noReturn = true; w.oneTrip = true; if (w.state === 'bang') setState(S, w, 'in'); }   // как в Kingdom: остаются, уходят только с добычей
    else if (['in', 'bang', 'grab', 'hit', 'cheer', 'scratch', 'out'].includes(w.state)) { setState(S, w, 'flee'); w.speed = R.fleeSpeed; w.tgt = null; }
  }
  for (const p of S.plots) if (p.state === 'built') p.dmg = 0;
  // логово поднятой земли показывается на рассвете после своей первой вылазки (правило 40)
  for (const l of S.lairs) { if (l.raid && l.land && !l.big && !l.cleared && !l.shown) { l.shown = true; S.events.push({ type: 'shown', lair: l.key }); } l.went = l.raid; l.raid = false; l.sign = false; }
  S.last = { night: S.night, came: S.came, stolen: S.stolen, held: S.held, loot: S.loot.slice(), breach: S.breach.map((b, i) => (b ? i : -1)).filter((i) => i >= 0) };
  S.events.push({ type: 'dawn', ...S.last });
  return true;
}
function setState(S, w, st) { w.state = st; w.t = 0; S.events.push({ type: 'state', id: w.id, state: st }); }
// Выпустить чудика с дороги lane. route - маршрут на сейчас; lair - логово; sea - выходит из моря.
// Маршрут запоминается: землю подняли ночью - чудик идёт, как шёл.
export function spawn(S, lane, route, { lair = '', sea = true, big = false, brute = false } = {}, R = RULES) {
  const w = { id: S.nextId++, lane, lair, sea, big, oneTrip: sea && !big, look: sea ? 'water' : 'forest', route, d: 0, x: route.exit[0], z: route.exit[1], free: false, backD: 0,
    side: route.side !== undefined ? route.side : S.sideOf[lane], need: big ? R.hitsBig : 0,
    state: 'emerge', t: 0, loot: null, hits: 0, speed: R.speed, passed: route.ring < 0, banged: false, tgt: null, retT: 0, trips: 0, noReturn: false, seed: S.nextId * 7 + S.night };
  if (brute && R.brute) { w.brute = true; w.need = R.brute.hits; w.spK = R.brute.spK; }   // 28.11 громила
  S.walkers.push(w); S.came++; S.events.push({ type: 'spawn', id: w.id, lane, lair, brute: !!w.brute });
  return w;
}
// Попадание сторожа (правило 35): третье убивает. Стреляют сторожа и отряд в походе (defense-rules.js)
// 28.11 бумеранг: k - сила попадания в долях попадания лучника (бумеранг духа - 0.5, spirit-rules.js SPIRIT.boom.hit); по умолчанию 1 - как было
export function hitWalker(S, id, R = RULES, k = 1) {
  const w = S.walkers.find((q) => q.id === id); if (!w || ['gone', 'dead', 'burn', 'sink', 'dive', 'emerge'].includes(w.state)) return false;
  w.hits += k; S.events.push({ type: 'shot', id, hits: w.hits });
  if (w.hits >= (w.need || R.hitsToKill)) { die(S, w, 'dead'); return 'dead'; }   // need - своя прочность (защитник логова)
  return 'hit';
}
// Гибель: падает, добыча остаётся лежать на земле (решения Лёши 17:15, 17:17)
function die(S, w, st) {
  if (w.lureG) { const g = S.ground.find((q) => q.id === w.lureG); if (g && g.lureBy === w.id) g.lureBy = 0; w.lureG = 0; }
  // Б3 (тест руками 7): выпавшее у убитого манит чудиков (lure)
  if (w.loot) { S.ground.push({ id: S.groundId++, loot: w.loot, x: w.x, z: w.z, lure: true }); S.events.push({ type: 'drop', id: w.id, loot: w.loot, x: w.x, z: w.z }); w.loot = null; }
  setState(S, w, st);
}

// Положить добычу на землю (выбитый инструмент, очки из сумки): extra - пометки (knock - выбит у жителя, чудики не берут)
export function dropAt(S, loot, x, z, extra = {}) {
  const g = { id: S.groundId++, loot, x, z, ...extra }; S.ground.push(g); S.events.push({ type: 'drop', id: 0, loot, x, z }); return g;
}

// Защитник логова (правило 41): чудик встаёт в устье и бьёт отряд; стоит, пока его не убьют (3 попадания) или он не уйдёт.
// Его ведёт defense-rules.js, шаг ночи его не двигает. route - маршрут его дороги, d - насколько отошёл от устья
export function spawnDefender(S, lane, route, { lair = '', big = false, d = 0.3 } = {}, R = RULES) {
  const w = spawn(S, lane, route, { lair, sea: big, big }, R); S.came--;
  w.state = 'defend'; w.d = Math.min(d, route.len); place(w); w.oneTrip = true;
  return w;
}
// Уйти назад в логово (защитник выбил рогатку, поход кончился)
export function retreat(S, w) { if (w && w.state === 'defend') { w.fled = true; setState(S, w, 'dive'); } }

// ---------------------------------------------------------------- цели (правило 37)

// Порядок внутри кольца: вера у костра - шар у тотема - инструмент со стойки (плотницкая, кузня) - инструмент у жителя - огонь.
const PRIO = { ground: 0, faith: 1, tribute: 1, orb: 2, rackIn: 3, person: 4, fire: 5 };   // tribute - переполненная дань (направление "Дух", spirit.js)
const inRing = (x, z, R) => Math.hypot(x, z) < R.ringR;
// Цель снаружи: первое по дороге между нынешним местом и воротами - склад, стойка его постройки, брошенная тачка, опоздавший житель
function outsideTarget(S, w, list, R) {
  const stop = w.route.ring >= 0 ? w.route.ring - R.gateGap : w.route.len;
  let best = null;
  const consider = (t, reach) => {
    if (inRing(t.x, t.z, R)) return;
    const pr = project(w.route, t.x, t.z, w.d - 0.05, stop); if (!pr || pr.off > reach) return;
    if (!best || pr.d < best.d) best = { ...t, d: pr.d, off: pr.off };
  };
  for (const t of list) if (t.kind === 'store' || t.kind === 'tribute' || t.kind === 'rack' || t.kind === 'cart' || (t.kind === 'person' && !t.safe)) consider(t, R.reachR);
  for (const g of S.ground) if (!g.knock) consider({ kind: 'ground', key: 'ground:' + g.id, gid: g.id, x: g.x, z: g.z }, R.reachR);
  return best;
}
// Цель внутри кольца: упавшая добыча рядом, потом по порядку правила 37; огонь - только когда обнесено всё (правило 44)
function insideTarget(S, w, list, env, R) {
  let g = null, gd = R.pickR;
  const wall = (x, z) => R.wallHolds && ringBlocks(S, w.x, w.z, x, z, R);   // Б4: за стеной - не цель
  for (const q of S.ground) { if (q.knock) continue; const d = Math.hypot(q.x - w.x, q.z - w.z); if (d < gd && !wall(q.x, q.z)) { gd = d; g = q; } }
  if (g) return { kind: 'ground', key: 'ground:' + g.id, gid: g.id, x: g.x, z: g.z, r: 0.35 };
  let best = null, bp = 99, bd = 1e9;
  const side = sideW(S, w);
  for (const t of list) {
    let p = PRIO[t.kind]; if (p === undefined || t.kind === 'ground') continue;
    if (t.kind === 'person' && ((!t.tool && !env.unarmed) || t.safe || !inRing(t.x, t.z, R))) continue;   // внутри у жителя берут только инструмент; на башне - не выбить
    if (t.kind === 'person' && !t.tool && !t.bag) p += 0.6;   // направление "Дух" (Д31, env.unarmed): житель без инструмента - последним, его делают бродягой
    if (t.kind === 'rackIn' && !inRing(t.x, t.z, R)) continue;
    if (wall(t.x, t.z)) continue;
    // Б5 (nearFirst): сторож с луком или копьём и житель с сумкой - в одном ряду с верой и данью, ближний первым (как в Kingdom)
    if (t.kind === 'person' && R.nearFirst && (t.tool || t.bag)) p = PRIO.faith;
    // инструмент у жителя по порядку (правило 37, v3.3): сторож пробитых ворот своей стороны - жители у костра - сторожа других ворот
    else if (t.kind === 'person') p += t.post === 'gate' ? (t.side === side && S.breach[side] ? 0 : 0.2) : 0.1;
    const d = Math.hypot(t.x - w.x, t.z - w.z);
    if (p < bp || (p === bp && d < bd)) { best = t; bp = p; bd = d; }
  }
  if (best) return { ...best, r: best.kind === 'faith' || best.kind === 'tribute' ? R.stealR : best.kind === 'orb' ? 0.7 : best.kind === 'person' ? R.catchR : 0.45 };
  if (env.canDouse && env.canDouse()) return { kind: 'fire', key: 'fire', x: 0, z: 0, r: R.stealR };
  return null;
}
// Цель ещё на месте? (её мог унести другой чудик, житель убежал или выронил)
function stillThere(S, t, list) {
  if (t.kind === 'ground') return S.ground.some((g) => g.id === t.gid);
  if (t.kind === 'fire') return true;
  const q = list.find((x) => x.key === t.key); if (!q) return false;
  t.x = q.x; t.z = q.z; return true;   // житель двигается: цель там, где он сейчас
}
// Взять цель: вернуть добычу или null
function takeTarget(S, w, t, env) {
  if (t.kind === 'ground') { const i = S.ground.findIndex((g) => g.id === t.gid); if (i < 0) return null; const g = S.ground.splice(i, 1)[0]; S.events.push({ type: 'pickup', id: w.id, gid: g.id }); return g.loot; }
  if (t.kind === 'person') return env.hit ? env.hit(t) : null;
  return env.take ? env.take(t) : null;
}

// ---------------------------------------------------------------- шаг

// Шаг ночи (и утра после неё). env: targets() - что можно взять (econ-rules.js nightTargets), take(t), hit(t), canDouse(),
// routes(lane, fromLair) - маршрут дороги сейчас, lairLand(key) - поднята ли земля логова.
// События шага (вышел, встал у ворот, ворота сломаны, украл, исчез, сгорел, костёр потушен) копятся в S.events.
export function step(S, dt, env = {}, R = RULES) {
  if (S.isNight) {
    S.nightT += dt;
    if (!S.shut && S.nightT >= 0) { S.shut = true; S.events.push({ type: 'shut' }); }
    while (S.queue.length && S.queue[0].t - R.emergeS <= S.nightT) {
      const q = S.queue.shift(), l = S.lairs.find((x) => x.key === q.lair) || { land: false, big: false };
      const fromLair = !l.big && l.land, route = env.routes ? env.routes(q.lane, fromLair) : null;
      if (route) spawn(S, q.lane, route, { lair: q.lair, sea: !fromLair, big: l.big, brute: !!q.brute }, R);
    }
  } else if (S.dawnT >= 0) S.dawnT += dt;
  const list = env.targets ? env.targets() : [];
  if (R.lure) lureStep(S, R);
  // 27.11 кольцо: чудика сдвинули между шагами (отброс тараном и вспышкой - sacred.js ramFx) сквозь стену или закрытые ворота -
  // назад, где стоял в конце прошлого шага (у стены и остановится)
  if (RING_SOLID) for (const w of S.walkers) {
    if (w.lx === undefined || (w.lx === w.x && w.lz === w.z) || w.state === 'gone') continue;
    if (ringBlocks(S, w.lx, w.lz, w.x, w.z, R)) { w.x = w.lx; w.z = w.lz; S.events.push({ type: 'wall', id: w.id, moved: true }); }
  }
  const bangers = new Map();
  for (const w of S.walkers) walk(S, w, dt, list, env, R, bangers);
  if (RING_SOLID) for (const w of S.walkers) { w.lx = w.x; w.lz = w.z; }   // 27.11 кольцо: где стоял в конце шага
  // ворота: каждый колотящий снимает dt прочности; сломанные распахнуты, их сторона пробита
  for (const [i, n] of bangers) {
    const p = S.plots[i]; p.dmg += n * dt;
    if (p.dmg >= gateHP(p, R) && (p.state === 'built' || (RING_SOLID && standing(p)))) {   // 27.11 кольцо: ворота на починке тоже ломаются (починка пропала)
      if (p.state === 'building') { S.events.push({ type: 'repairLost', plot: i }); p.repair = false; p.t = 0; }
      p.state = 'broken'; p.level = Math.max(1, p.level); S.events.push({ type: 'broken', plot: i });
      breach(S, i, 'broken');
      for (const w of S.walkers) if (sideW(S, w) === i && w.state === 'bang') { setState(S, w, 'in'); w.passed = true; }
    }
  }
  // сгорание: кто не скрылся за burnAfter секунд от начала рассвета
  if (!S.isNight && S.dawnT >= R.burnAfter) for (const w of S.walkers) if (w.state === 'flee') { die(S, w, 'burn'); S.events.push({ type: 'burn', id: w.id }); }
  if (S.walkers.length > 80) S.walkers = S.walkers.filter((w) => w.state !== 'gone');
}
// Б3 (тест руками 7): кто бежит к выпавшей добыче. Свободную (без g.lureBy; g.by - чужая пометка: ребёнок или дух несут) берёт ближний живой чудик в lureR: без добычи, сам не
// занят другой, не защитник логова, и между ними нет стены. Занятая освобождается, если взявший погиб или передумал
const LURE_ST = ['in', 'bang', 'scratch', 'cheer', 'out'];
const lureable = (w) => LURE_ST.includes(w.state) && !w.loot && !w.lureG;
function lureStep(S, R) {
  for (const g of S.ground) {
    if (!g.lure || g.knock) continue;
    if (g.lureBy) { const w = S.walkers.find((q) => q.id === g.lureBy); if (w && w.lureG === g.id && (LURE_ST.includes(w.state) || w.state === 'grab') && !w.loot) continue; g.lureBy = 0; }   // хватает (grab) - пометка держится
    let best = null, bd = R.lureR;
    for (const w of S.walkers) {
      if (!lureable(w)) continue;
      const d = Math.hypot(g.x - w.x, g.z - w.z);
      if (d < bd && !(R.wallHolds && ringBlocks(S, w.x, w.z, g.x, g.z, R))) { bd = d; best = w; }
    }
    if (best) { g.lureBy = best.id; best.lureG = g.id; S.events.push({ type: 'lure', id: best.id, gid: g.id }); }
  }
}
// шаг к выпавшей добыче: true - шаг сделан (дальше walkStep не идёт)
function lureMove(S, w, dt, R) {
  const g = S.ground.find((q) => q.id === w.lureG);
  if (!g || w.loot || g.lureBy !== w.id || !LURE_ST.includes(w.state)) { if (g && g.lureBy === w.id) g.lureBy = 0; w.lureG = 0; return false; }
  if (w.state !== 'in') { if (w.state === 'out' && w.free === false) w.backD = w.d; setState(S, w, 'in'); }
  if (!w.free) { w.free = true; w.backD = w.d; }
  if (w.chasing) { w.chasing = false; w.speed = R.speed; }
  w.tgt = { kind: 'ground', key: 'ground:' + g.id, gid: g.id, x: g.x, z: g.z, r: 0.35 }; w.retT = R.retargetS;
  if (moveTo(w, g.x, g.z, 0.35, dt)) setState(S, w, 'grab');
  return true;
}
// 27.11 кольцо: обход для чудика с прямой дороги к достроенной глухой стене - маршрут на сейчас (env.routes: уже в обход),
// встаёт на него в ближайшей точке до ворот. true - встал
function reroute(S, w, env, R) {
  if (!env.routes) return false;
  const rt = env.routes(w.lane, !w.sea);
  if (!rt || rt === w.route || !(rt.side >= 0) || rt.side === sideW(S, w) || rt.ring < 0) return false;
  const pr = project(rt, w.x, w.z, 0, rt.ring - R.gateGap); if (!pr || pr.off > 1.0) return false;
  w.route = rt; w.side = rt.side; w.d = pr.d; w.tgt = null; w.retT = 0; w.free = false; place(w);
  S.events.push({ type: 'reroute', id: w.id, side: rt.side });
  return true;
}
function breach(S, i, why) { if (S.breach[i]) return; S.breach[i] = true; S.events.push({ type: 'breach', plot: i, why }); }
// где чудик сейчас: на дороге - по маршруту
const _pt = { x: 0, z: 0, dx: 0, dz: 1 };
function place(w) { if (!w.free) { pointAt(w.route, w.d, _pt); w.x = _pt.x; w.z = _pt.z; } }
// двигаться напрямую к точке; true - дошёл (на r)
function moveTo(w, x, z, r, dt) {
  const dx = x - w.x, dz = z - w.z, d = Math.hypot(dx, dz), s = w.speed * (w.spK || 1) * dt;
  if (d <= r + 1e-9) return true;
  const go = Math.min(d - r, s); w.x += dx / d * go; w.z += dz / d * go;
  return d - go <= r + 1e-9;
}
// путь наружу: за кольцом - к точке, где сошёл с дороги, потом по дороге к выходу. true - дошёл до выхода
function moveOut(w, dt) {
  if (w.free) {
    pointAt(w.route, w.backD, _pt);
    if (moveTo(w, _pt.x, _pt.z, 0.02, dt)) { w.free = false; w.d = w.backD; }
    return false;
  }
  w.d -= w.speed * (w.spK || 1) * dt; if (w.d <= 0) { w.d = 0; place(w); return true; }
  place(w); return false;
}
// Б4: шаг вне дороги (free) не проходит сквозь стену. Пересёк построенный участок вне проёма (или закрытые ворота) -
// встаёт у стены со своей стороны (скользит вдоль неё); цель, к которой шёл, пересматривается
function walk(S, w, dt, list, env, R, bangers) {
  const x0 = w.x, z0 = w.z, was = w.free, pass0 = w.passed;
  walkStep(S, w, dt, list, env, R, bangers);
  if (!R.wallHolds || !(was || w.free) || pass0 !== w.passed || (x0 === w.x && z0 === w.z) || !ringBlocks(S, x0, z0, w.x, w.z, R)) return;
  const inside = Math.hypot(x0, z0) < R.ringR, r = Math.hypot(w.x, w.z) || 1, k = (inside ? R.ringR - 0.06 : R.ringR + 0.06) / r;
  w.x *= k; w.z *= k;
  if (ringBlocks(S, x0, z0, w.x, w.z, R)) { w.x = x0; w.z = z0; }   // хорда снаружи: шаг не делается
  if (w.tgt && w.tgt.kind !== 'road') { w.tgt = null; w.retT = 0; }
  S.events.push({ type: 'wall', id: w.id });
}
function walkStep(S, w, dt, list, env, R, bangers) {
  w.t += dt;
  const st = w.state;
  if (st === 'gone' || st === 'defend') return;   // защитника логова ведёт defense-rules.js
  if (st === 'emerge') { if (w.t >= R.emergeS) setState(S, w, 'in'); return; }
  if (st === 'sink') { if (w.t >= R.emergeS * 0.5) setState(S, w, 'gone'); return; }
  if (st === 'dive') { if (w.t >= (w.fled ? R.diveRunS : R.diveS)) { setState(S, w, 'gone'); S.events.push({ type: 'gone', id: w.id }); } return; }
  if (st === 'dead') { if (w.t >= R.deadS) setState(S, w, 'gone'); return; }
  if (st === 'burn') { if (w.t >= R.burnS) setState(S, w, 'gone'); return; }
  if (st === 'bang') { if (sees(w, env.spirit && env.spirit(), R)) { setState(S, w, 'in'); return; } const k = sideW(S, w); bangers.set(k, (bangers.get(k) || 0) + (w.brute && R.brute ? R.brute.bang : 1)); return; }
  if (st === 'grab' || st === 'hit') {
    const sp = w.tgt && w.tgt.kind === 'spirit' && env.spirit ? env.spirit() : null;
    if (w.t < (st === 'grab' ? R.grabS : sp ? sp.windup : R.hitS)) return;
    const t = w.tgt; w.tgt = null;
    // дух (направление "Дух"): удар достаёт, если он не ушёл дальше reach за замах; выбитые очки падают - чудик их хватает
    if (t && t.kind === 'spirit') { if (sp && Math.hypot(sp.x - w.x, sp.z - w.z) < sp.reach && env.hitSpirit && !ringBlocks(S, w.x, w.z, sp.x, sp.z, R)) { env.hitSpirit(w); w.stunT = sp.stun || 0; w.calmT = sp.again || 0; } w.retT = 0; setState(S, w, 'in'); return; }
    // костёр: тушит, если обнесено всё (правило 44)
    if (t && t.kind === 'fire') { if (env.canDouse && env.canDouse() && !S.lost) { S.lost = true; S.events.push({ type: 'lost', id: w.id }); w.noReturn = true; setState(S, w, 'cheer'); } else setState(S, w, 'in'); return; }
    // житель: удар достаёт, только если он ещё рядом (убежал за время замаха - мимо)
    const ok = t && stillThere(S, t, list) && (t.kind !== 'person' || Math.hypot(t.x - w.x, t.z - w.z) < (w.passed ? 1.0 : R.reachR + 0.3))
      && !(RING_SOLID && t.kind === 'person' && ringBlocks(S, w.x, w.z, t.x, t.z, R));   // 27.11 кольцо: житель ушёл за стену за время замаха - мимо
    // Б5: копьё держит knock.spear ударов - удар засчитан, инструмент ещё в руках
    if (ok && t.kind === 'person' && t.toolKind && R.knock && (R.knock[t.toolKind] || 1) > 1) {
      S.knocks = S.knocks || {}; const n = (S.knocks[t.p] || 0) + 1;
      if (n < R.knock[t.toolKind]) { S.knocks[t.p] = n; S.events.push({ type: 'knockHit', p: t.p, n, need: R.knock[t.toolKind], id: w.id }); setState(S, w, 'in'); return; }
      delete S.knocks[t.p];
    }
    let loot = ok ? takeTarget(S, w, t, env) : null;
    // Б5: выбитый инструмент падает на землю у жителя; чудик его не уносит и дальше идёт за следующим
    // тест руками 6, Б2 (hitSteps): не падает - чудик уносит его как добычу
    if (loot && t.kind === 'person' && loot.kind === 'tool' && R.toolDrop && !R.hitSteps && w.passed) { dropAt(S, loot, t.x, t.z, { knock: true }); loot = null; }
    if (loot) {
      w.loot = loot; if (R.lootSpeed) w.speed = R.lootSpeed;   // с добычей уходит быстрее
      S.events.push({ type: 'stolen', id: w.id, loot, lane: w.lane, x: w.x, z: w.z });
      // пляшет редко: унёс добычу, шанс 0.15, и рядом (на той же стороне) никто не пляшет
      const side = sideW(S, w), r = rng(w.seed * 13 + w.trips)();
      if (r < R.cheerP && !S.walkers.some((q) => q !== w && q.state === 'cheer' && sideW(S, q) === side)) setState(S, w, 'cheer');
      else setState(S, w, 'out');
    } else setState(S, w, 'in');   // цель пропала: дальше по порядку
    return;
  }
  if (w.lureG && lureMove(S, w, dt, R)) return;   // Б3 (тест руками 7): бежит к выпавшей добыче
  if (st === 'cheer') { if (w.t >= R.cheerS) setState(S, w, 'out'); return; }
  if (st === 'scratch') { if (w.t >= R.scratchS) { w.noReturn = true; setState(S, w, 'out'); } return; }
  if (st === 'out' || st === 'flee') {
    if (moveOut(w, dt)) {
      if (w.loot) { S.stolen++; S.loot.push(w.loot); S.events.push({ type: 'carried', id: w.id, loot: w.loot }); w.loot = null; }
      if (st === 'flee' || w.oneTrip || w.noReturn || !S.isNight) { w.fled = st === 'flee'; setState(S, w, 'dive'); return; }
      w.trips++; w.passed = w.route.ring < 0; w.speed = R.speed; setState(S, w, 'in');   // логово на суше и большое: назад за новым (правило 37)
    }
    return;
  }
  // ---- идёт к деревне ('in') ----
  if (w.calmT > 0) w.calmT -= dt;
  if (w.stunT > 0) { w.stunT -= dt; return; }   // оглушён после удара по духу
  w.retT -= dt;
  if (env.spirit && spiritStep(S, w, env.spirit(), dt, R, list, env)) return;
  if (!env.spirit && (lateChase(S, w, list, dt, R) || returnToRoad(w, dt))) return;   // 28.11 опоздавший (без духа - проверки)
  if (!w.passed) {
    // снаружи: по дороге к ближайшей добыче на пути или к воротам своей стороны
    if (!w.tgt || w.retT <= 0) { w.tgt = outsideTarget(S, w, list, R); w.retT = R.retargetS; }
    const stop = w.route.ring - R.gateGap, goal = w.tgt ? Math.min(w.tgt.d, stop) : stop;
    w.d = Math.min(goal, w.d + w.speed * (w.spK || 1) * dt); place(w);
    if (w.tgt && w.d >= w.tgt.d - 1e-6) {
      if (!stillThere(S, w.tgt, list)) { w.tgt = null; w.retT = 0; return; }
      setState(S, w, w.tgt.kind === 'person' || w.tgt.kind === 'cart' ? 'hit' : 'grab'); return;
    }
    if (w.d >= stop - 1e-6) {
      const side = sideW(S, w), p = S.plots[side];
      // 27.11 кольцо: глухую стену достроили, пока чудик шёл прямой дорогой (вышел, когда её не было) - в обход к воротам, как те,
      // кто вышел после (siege.js routeOf); без маршрутов (проверки) - как было
      if (RING_SOLID && blindWall(p) && standing(p) && reroute(S, w, env, R)) return;
      const closed = RING_SOLID ? standing(p) : p && p.state === 'built';
      if (closed && S.shut) { setState(S, w, 'bang'); if (!w.banged) { w.banged = true; S.held++; S.events.push({ type: 'bang', id: w.id, plot: side }); } return; }
      // 27.11 кольцо: день (рассвет без сгорания) - ворота стоят, внутрь не пускают: чешет голову и уходит пустым
      if (closed) { w.noReturn = true; setState(S, w, 'scratch'); S.events.push({ type: 'gateHeld', id: w.id, plot: side }); return; }
      // ворот нет, строятся или сломаны: проходит - сторона пробита (правило 37, решение 17:55)
      w.passed = true; if (p) breach(S, side, p.state === 'broken' ? 'broken' : 'open');
      w.d = Math.min(w.route.len, w.route.ring + 0.05); place(w);
    }
    return;
  }
  // внутри кольца: напрямую к цели
  if (!w.free) { w.free = true; w.backD = Math.max(0, w.route.ring >= 0 ? w.route.ring : 0); place(w); }
  if (!w.tgt || w.retT <= 0 || !stillThere(S, w.tgt, list)) { w.tgt = insideTarget(S, w, list, env, R); w.retT = R.retargetS; }
  if (!w.tgt) { setState(S, w, 'scratch'); return; }   // брать нечего
  if (moveTo(w, w.tgt.x, w.tgt.z, w.tgt.r, dt)) setState(S, w, w.tgt.kind === 'person' ? 'hit' : 'grab');
}

// ---------------------------------------------------------------- дух (направление "Дух", решение Лёши 04:45)
// Дух - главная цель: кто видит его на своей стороне кольца (оба снаружи или оба внутри), идёт за ним бегом погони.
// Стены держат: дух внутри кольца, чудик снаружи - не видит (идёт к воротам). Выбил очки - сперва хватает монету рядом.
// sp - spirit-rules.js chaseInfo: { x, z, sight, speed, catchR, windup, reach, grabR } или null
// Стена между точками? Отрезок пересекает кольцо на построенном (или сломанном) участке вне проёма его ворот. Сломанные ворота
// и ворота днём - проём; непостроенный участок - дыра. Пункт 33 списка Лёши 26.11: чудики шли и били сквозь частокол
export function ringBlocks(S, x0, z0, x1, z1, R = RULES) {
  const dx = x1 - x0, dz = z1 - z0, A = dx * dx + dz * dz, B = 2 * (x0 * dx + z0 * dz), C = x0 * x0 + z0 * z0 - R.ringR * R.ringR, D = B * B - 4 * A * C;
  if (A < 1e-12 || D <= 0) return false;
  const q = Math.sqrt(D), t0 = (-B - q) / (2 * A);
  for (const t of [t0, (-B + q) / (2 * A)]) {
    if (t < 0 || t > 1) continue;
    const a = wrap(Math.atan2(z0 + dz * t, x0 + dx * t));
    for (const p of S.plots) {
      if (wrap(a - p.a0) >= p.a1 - p.a0) continue;
      // 27.11 кольцо (RING_SOLID): стена - и на починке; глухая - без проёма; стоящие ворота внутрь закрыты всегда (t0 - вход
      // в круг), наружу - ночью, как было; сломанные - проём
      if (RING_SOLID) {
        if (!p.land || !(p.state === 'built' || p.state === 'broken' || standing(p))) break;   // не построен или строится впервые - дыра
        const d = Math.abs(Math.atan2(Math.sin(a - p.angle), Math.cos(a - p.angle))) * R.ringR;
        if (d > 0.5 || (blindWall(p) && p.state !== 'broken')) return true;
        if (p.state !== 'broken' && (t === t0 || S.shut)) return true;
        break;
      }
      if (!p.land || (p.state !== 'built' && p.state !== 'broken')) break;
      const d = Math.abs(Math.atan2(Math.sin(a - p.angle), Math.cos(a - p.angle))) * R.ringR;
      if (d > 0.5 || (p.state === 'built' && S.shut)) return true;   // вне проёма или ворота закрыты
      break;
    }
  }
  return false;
}
function sees(w, sp, R) {
  if (!sp || w.loot || w.calmT > 0) return false;   // calmT - пауза после удара: к духу не идёт, берёт, что лежит
  const spIn = Math.hypot(sp.x, sp.z) < R.ringR;
  if (spIn !== !!w.passed) return false;
  return Math.hypot(sp.x - w.x, sp.z - w.z) < (w.chasing ? sp.lose || sp.sight : sp.sight);   // увидел с 6, теряет дальше 9 (Д30)
}
// Б1: житель внутри кольца ближе villR, которого можно ударить (не на башне, не за стеной; с инструментом, сумкой или -
// с духом (env.unarmed) - любой). Уже выбранный держится, пока не дальше villR x 1.5
function villagerNear(S, w, list, env, R) {
  let best = null, bd = R.villR;
  for (const t of list) {
    if (t.kind !== 'person' || t.safe || !inRing(t.x, t.z, R) || (!t.tool && !t.bag && !env.unarmed)) continue;
    const d = Math.hypot(t.x - w.x, t.z - w.z), keep = w.tgt && w.tgt.kind === 'person' && w.tgt.key === t.key ? 1.5 : 1;
    if (d < bd * keep && !(R.wallHolds && ringBlocks(S, w.x, w.z, t.x, t.z, R))) { best = t; bd = d / keep; }
  }
  return best;
}
function spiritStep(S, w, sp, dt, R, list = [], env = {}) {
  const stop = () => { if (w.chasing) { w.chasing = false; w.speed = R.speed; if (w.tgt && w.tgt.kind === 'spirit') w.tgt = null; w.retT = 0; } };
  if (!sp) { stop(); return lateChase(S, w, list, dt, R) || returnToRoad(w, dt); }
  // монета на земле рядом: снаружи - хватает сам, внутри - обычный выбор цели (упавшее рядом идёт первым)
  if (w.free || w.passed) {
    let g = null, gd = sp.grabR; for (const q of S.ground) { if (q.knock) continue; const d = Math.hypot(q.x - w.x, q.z - w.z); if (d < gd && !(R.wallHolds && ringBlocks(S, w.x, w.z, q.x, q.z, R))) { gd = d; g = q; } }
    if (g) { stop(); if (w.passed) return false; w.tgt = { kind: 'ground', key: 'ground:' + g.id, gid: g.id, x: g.x, z: g.z, r: 0.35 }; if (moveTo(w, g.x, g.z, 0.35, dt)) setState(S, w, 'grab'); return true; }
  }
  if (sees(w, sp, R) && !ringBlocks(S, w.x, w.z, sp.x, sp.z, R)) {
    if (!w.free) { w.free = true; w.backD = w.d; }
    // Б1 (тест руками 6): внутри кольца житель на пути - цель вместо духа
    const v = w.passed && R.villR > 0 ? villagerNear(S, w, list, env, R) : null;
    if (v) {
      if (!(w.tgt && w.tgt.kind === 'person' && w.tgt.key === v.key)) S.events.push({ type: 'villGrab', id: w.id, p: v.p });
      w.chasing = false; w.speed = R.speed; w.tgt = { ...v, r: R.catchR };
      if (moveTo(w, v.x, v.z, R.catchR, dt)) setState(S, w, 'hit');
      return true;
    }
    w.chasing = true; w.speed = sp.speed; w.tgt = { kind: 'spirit', key: 'spirit', x: sp.x, z: sp.z, r: sp.catchR };
    if (moveTo(w, sp.x, sp.z, sp.catchR, dt)) setState(S, w, 'hit');
    return true;
  }
  stop();
  return lateChase(S, w, list, dt, R) || returnToRoad(w, dt);
}
// 28.11 опоздавший снаружи (R.lateR): ближний житель не на посту за кольцом, без стены между. true - чудик занят им
function lateChase(S, w, list, dt, R) {
  if (!R.lateR || w.passed || !S.isNight) return false;
  let best = null, bd = R.lateR;
  for (const t of list) {
    if (t.kind !== 'person' || t.safe || t.post || t.raid || inRing(t.x, t.z, R)) continue;   // отряд в походе дерётся по defense-rules.js
    const d = Math.hypot(t.x - w.x, t.z - w.z); if (d >= bd || ringBlocks(S, w.x, w.z, t.x, t.z, R)) continue;
    bd = d; best = t;
  }
  if (!best) return false;
  if (!w.free) { w.free = true; w.backD = w.d; }
  if (!(w.tgt && w.tgt.key === best.key)) S.events.push({ type: 'lateChase', id: w.id, p: best.p });
  w.tgt = { ...best, r: R.catchR };
  if (moveTo(w, best.x, best.z, R.catchR, dt)) setState(S, w, 'hit');
  return true;
}
// снаружи, сошёл с дороги за духом и потерял его: назад на дорогу, где сошёл
function returnToRoad(w, dt) {
  if (!w.free || w.passed) return false;
  // пункт 15 списка Лёши 26.11: было - назад в точку, где сошёл с дороги. Теперь - на дорогу в ближайшей точке не раньше той
  const stop = w.route.ring >= 0 ? w.route.ring - RULES.gateGap : w.route.len, pr = project(w.route, w.x, w.z, Math.min(w.backD, stop), stop), d = pr ? pr.d : w.backD;
  pointAt(w.route, d, _pt); const x = _pt.x, z = _pt.z;
  w.tgt = { kind: 'road', key: 'road', x, z };
  if (moveTo(w, x, z, 0.02, dt)) { w.free = false; w.d = d; w.backD = d; w.tgt = null; w.retT = 0; }
  return true;
}

// ---------------------------------------------------------------- сохранение

// В память идут ворота (построенные и сломанные), номер ночи и кто ходил прошлой ночью; чудики текущей ночи - нет.
// Стройка в процессе сохраняется стройкой (пункт 2 теста: раньше - готовой, и после перезагрузки частокол "строился сам"):
// вера за неё уже отдана, после загрузки работа снова встаёт в очередь плотникам. v: 3; запись v: 2 (только построенные) читается.
// Разорённые и показавшиеся логова, месть - только если есть (запись без них та же, что раньше)
export function serialize(S) {
  const o = { v: 3, night: S.night, built: S.plots.filter((p) => p.state === 'built' || (p.state === 'building' && p.repair)).map((p) => p.i), broken: S.plots.filter((p) => p.state === 'broken').map((p) => p.i), went: S.lairs.filter((l) => l.went).map((l) => l.key) };
  const bl = S.plots.filter((p) => p.state === 'building' && !p.repair).map((p) => p.i); if (bl.length) o.building = bl;
  const cl = S.lairs.filter((l) => l.cleared).map((l) => l.key), sh = S.lairs.filter((l) => l.shown && !l.cleared).map((l) => l.key);
  if (cl.length) o.cleared = cl; if (sh.length) o.shown = sh; if (S.revenge > S.night) { o.revenge = S.revenge; if (S.revengeSide >= 0) o.revengeSide = S.revengeSide; }
  const lv = S.plots.filter((p) => p.level >= 2).map((p) => [p.i, p.level]); if (lv.length) o.levels = lv;   // уровни ворот выше первого
  return o;
}
export function deserialize(S, data) {
  if (!data || (data.v !== 2 && data.v !== 3)) return false;
  S.night = Math.max(0, data.night | 0);
  for (const i of data.built || []) if (S.plots[i]) { S.plots[i].state = 'built'; S.plots[i].level = 1; S.plots[i].t = RULES.buildS; }
  for (const i of data.broken || []) if (S.plots[i]) { S.plots[i].state = 'broken'; S.plots[i].level = 1; }
  for (const i of data.building || []) if (S.plots[i]) { const p = S.plots[i]; p.state = 'building'; p.t = 0; p.need = RULES.buildS; p.repair = false; p.dmg = 0; }
  for (const k of data.went || []) { const l = S.lairs.find((q) => q.key === k); if (l) l.went = true; }
  for (const k of data.cleared || []) { const l = S.lairs.find((q) => q.key === k); if (l) l.cleared = true; }
  for (const k of data.shown || []) { const l = S.lairs.find((q) => q.key === k); if (l) l.shown = true; }
  if (data.revenge) { S.revenge = data.revenge | 0; if (data.revengeSide >= 0) S.revengeSide = data.revengeSide | 0; }
  for (const [i, lv] of data.levels || []) if (S.plots[i] && S.plots[i].level >= 1) S.plots[i].level = Math.min(RULES.gateMax, lv | 0);
  return true;
}
// Короткий снимок для проверок и отладки
export function summary(S) {
  const by = {}; for (const w of S.walkers) if (w.state !== 'gone') by[w.state] = (by[w.state] || 0) + 1;
  return { night: S.night, isNight: S.isNight, t: +S.nightT.toFixed(1), dawnT: +S.dawnT.toFixed(1), came: S.came, stolen: S.stolen, held: S.held, queued: S.queue.length, lost: S.lost,
    walkers: by, carrying: S.walkers.filter((w) => w.loot && w.state !== 'gone').length, ground: S.ground.length, breach: S.breach.map((b, i) => (b ? i : -1)).filter((i) => i >= 0),
    lairs: S.lairs.map((l) => ({ key: l.key, land: l.land, raid: l.raid, sign: l.sign, went: l.went, shown: l.shown, cleared: l.cleared })),
    plots: S.plots.map((p) => ({ i: p.i, land: p.land, state: p.state, dmg: +p.dmg.toFixed(1) })), last: S.last };
}
