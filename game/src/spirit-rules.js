// Правила духа (направление "Дух", решения Лёши 26.11 04:41 и 04:45): игрок - дух, которому молятся. Дух ходит по суше,
// сам собирает дань с построек и тратит очки там, где стоит, по слотам - как монарх в Kingdom Two Crowns.
// Здесь только числа и логика, без three.js и страницы: проверяется на голом node (game/tests/spirit.test.mjs).
// Картинка, ввод и склейка с игрой - spirit.js. Числа сверены с 2026-11-26_research-kingdom-controls.md (дальше - "иссл.").
//
// Как устроено:
// - дух (createSpirit): место, кошелёк (тот же объект, что ctx.faith: { n }), выносливость бега, жив ли;
// - источник дани (source): { key, x, z, n, max } - здание добычи, костёр, тотем. Сверх max дань падает на землю (addTribute
//   возвращает лишнее); дух рядом забирает по одному очку, пока есть место в кошельке (collect);
// - место (place): { key, need } - кружок, стойка, ворота, логово, бурлящая вода. Удержание пробела - очки по одному уходят
//   в кружки (pressStep); полны - покупка. Отпустил раньше - внесённое ждёт, пока дух в 2 ед.; ушёл - высыпается (Д16);
// - короткое нажатие - очко падает на землю (тоже по иссл.: в Kingdom так нанимают бродяг и делятся);
// - удар чудика выбивает очки на землю; удар при пустом кошельке - дух уничтожен (проигрыш).

// Выключатель направления "Дух" - одно место на всю игру. false - старая игра (бог нажимает, где угодно).
// Для сравнения без пересборки: адрес с ?spirit=0 - старая игра, ?spirit=1 - дух.
export const SPIRIT_DEFAULT = true;
export const SPIRIT_ON = (() => { try { const q = globalThis.location ? globalThis.location.search : ''; if (/[?&]spirit=0/.test(q)) return false; if (/[?&]spirit=1/.test(q)) return true; } catch (err) { /* нет адреса - node */ } return SPIRIT_DEFAULT; })();
// 27.11 вождь: облик духа - полупрозрачный светящийся вождь племени (модель жителя с короной из перьев и плащом, life.js
// chiefGear) вместо бесформенного сгустка. Только картинка (spirit.js): ход, радиусы, оплата и всё прочее - как было.
// false - как было (сгусток). Для сравнения без пересборки: ?chief=0 - сгусток, ?chief=1 - вождь
export const SPIRIT_CHIEF = (() => { try { const q = globalThis.location ? globalThis.location.search : ''; if (/[?&]chief=0/.test(q)) return false; if (/[?&]chief=1/.test(q)) return true; } catch (err) { /* нет адреса - node */ } return true; })();

// 28.11 бумеранг (решение Лёши 28.11 10:01, отзыв "ночью скучновато, хочется больше влиять на защиту"): дух сам кидает
// призрачный бумеранг в ближнего чудика - автоатака, кнопки нет. Бьёт вполсилы лучника, "пока больше для вида и фана".
// false - как было (дух не дерётся). Для сравнения без пересборки: ?boom=0 - без бумеранга, ?boom=1 - с ним
export const BOOM_ON = (() => { try { const q = globalThis.location ? globalThis.location.search : ''; if (/[?&]boom=0/.test(q)) return false; if (/[?&]boom=1/.test(q)) return true; } catch (err) { /* нет адреса - node */ } return true; })();

