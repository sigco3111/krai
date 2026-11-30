// Правила священного создания (направление "Дух", решение Лёши 05:02): Магическое древо с оленем вдали. Дух платит 20 у знака
// Древа и вселяется в оленя: олень - тело духа. Свойства - из спецификации 4.0, раздел "Священное создание" (там был мамонт,
// правила Д35-Д38 перенесены на оленя Древа). Здесь только числа и логика, без three.js и страницы: проверки - tests/sacred.test.mjs.
// Картинка, знак и склейка с духом - sacred.js. Числа духа (таблица SPIRIT) и числа обороны здесь не меняются: у оленя своя таблица.
//
// Как устроено:
// - олень (createDeer): state - 'wild' (пасётся у Древа, можно вселиться), 'merge' (дух вселяется), 'ridden' (дух в олене),
//   'dying' (принял смертельный удар, падает и растворяется), 'gone' (ждёт рассвета у Древа);
// - ход оленя - те же функции spirit-rules.js (move), только с таблицей bodyRules(): шаг, бег и выносливость оленя;
// - таран (ram): на бегу чудик впереди в SACRED.ram.r получает попадания по шкале обороны (siege-rules.js hitWalker) и
//   отлетает; замах на оленя у него срывается. Сзади и на шаге оленя бьют как духа;
// - смертельный удар (lethal): удар по пустому кошельку убивает оленя, а не духа - дух выходит и живёт (Д38);
// - рассвет (dawnStep): погибший олень снова пасётся у Древа через рассвет, цена та же.
import { LAY } from './layout.js';

// Все числа оленя - здесь. [проба] - менять свободно. [спец.] - из спецификации 4.0 (мамонт, Д36-Д38), перенесены на оленя
export const SACRED = {
  land: 'sacred',        // земля Древа (terrain.js REGIONS, layout.js LAY.sacred)
  cost: 30,             // 27.11 Лёша: 30 (было 20; 40 пробовали - вернули 30, зато таран не убивает). Вселение у знака Древа, оплата слотами [спец.: половина кошелька 40]
  // тело: быстрее духа (шаг 0.40, бег 1.25), своя выносливость бега [бриф 05:39: шаг ~0.6, бег ~1.5, ~7 с]
  walk: 0.6,            // [проба] медленнее погони чудика (0.80): шагом от погони не уйти, как и духом
  run: 1.8,             // [прогон баланса 26.11; было 1.5]: бег духа поднят до 1.5, олень должен оставаться быстрее
  stamina: 4,           // с бега. 27.11 Лёша: быстрее съедается - бег быстрый и отталкивает (было 7 [спец. Д37])
  regenWalk: 12,        // до полной шагом, с [спец. Д37]
  regenStand: 6,        // до полной стоя, с [спец. Д37]
  tiredS: 3, tiredSpeed: 0.45,   // выдохся: 3 с идёт 0.45 и не бежит [проба: у духа 0.30]
  // таран (Д37): на бегу, чудик впереди в 0.9 ед. - 2 попадания по шкале обороны и отброс
  ram: {
    r: 0.9,             // [спец.]
    hits: 0,            // 27.11 Лёша: таран не ранит, только отбрасывает и срывает удар по воротам (было 2 попадания)
    push: 1.5,          // отброс, ед. [спец.]
    pushS: 0.25,        // за сколько секунд отлетает (картинка) [проба]
    cool: 1.0,          // одного чудика бьёт не чаще раза в 1 с [проба]
    aside: 1.0,         // 27.11: отброс вбок от хода (0 - как было: от оленя и вперёд)
    stun: 0.8,          // 27.11: после отброса чудик оглушён 0.8 с - при замахе 0.45 (siege-rules hitS) иначе бьёт оленя вдогонку
    stam: 0.6,          // 27.11: каждый отброс съедает 0.6 с выносливости (как атака медведя в Kingdom - 0.4 от полной)
    front: -0.2,        // "на пути": косинус угла между ходом и направлением на чудика больше этого (сбоку тоже, сзади - нет)
  },
  // олень падает - вспышка отбрасывает чудиков рядом (без попаданий), их замах срывается: дух успевает убежать с пустым
  // кошельком. Без неё ударивший чудик через 1.3 с бьёт уже по духу - "дух выходит и живёт" длится секунду [взял пока]
  burst: { r: 1.4, push: 1.5 },
  backDawns: 1,         // погибший олень снова у Древа через рассвет [бриф: черновик]
  mergeS: 0.9,          // вселение: материя перетекает в оленя, с [проба]
  dieS: 1.8,            // падает и растворяется, с [проба]
  // картинка
  // раунд 4, п. 6: олень Древа был вдвое больше обычного оленя (coded-eco.js deerGeo: голова 0.52) - теперь чуть больше:
  // голова около 0.61 (x1.17 обычного), холка около 0.42 (у жителя 0.6). Было 1.1
  scale: 0.62,
  treeScale: 0.66,      // Древо - бывшая святыня "Древо духов" (regions.js), около 3.6 ед. в высоту, крона шириной 4.6 - мыс виден из-под неё
  signR: 1.2,           // платит у знака в 1.2 ед. (как SPIRIT.payR)
};