// Все числа духа - здесь. [проба] - менять свободно. Единицы - наши: ед. острова и секунды игры.
// Источник чисел - спецификация Fable 2026-11-26_spec-spirit.md (поправка 4.0, таблица "Числа", правила Д1-Д33); где её нет -
// исследование 2026-11-26_research-kingdom-controls.md ("иссл."). Черновик брифа (шаг 0.9, кошелёк 40, удар 3) заменён ими.
export const SPIRIT = {
  // ход (Д6-Д8, решение 04:45): шаг медленнее чудика (0.45), бег быстрее погони (0.80), выносливость конечна
  walk: 0.40,           // [проба, прогон]
  run: 1.5,             // [прогон баланса 26.11; было 1.25] при 1.25 день уходил на ходьбу, средний бот не побеждал
  stamina: 12,          // секунд бега [прогон баланса 26.11; было 10]
  regenWalk: 10,        // до полной шагом, с [прогон баланса 26.11; было 16]: средняя скорость 1.0 ед./с вместо 0.73
  regenStand: 5,        // до полной стоя, с [прогон баланса 26.11; было 8]
  tiredS: 3, tiredSpeed: 0.30,   // выдохся: 3 с идёт 0.30 и не бежит, потом бег с тем, что накопилось (Д8)
  firstPrayerS: 8,      // рождение (решение 05:04): первая молитва у истукана, с [взял пока: 8 с, первый шар тотема - 48 с]
  birthS: 2.5,          // материя вытекает из истукана и собирается, с
  landY: 0.12,          // суша: выше этой высоты; через воду дух не ходит (Д10)
  gateGap: 0.5,         // дух проходит частокол только в проёме ворот (полуширина, ед.), ворота для него открыты всегда (Д10)
  // кошелёк (Д11): ровно 40, 41-е очко не втягивается
  wallet: 40,
  // дань (Д22, Д23): предел хранения у постройки = дневная добыча, в очках. Сверх - на землю у склада
  store: { sawmill: 12, fishery: 12, oakmill: 24, field: 18, mill: 36, stand: 6, fire: 10, totem: 3 },
  oakEvery: 25,         // дубовая лесопилка: колода раз в 25 с, было 15 (Д23; econ-rules.js prod.oakmill.spiritEvery)
  takeR: 1.5,           // забирает дань, подойдя на 1.5 к складу
  takeEvery: 0.12,      // по очку раз в 0.12 с
  spillR: 0.8,          // лишнее падает в 0.4-0.8 от склада
  // трата (Д3, Д14-Д17)
  tapS: 0.25,           // короче - бросок очка (на отпускание); дольше у места - оплата
  payEvery: 0.35,       // очко в кружок раз в 0.35 с
  payR: 1.2,            // платит в 1.2 ед. от знака места
  signR: 2.0,           // знак и кружки видны с 2.0 ед.
  keepR: 2.0, keepS: 3, // недоплата ждёт, пока дух в 2.0 ед.; ушёл - через 3 с высыпается на землю у места (Д16)
  // земля (Д19, Д20, Д22)
  dropAhead: 0.6,       // бросок - в 0.6 ед. перед духом
  pickR: 1.0,           // с земли втягивает с 1.0 ед.
  pickDelay: 1.6,       // своё брошенное не втягивает 1.6 с (иначе бросок сразу возвращается) [взял пока]
  coinLife: 0,          // лежащие очки не исчезают (Д19; 0 - выкл.). Иссл.: в Kingdom исчезают - не берём
  hireR: 1.5,           // бродяга берёт очко в 1.5 ед. от себя, если есть место в доме (Д20)
  // удар (Д26-Д28): 1 очко в ночи 1-2, 2 - в 3-6, 3 - с 7-й; чудик большого логова +1. Неуязвимости нет (иссл. 5)
  // [прогон баланса 26.11, довод: было 2 с 4-й ночи] перебор по одной ручке - средний бот 13/20 (65%), гибель на 3-7-й ночи
  // [перенос Kingdom; было 1-2-3 по ночам и +1 у большого логова] жадный выбивает 1 монету за удар, хватает её и уходит:
  // удар частый и мелкий, пачка из N чудиков стоит N очков, а не весь кошелёк
  // чудик большого логова (как крупный жадный: урон 5-10 монет) выбивает на 2 больше
  knock: [[1, 1]], knockBig: 2,
  hitCool: 0,
  scatter: 0.8,         // выбитое падает в 0.8 ед. от духа
  knockNoPick: 2.0,     // выбитое дух не втягивает 2 с: ударивший успевает схватить (Д26) [взял пока]
  mercyNights: 2,       // [перенос Kingdom; было 1] первые две ночи: удар по пустому кошельку гасит духа до рассвета, а не убивает (Д28). В прогонах F треть гибелей - на 2-й ночи, до первой стражи
  lowWarn: 3,           // на закате при кошельке меньше 3 - предупреждение в тексте колокола (Д28)
  // 28.11 бумеранг [проба, взял пока - кроме hit: его назвал Лёша]
  boom: {
    range: 3.0,         // берёт в цель ближнего чудика не дальше 3.0 (лучник с земли достаёт на 3.5, defense-rules.js range)
    every: 2.5,         // от броска до броска 2.5 с (вместе с замахом) - как выстрел лучника (defense-rules.js reload); следующий - не раньше, чем бумеранг вернулся
    hit: 0.5,           // попадание - половина попадания лучника (Лёша: "в пол урона лучника"): обычного чудика валят 4 броска, большого - 6
    windS: 0.35,        // замах перед броском, с (за это время клип броска доходит до выброса руки)
    speed: 7,           // летит туда и обратно 7 ед./с (стрела - 9): на полную дальность и назад - меньше секунды
    catchR: 0.3,        // вернулся: ближе 0.3 к духу - в руке
    maxS: 2.5,          // дольше 2.5 с за целью не гонится - поворачивает назад
    calmS: 3,           // чудиков рядом нет 3 с - бумеранг снова на спине (картинка, spirit.js)
  },
  // чудики и дух (Д30)
  chase: {
    sight: 6.0,         // видит духа с 6 ед.
    lose: 9.0,          // гонится, пока дальше 9 не ушёл
    // [перенос Kingdom; было 1.0] бег жадного 2.8 при галопе 3.6 (0.78): при беге духа 1.5 - 1.15
    speed: 1.15,
    catchR: 0.5,        // подошёл - замах
    windup: 0.45,       // замах (= siege-rules hitS; 27.11 Лёша: моментально, как в Kingdom - было 1.3)
    reach: 1.2,         // к концу замаха дух ближе 1.2 - удар
    grabR: 1.4,         // выбитое очко рядом чудик хватает раньше, чем снова бить
    // [перенос Kingdom] после удара жадный оглушён 1-2 с и 12 с не нападает снова (ночь 75 с; на нашу 100 с - 16 с)
    stun: 1.5, again: 16,
  },
};
// сколько выбивает удар в ночь N (big - чудик большого логова)
export function knockOf(N, big = false, R = SPIRIT) { let k = R.knock[0][1]; for (const [n, v] of R.knock) if (N >= n) k = v; return k + (big ? R.knockBig : 0); }