// Таблица хода для spirit-rules.js move: всё как у духа, кроме скорости и выносливости тела
const BODY_KEYS = ['walk', 'run', 'stamina', 'regenWalk', 'regenStand', 'tiredS', 'tiredSpeed'];
export function bodyRules(base, R = SACRED) { const o = { ...base }; for (const k of BODY_KEYS) o[k] = R[k]; return o; }

// Где Древо, знак и луг оленя (layout.js LAY.sacred)
export const SPOT = LAY.sacred;

// ---------------------------------------------------------------- олень
export function createDeer() { return { state: 'wild', t: 0, wait: 0, ramT: {}, rams: 0, kills: 0, deaths: 0, possessed: 0 }; }
export const ridden = (d) => !!d && (d.state === 'ridden' || d.state === 'merge');
// Можно ли вселиться: 'ok'; 'noland' - мыс ещё в море; 'gone' - олень погиб, ждёт рассвета; 'ridden' - дух уже в олене
export function canPossess(d, landUp) {
  if (!landUp) return 'noland';
  if (d.state === 'gone' || d.state === 'dying') return 'gone';
  if (d.state !== 'wild') return 'ridden';
  return 'ok';
}
// Заплатили у знака: дух вселяется (merge), через mergeS - тело (ridden). sp - дух (spirit-rules.js createSpirit)
export function possess(d, sp, R = SACRED) {
  if (d.state !== 'wild') return false;
  d.state = 'merge'; d.t = 0; d.possessed++;
  if (sp) { sp.stamina = R.stamina; sp.tiredT = 0; sp.tired = false; }
  return true;
}
// Шаг времени: вселение кончается, падение кончается (олень ушёл - ждёт рассвета). Возвращает событие или null
export function step(d, dt, R = SACRED) {
  d.t += dt;
  if (d.state === 'merge' && d.t >= R.mergeS) { d.state = 'ridden'; d.t = 0; return 'ridden'; }
  if (d.state === 'dying' && d.t >= R.dieS) { d.state = 'gone'; d.t = 0; return 'gone'; }
  return null;
}
// Сразу в олене (загрузка сохранения): без вселения
export function mount(d, sp, R = SACRED) { d.state = 'ridden'; d.t = 0; if (sp) sp.stamina = Math.min(sp.stamina, R.stamina); }