const hyp = Math.hypot;

// ---------------------------------------------------------------- дух
// wallet - объект кошелька { n } (в игре ctx.faith), x, z - где появился
export function createSpirit({ x = 0, z = 0, wallet = { n: 0 } } = {}, R = SPIRIT) {
  return { x, z, vx: 0, vz: 0, wallet, max: R.wallet, alive: true, stamina: R.stamina, tired: false, running: false,
    hitT: -1e9, t: 0, takeT: 0, slots: {}, press: null, dropT: 0, tiredT: 0, out: false, events: [] };
}
export const room = (sp) => Math.max(0, sp.max - sp.wallet.n);

// Ход за dt. ix, iz - направление по земле (уже повёрнутое по экрану), длина не важна; run - Shift.
// can(x, z, x0, z0) - можно ли шагнуть из (x0, z0) в (x, z): суша, частокол. Нельзя - скользит вдоль по одной оси, потом стоит
export function move(sp, ix, iz, run, dt, can, R = SPIRIT) {
  sp.t += dt;
  const l = hyp(ix, iz), want = l > 1e-6 && sp.alive && !sp.out;
  if (sp.tiredT > 0) sp.tiredT = Math.max(0, sp.tiredT - dt);
  const canRun = run && want && sp.stamina > 0 && !(sp.tiredT > 0);
  sp.running = canRun;
  if (canRun) { sp.stamina = Math.max(0, sp.stamina - dt); if (sp.stamina <= 0) { sp.tiredT = R.tiredS; sp.tired = true; } }
  else { sp.stamina = Math.min(R.stamina, sp.stamina + dt * R.stamina / (want ? R.regenWalk : R.regenStand)); }
  if (!(sp.tiredT > 0)) sp.tired = false;
  if (!want) { sp.vx = 0; sp.vz = 0; return false; }
  const v = canRun ? R.run : sp.tiredT > 0 ? R.tiredSpeed : R.walk, s = v * dt, dx = ix / l * s, dz = iz / l * s;
  const ok = (x, z) => !can || can(x, z, sp.x, sp.z);
  if (ok(sp.x + dx, sp.z + dz)) { sp.x += dx; sp.z += dz; }
  else if (Math.abs(dx) > 1e-9 && ok(sp.x + dx, sp.z)) sp.x += dx;
  else if (Math.abs(dz) > 1e-9 && ok(sp.x, sp.z + dz)) sp.z += dz;
  else { sp.vx = 0; sp.vz = 0; return false; }
  sp.vx = dx / dt; sp.vz = dz / dt; return true;
}
// Частокол для духа (Д10): отрезок пересекает кольцо радиуса ringR на участке, где стоит стена, вне проёма ворот - нельзя.
// plots - участки siege-rules.js (a0, a1, angle, state, land). Ворота для духа открыты всегда
export function wallBlocks(x0, z0, x1, z1, plots, ringR, R = SPIRIT) {
  const dx = x1 - x0, dz = z1 - z0, A = dx * dx + dz * dz, B = 2 * (x0 * dx + z0 * dz), C = x0 * x0 + z0 * z0 - ringR * ringR, D = B * B - 4 * A * C;
  if (A < 1e-12 || D <= 0) return false;
  const q = Math.sqrt(D);
  for (const t of [(-B - q) / (2 * A), (-B + q) / (2 * A)]) {
    if (t < 0 || t > 1) continue;
    const a = Math.atan2(z0 + dz * t, x0 + dx * t);
    for (const p of plots) {
      const w = ((a - p.a0) % TAU + TAU) % TAU; if (w >= p.a1 - p.a0) continue;
      if (!p.land || (p.state !== 'built' && p.state !== 'broken')) break;
      let d = ((a - p.angle) % TAU + TAU) % TAU; if (d > Math.PI) d = TAU - d;
      if (d * ringR > R.gateGap) return true;
      break;
    }
  }
  return false;
}
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- дань
export function makeSource(key, x, z, max) { return { key, x, z, n: 0, max }; }
// Дать источнику n очков. Возвращает, сколько не влезло (их картинка роняет на землю рядом)
export function addTribute(src, n) {
  const k = Math.max(0, Math.min(n, src.max - src.n)); src.n += k; return n - k;
}
// 28.11 охота-истукан (spirit.js FULL_HINT): источник "полон - пора собрать": дань дошла до предела max (дальше падает на землю)
// или постройка встала (econ-rules.js spiritStop: store - грузов на складе, stop - потолок; 0 - потолка нет)
export const brim = (src, stop = 0, store = 0) => src.n > 0 && (src.n >= src.max || (stop > 0 && store >= stop));
// Дух у источников: раз в takeEvery берёт по очку из ближайшего непустого в takeR, пока есть место в кошельке.
// Возвращает список взятых [{ key, x, z }] (картинка пускает очко лететь к духу)
export function collect(sp, sources, dt, R = SPIRIT) {
  const out = [];
  if (!sp.alive || sp.out) return out;
  sp.takeT += dt;
  while (sp.takeT >= R.takeEvery) {
    sp.takeT -= R.takeEvery;
    if (room(sp) <= 0) { sp.takeT = 0; break; }
    let best = null, bd = R.takeR;
    for (const s of sources) { if (s.n <= 0) continue; const d = hyp(s.x - sp.x, s.z - sp.z); if (d <= bd) { bd = d; best = s; } }
    if (!best) { sp.takeT = 0; break; }
    best.n--; sp.wallet.n++; out.push({ key: best.key, x: best.x, z: best.z });
  }
  return out;
}

// ---------------------------------------------------------------- земля
// ground - список { id, loot: { kind }, x, z } (в игре - правила ночи, siege-rules.js S.ground). Дух берёт только очки (faith, orb)
export const isCoin = (g) => g && g.loot && (g.loot.kind === 'faith' || g.loot.kind === 'orb');
// valueOf(g) - сколько очков в лежащем (0 - дух это не берёт). По умолчанию - только очки и шары, по 1.
// Берёт, только если влезает целиком (Д11: что не влезло, лежит)
export function pickGround(sp, ground, now, R = SPIRIT, valueOf = (g) => (isCoin(g) ? 1 : 0)) {
  const out = [];
  if (!sp.alive || sp.out) return out;
  for (let i = ground.length - 1; i >= 0; i--) {
    const g = ground[i], v = valueOf(g); if (!v || room(sp) < v || g.by) continue;
    if (g.noPick !== undefined && now < g.noPick) continue;
    if (hyp(g.x - sp.x, g.z - sp.z) > R.pickR) continue;
    ground.splice(i, 1); sp.wallet.n += v; out.push(g);
  }
  return out;
}
// Очки на земле стареют: брошенные духом, выбитые и лишняя дань (у них есть t0) исчезают через coinLife
export function expire(ground, now, R = SPIRIT) {
  let n = 0; if (!R.coinLife) return 0;
  for (let i = ground.length - 1; i >= 0; i--) { const g = ground[i]; if (isCoin(g) && g.t0 !== undefined && now - g.t0 > R.coinLife && !g.by) { ground.splice(i, 1); n++; } }
  return n;
}
// Бросить одно очко (короткое нажатие): -1 из кошелька. Возвращает true, если было что бросить
export function drop(sp) { if (!sp.alive || sp.out || sp.wallet.n <= 0) return false; sp.wallet.n--; return true; }