// Удар по духу в олене при пустом кошельке (Д38): олень принимает смертельный удар - падает, дух выходит живым с 0 очков.
// true - удар забрал олень (духа не трогать); false - бить духа как обычно. base - таблица духа: выносливость духа после выхода
export function lethal(d, walletN, sp, base, R = SACRED) {
  if (!ridden(d) || walletN > 0) return false;
  d.state = 'dying'; d.t = 0; d.wait = R.backDawns; d.deaths++;
  if (sp) { sp.stamina = base ? base.stamina : sp.stamina; sp.tiredT = 0; sp.tired = false; sp.vx = 0; sp.vz = 0; }   // новое тело - свежая выносливость [взял пока]
  return true;
}
// Рассвет: погибший олень ждёт backDawns рассветов и снова пасётся у Древа. true - вернулся
export function dawnStep(d) {
  if (d.state !== 'gone' && d.state !== 'dying') return false;
  d.wait = Math.max(0, d.wait - 1);
  if (d.wait > 0) return false;
  d.state = 'wild'; d.t = 0; return true;
}

// ---------------------------------------------------------------- таран
const DEAD = ['gone', 'dead', 'burn', 'sink', 'dive', 'emerge'];
// Кого таранит олень сейчас: живые чудики в ram.r впереди (или сбоку), не битые за последние ram.cool.
// sp - дух { x, z, vx, vz, running }; walkers - чудики siege-rules.js; now - время игры
export function ramTargets(d, sp, walkers, now, R = SACRED) {
  if (d.state !== 'ridden' || !sp.running) return [];
  const v = Math.hypot(sp.vx, sp.vz); if (v < 1e-6) return [];
  const hx = sp.vx / v, hz = sp.vz / v, out = [];
  for (const w of walkers) {
    if (DEAD.includes(w.state)) continue;
    const dx = w.x - sp.x, dz = w.z - sp.z, dd = Math.hypot(dx, dz); if (dd > R.ram.r) continue;
    if (dd > 1e-6 && (dx * hx + dz * hz) / dd < R.ram.front) continue;   // сзади - не таран
    if (now - (d.ramT[w.id] ?? -1e9) < R.ram.cool) continue;
    out.push(w);
  }
  return out;
}
// Куда отлетает чудик: от оленя и вперёд по ходу, на push. ok(x, z, x0, z0) - можно ли там стоять (суша, не через частокол);
// нельзя - отлетает короче (половиним до 4 раз), совсем нельзя - остаётся на месте
export function pushTo(w, sp, ok = null, R = SACRED) {
  const v = Math.hypot(sp.vx, sp.vz) || 1, hx = sp.vx / v, hz = sp.vz / v;
  let ax = w.x - sp.x, az = w.z - sp.z; const a = Math.hypot(ax, az);
  if (a > 1e-6) { ax /= a; az /= a; } else { ax = -hz; az = hx; }   // в упор - вбок
  let px = ax + hx * 0.6, pz = az + hz * 0.6;
  // 27.11: в лоб чудик отлетал прямо по ходу - олень снова набегал на него и при замахе 0.45 ловил удар. Теперь отлетает в сторону
  // (с какой стороны стоял; ровно в лоб - по чётности id), как от удара плечом
  if (R.ram.aside) { const lx = -hz, lz = hx; let sg = Math.sign(ax * lx + az * lz); if (Math.abs(ax * lx + az * lz) < 0.15) sg = (w.id || 0) % 2 ? 1 : -1;
    px = ax * 0.4 + hx * 0.3 + lx * sg * R.ram.aside; pz = az * 0.4 + hz * 0.3 + lz * sg * R.ram.aside; }
  const pl = Math.hypot(px, pz) || 1; px /= pl; pz /= pl;
  let L = R.ram.push;
  for (let k = 0; k < 5; k++, L *= 0.5) { const x = w.x + px * L, z = w.z + pz * L; if (!ok || ok(x, z, w.x, w.z)) return { x, z, dx: px * L, dz: pz * L }; }
  return { x: w.x, z: w.z, dx: 0, dz: 0 };
}
// Таран: каждому в ramTargets - ram.hits попаданий (hitWalker - siege-rules.js, с его шкалой обороны), замах срывается,
// чудик сходит с дороги и отлетает. S - правила ночи (siege-rules.js createState), hitWalker(S, id) -> 'hit' | 'dead' | false.
// Возвращает [{ id, res, to }] - to: { x, z, dx, dz } куда отлетает (картинка ведёт туда за ram.pushS)
export function ram(d, sp, S, now, hitWalker, ok = null, R = SACRED) {
  const out = [];
  for (const w of ramTargets(d, sp, S.walkers, now, R)) {
    d.ramT[w.id] = now;
    let res = R.ram.hits > 0 ? false : 'push';   // hits 0 - без урона: только отброс и сорванный замах (27.11)
    for (let k = 0; k < R.ram.hits && res !== 'dead'; k++) res = hitWalker(S, w.id) || res;
    if (res === false) continue;
    d.rams++; if (res === 'dead') d.kills++;
    if (R.ram.stam && sp.stamina != null) { sp.stamina = Math.max(0, sp.stamina - R.ram.stam); if (sp.stamina <= 0 && R.tiredS) { sp.tiredT = R.tiredS; sp.tired = true; } }   // 27.11: таран стоит выносливости
    const to = w.state === 'defend' ? { x: w.x, z: w.z, dx: 0, dz: 0 } : pushTo(w, sp, ok, R);   // защитника логова ведёт оборона - не двигаем
    if (w.state !== 'defend') {
      if (!w.free) { w.free = true; w.backD = w.d; }   // сошёл с дороги, как в погоне (siege-rules.js spiritStep); убитый лежит, куда отлетел
      if (res !== 'dead' && (w.state === 'hit' || w.state === 'grab' || w.state === 'bang')) { w.state = 'in'; w.t = 0; w.tgt = null; w.retT = 0; S.events.push({ type: 'state', id: w.id, state: 'in' }); }   // замах сорван
      if (res !== 'dead' && R.ram.stun) w.stunT = Math.max(w.stunT || 0, R.ram.stun);   // 27.11: оглушён после тарана
    }
    out.push({ id: w.id, res, to });
  }
  return out;
}