// ---------------------------------------------------------------- трата по слотам
// Слоты места живут по ключу места: внесённое остаётся, пока место есть (иссл.: при раннем отпускании - "взял пока").
export const paid = (sp, key) => (sp.slots[key] || 0);
// Положить одно очко в слоты места. 'paid' - положил, ещё не всё; 'done' - слоты полны (покупку делает картинка
// и потом зовёт settle); 'empty' - кошелёк пуст
export function payOne(sp, place) {
  if (!sp.alive || sp.out) return 'empty';
  const have = paid(sp, place.key);
  if (have >= place.need) return 'done';
  if (sp.wallet.n <= 0) return 'empty';
  sp.wallet.n--; sp.slots[place.key] = have + 1;
  return have + 1 >= place.need ? 'done' : 'paid';
}
// Слоты полны и покупка прошла (ok = true): внесённое ушло на покупку. Не прошла - внесённое возвращается в кошелёк.
// Возвращает, сколько вернулось сверх кошелька (их картинка роняет на землю)
export function settle(sp, key, ok) {
  const k = paid(sp, key); delete sp.slots[key];
  if (ok) return 0;
  const back = Math.min(k, room(sp)); sp.wallet.n += back; return k - back;
}
// Место пропало (построили другим путём, земля ушла): внесённое падает на землю. Возвращает, сколько упало
export function forfeit(sp, key) { const k = paid(sp, key); delete sp.slots[key]; if (sp.away) delete sp.away[key]; return k; }
// Недоплата (Д16): distOf(key) - как далеко дух от места (Infinity - места нет). Дальше keepR дольше keepS - высыпается.
// Возвращает [{ key, n }] - что упало на землю у места
export function underpayStep(sp, dt, distOf, R = SPIRIT) {
  const out = []; sp.away = sp.away || {};
  for (const key of Object.keys(sp.slots)) {
    const d = distOf(key);
    if (d === Infinity) { out.push({ key, n: forfeit(sp, key) }); continue; }
    if (d <= R.keepR) { sp.away[key] = 0; continue; }
    sp.away[key] = (sp.away[key] || 0) + dt;
    if (sp.away[key] >= R.keepS) out.push({ key, n: forfeit(sp, key) });
  }
  return out;
}

// Пробел. down(t) - нажали, up(t) - отпустили; step(dt, place) - каждый кадр, пока держат; place - место рядом или null.
// Короткое нажатие (< tapS) - бросок очка ('drop'); удержание у места - по очку раз в payEvery (первое - на tapS).
// Возвращает список действий: 'drop', 'paid', 'done', 'empty'
export function pressDown(sp) { if (!sp.press) sp.press = { t: 0, n: 0, next: 0 }; }
export function pressStep(sp, dt, place, R = SPIRIT) {
  const p = sp.press, out = []; if (!p) return out;
  p.t += dt;
  if (!place) { p.place = null; return out; }
  if (p.t < R.tapS) return out;
  if (p.place !== place.key) { p.place = place.key; p.next = p.t; }   // перешёл к другому месту, не отпуская
  while (p.t >= p.next) {
    p.next += R.payEvery;
    const r = payOne(sp, place); p.n++; out.push(r);
    if (r !== 'paid') { p.next = 1e9; break; }   // полно или пусто: дальше удержание ничего не делает
  }
  return out;
}
export function pressUp(sp, R = SPIRIT) {
  const p = sp.press; sp.press = null; if (!p) return [];
  if (p.t < R.tapS && p.n === 0) return drop(sp) ? ['drop'] : ['empty'];
  return [];
}