// Вспышка при гибели оленя: чудики в burst.r от духа отлетают на burst.push, замах срывается, попаданий нет.
// Возвращает [{ id, to }] - как ram
export function burst(sp, S, ok = null, R = SACRED) {
  const out = [], P = { ...R, ram: { ...R.ram, push: R.burst.push } };
  for (const w of S.walkers) {
    if (DEAD.includes(w.state) || w.state === 'defend' || Math.hypot(w.x - sp.x, w.z - sp.z) > R.burst.r) continue;
    const to = pushTo(w, { x: sp.x, z: sp.z, vx: 0, vz: 0 }, ok, P);
    if (!w.free) { w.free = true; w.backD = w.d; }
    if (w.state === 'hit' || w.state === 'grab' || w.state === 'bang') { w.state = 'in'; w.t = 0; w.tgt = null; w.retT = 0; S.events.push({ type: 'state', id: w.id, state: 'in' }); }
    out.push({ id: w.id, to });
  }
  return out;
}

// ---------------------------------------------------------------- сохранение
// Что помнит игра: где Древо (проверка, что сохранение от той же раскладки), дух в олене или нет, сколько рассветов ждать
export function serialize(d) {
  return { v: 1, tree: [SPOT.tree.x, SPOT.tree.z], ridden: ridden(d), gone: d.state === 'gone' || d.state === 'dying', wait: d.wait };
}
export function deserialize(d, o) {
  if (!o || o.v !== 1 || !Array.isArray(o.tree) || Math.hypot(o.tree[0] - SPOT.tree.x, o.tree[1] - SPOT.tree.z) > 0.5) return false;
  if (o.ridden) { d.state = 'ridden'; d.t = 0; }
  else if (o.gone) { d.state = 'gone'; d.t = 0; d.wait = Math.max(1, o.wait | 0); }
  else { d.state = 'wild'; d.t = 0; }
  return true;
}