// ---------------------------------------------------------------- удар
// Удар чудика по духу (now - время игры). o.knock - сколько выбивает (knockOf), o.mercy - первая ночь (Д28).
// { dropped: k } - выбито k очков на землю; 'dead' - кошелёк был пуст; 'out' - пуст в первую ночь: дух погас до рассвета;
// 'miss' - мимо (неуязвимость после удара, если задана; погасший). Безопасного места нет - удар одинаков везде (04:45)
export function hit(sp, now, o = {}, R = SPIRIT) {
  if (!sp.alive || sp.out) return 'miss';
  if (now - sp.hitT < R.hitCool) return 'miss';
  sp.hitT = now;
  if (sp.wallet.n <= 0) { sp.vx = 0; sp.vz = 0; if (o.mercy) { sp.out = true; return 'out'; } sp.alive = false; return 'dead'; }
  const k = Math.min(o.knock || 1, sp.wallet.n); sp.wallet.n -= k; return { dropped: k };
}
// рассвет после первой ночи: погасший дух загорается у тотема с пустым кошельком (Д28)
export function relight(sp, x, z) { if (!sp.out) return false; sp.out = false; sp.x = x; sp.z = z; sp.wallet.n = 0; sp.stamina = SPIRIT.stamina; return true; }
// Куда падают k очков вокруг точки (детерминированно по seed): [{ x, z }]
export function scatter(x, z, k, seed = 1, r0 = 0.3, r1 = SPIRIT.scatter) {
  const out = []; let a = seed * 2.399;
  for (let i = 0; i < k; i++) { a += 2.399; const r = r0 + (r1 - r0) * ((i * 0.618 + seed * 0.37) % 1); out.push({ x: x + Math.cos(a) * r, z: z + Math.sin(a) * r }); }
  return out;
}
// ---------------------------------------------------------------- бумеранг (28.11)
// Автоатака духа. Состояние - sp.boom: cool - сколько до следующего броска; wind - замах { id, t }; fly - бумеранг в полёте
// { id, x, z, t, back }; face - номер ближнего чудика в дальности (картинка поворачивает духа к нему лицом - отходит спиной
// вперёд); calm - сколько секунд рядом никого (картинка вешает бумеранг на спину).
// В кого кидает: ближний живой чудик в range. Не трогает тех, кого нельзя ранить (hitWalker: вылезает, ныряет, горит, убит),
// и защитника логова (defend) - его бьёт отряд в походе (defense-rules.js), как и у сторожей на постах.
// Летит за целью (не промахивается, как стрелы); цель пропала или не догнал за maxS - поворачивает к духу. Бросать может
// на ходу и на бегу: ход духа бумеранг не меняет. on = false - не кидает (в игре всегда true: с оленя кидает тоже, сидя); тот, что уже летит, возвращается.
// hit(id, k) - попадание силой k (в игре - siege-rules.js hitWalker), возвращает 'hit' | 'dead' | false.
// Возвращает события кадра: { type: 'wind' | 'throw' | 'hit' | 'catch', id, res, x, z }
const BOOM_SKIP = ['gone', 'dead', 'burn', 'sink', 'dive', 'emerge', 'defend'];
export const boomCan = (w) => !!w && !BOOM_SKIP.includes(w.state);
export function boomTarget(sp, walkers, R = SPIRIT) {
  let best = null, bd = R.boom.range;
  for (const w of walkers) { if (!boomCan(w)) continue; const d = hyp(w.x - sp.x, w.z - sp.z); if (d <= bd) { bd = d; best = w; } }
  return best;
}
export function boomStep(sp, dt, walkers, hit, R = SPIRIT, on = true) {
  const B = R.boom, b = sp.boom || (sp.boom = { cool: 0, wind: null, fly: null, face: 0, calm: 1e9 }), out = [];
  const live = on && sp.alive && !sp.out;
  b.cool = Math.max(0, b.cool - dt);
  const near = live ? boomTarget(sp, walkers, R) : null;
  b.face = near ? near.id : 0; b.calm = near || b.fly || b.wind ? 0 : b.calm + dt;
  // замах: цель пропала - опускает руку, срок броска не тратится
  if (b.wind) {
    const w = walkers.find((q) => q.id === b.wind.id);
    if (!live || !boomCan(w)) b.wind = null;
    else { b.face = w.id; b.wind.t += dt; if (b.wind.t >= B.windS) { b.fly = { id: w.id, x: sp.x, z: sp.z, t: 0, back: false }; b.wind = null; b.cool = Math.max(0, B.every - B.windS); out.push({ type: 'throw', id: w.id, x: sp.x, z: sp.z }); return out; } }
  }
  // полёт: к цели, потом к духу
  if (b.fly) {
    const f = b.fly; f.t += dt;
    const w = f.back ? null : walkers.find((q) => q.id === f.id);
    if (!f.back && (!boomCan(w) || f.t > B.maxS)) f.back = true;
    if (f.back && (!sp.alive || f.t > B.maxS * 3)) { b.fly = null; out.push({ type: 'catch', id: f.id, x: f.x, z: f.z, lost: true }); return out; }   // духа нет или не догнал - гаснет
    const tx = f.back ? sp.x : w.x, tz = f.back ? sp.z : w.z, d = hyp(tx - f.x, tz - f.z), s = B.speed * dt, r = f.back ? B.catchR : 0;
    if (d - r <= s) {
      if (f.back) { b.fly = null; out.push({ type: 'catch', id: f.id, x: sp.x, z: sp.z }); }
      else { f.x = tx; f.z = tz; f.back = true; const res = hit ? hit(f.id, B.hit) : false; out.push({ type: 'hit', id: f.id, res, x: tx, z: tz }); }
    } else { f.x += (tx - f.x) / d * s; f.z += (tz - f.z) / d * s; }
    return out;
  }
  if (live && near && !b.wind && b.cool <= 0) { b.wind = { id: near.id, t: 0 }; out.push({ type: 'wind', id: near.id, x: near.x, z: near.z }); }
  return out;
}

// Что знают правила ночи (siege-rules.js) о духе: где он и как его ловить
export function chaseInfo(sp, R = SPIRIT) {
  return sp && sp.alive && !sp.out ? { alive: true, x: sp.x, z: sp.z, ...R.chase } : null;
}
