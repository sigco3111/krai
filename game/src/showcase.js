// Витрина (?showcase, просьба Лёши 26.11 13:44): весь остров сразу открыт и построен - посмотреть все земли и постройки.
// Без онбординга: все земли подняты (и дальние, и Мыс Древа), построено всё, что ставится ручками проверок
// (window.__dbg: econ, siege, defense, spirit), жители наняты: все рабочие места заняты, у ворот полный гарнизон;
// дух родился, кошелёк полон. Сутки идут как обычно: днём жители на местах, ночью набег по обычной логике осады. Правила игры не трогаем: только те же ручки и функции правил (siege-rules.js startUpgrade / workUp).
//
// Сохранение не портится: в режиме витрины localStorage и sessionStorage подменены памятью страницы (запись идёт в неё,
// чтение - из неё; из настоящей памяти читаются только настройки звука, размытия и качества). Модуль подключается в main.js
// первым, до остальных: подмена стоит раньше, чем кто-то прочтёт или запишет сохранение. В main.js режим включает и ?all
// (siege без сохранения, остров не пишет island_save_v2 ни в браузер, ни в облако Telegram, сохранение не накладывается).
// Статистика в витрине выключена (как выбор "не собирать"), кнопка "Начать заново" спрятана; кнопки экранов проигрыша и победы
// просто перезагружают витрину (иначе ctx.restartGame стёр бы сохранение и в облаке Telegram).
import * as SR from './siege-rules.js';
import * as ER from './econ-rules.js';

export const SHOWCASE = (() => { try { return /[?&]showcase\b/.test(location.search); } catch (err) { return false; } })();

// ---------------------------------------------------------------- подмена памяти браузера
if (SHOWCASE) {
  try {
    const P = Storage.prototype, get = P.getItem;
    const mem = new WeakMap(), memOf = (s) => { let m = mem.get(s); if (!m) { m = new Map(); mem.set(s, m); } return m; };
    const PREFS = /^(island-sound|island-blur|island-q2)$/;   // настройки: читаем настоящие, пишем в память
    let LS = null; try { LS = window.localStorage; } catch (err) { /* нет памяти */ }
    P.getItem = function (k) {
      k = String(k); const m = memOf(this);
      if (m.has(k)) return m.get(k);
      if (this === LS && k === 'krai-stats') return 'off';      // статистика витрины не идёт в общий счёт
      return this === LS && PREFS.test(k) ? get.call(this, k) : null;
    };
    P.setItem = function (k, v) { memOf(this).set(String(k), String(v)); };
    P.removeItem = function (k) { memOf(this).set(String(k), null); };
    P.clear = function () { memOf(this).clear(); };
    P.key = function (i) { return [...memOf(this).keys()][i] ?? null; };
  } catch (err) { /* без Storage - и так ничего не пишется */ }
  // плашка и стиль: плашка "쇼케이스" вверху слева, "Начать заново" не показываем
  const css = document.createElement('style');
  css.textContent = '#btn-again{display:none!important}.showcase-tag{position:fixed;left:10px;top:62px;z-index:60;padding:3px 9px;border-radius:9px;' +
    'background:rgba(23,17,13,.72);color:#f3e2c4;font:600 12px/1.4 system-ui,sans-serif;letter-spacing:.04em;pointer-events:none}';
  document.head.appendChild(css);
  const addTag = () => { if (document.querySelector('.showcase-tag')) return; const t = document.createElement('div'); t.className = 'showcase-tag'; t.textContent = '쇼케이스'; document.body.appendChild(t); };
  if (document.body) addTag(); else window.addEventListener('DOMContentLoaded', addTag);
  document.addEventListener('click', (e) => { const b = e.target && e.target.closest && e.target.closest('.siege-lose button, .siege-win button, .sp-lose button'); if (b) { e.stopImmediatePropagation(); e.preventDefault(); location.reload(); } }, true);
  // ручки появляются в конце main.js (window.__dbg): ждём их и строим остров до показа
  const wait = () => { if (window.__dbg && window.__dbg.econ && window.__dbg.siege) { try { setup(window.__dbg); } catch (err) { console.error('showcase', err); } } else setTimeout(wait, 30); };
  setTimeout(wait, 0);
}

// ---------------------------------------------------------------- стройка всего острова
const START = 30;   // секунда дня, с которой витрина начинается (день 150 с, полдень с жребием логов - 75-я, ночь - со 170-й)
const report = { built: [], skipped: [], roles: {} };

function setup(G) {
  const E = G.econ, ES = E.S, F = ES.wallet, SG = G.siege.S, DEF = G.siege.defense, SP = G.spirit, R = G.regions;
  window.__showcase = report; const t0 = performance.now();
  const rich = () => { F.n = Math.max(F.n, 999); };
  // 1. земли: все, и дальние, и Мыс Древа
  for (const r of R.regs) if (r.state < 3) R.instant(r.i);
  G.setTime(START, true);
  // 2. дух родился (без молитвы у истукана)
  if (SP && !SP.born) SP.birth();
  G.advance(0.5);   // площадки видят сушу (setDry), лагеря бродяг заселяются
  G.setTime(START, true);

  // 3. частокол: все участки сразу готовыми, ворота - до наибольшего уровня (площадки у стен снаружи открываются,
  // когда стоят все 4 участка - решение Лёши 21:17, econ.js sync)
  for (let i = 0; i < SG.plots.length; i++) if (SR.canBuild(SG, i)) G.siege.build(i, true);
  for (let i = 0; i < SG.plots.length; i++) {
    for (let n = 0; n < 4 && SR.canUpgrade(SG, i); n++) { SR.startUpgrade(SG, i, () => true); SR.workUp(SG, i, SG.plots[i].up.need); }
  }
  report.built.push('울타리: ' + SG.plots.filter((p) => p.state === 'built').length + '/' + SG.plots.length + ', 레벨 ' + SG.plots.map((p) => (p.wicket ? 'к' : p.level)).join(''));
  // 4. башни: все места, сразу готовыми
  let tw = 0; for (let i = 0; i < DEF.D.towers.length; i++) { rich(); if (DEF.tower(i, true) === 'ok') tw++; }
  report.built.push('탑: ' + tw + '/' + DEF.D.towers.length);

  G.advance(0.6); G.setTime(START, true);   // econ.js sync: площадки у стен снаружи открыты

  // 5. постройки: каждой площадке - то, что на ней ставит игра (дух: plotType); дом-палатка - в дом
  rich();
  const typeOf = (id) => { const q = ES.plots[id]; if (SP && SP.plotType) return SP.plotType(id); const m = E.RULES.menu[q.kind] || []; return q.kind === 'core' ? null : m[0]; };
  const WRECK = /[?&]wreck\b/.test(location.search);   // корабль на Отмели оставляем целым; ?showcase&wreck - разобрать
  for (let pass = 0; pass < 2; pass++) {   // второй проход: мельница после расчистки
    for (let id = 0; id < ES.plots.length; id++) {
      const q = ES.plots[id]; if (q.building !== null) continue;
      let t = typeOf(id); if (!t && q.kind === 'core') t = 'house';
      if (!t || t === 'house') continue;   // 28.11: дома - ниже, по одному (зоны открываются по очереди)
      if (t === 'wreck') { if (!WRECK && !pass) report.skipped.push('여울의 배 - 온전히 남김'); if (!WRECK) continue; if (!pass) { q.parts = ER.RULES.wreck.parts; ES.boat = true; report.built.push('배 해체, 어부들에게 배가 있음'); } continue; }
      // расчистка валунов - работа плотников без здания: валуны убраны сразу (картинка смотрит на q.cleared), потом мельница
      if (t === 'clear') { q.cleared = true; report.built.push('호밀 골짜기 정리됨'); t = 'mill'; }
      rich(); const r = E.build(id, t);
      if (typeof r === 'number') report.built.push(t + '@' + q.land); else if (pass) report.skipped.push(t + '@' + q.land + ': ' + r);
    }
  }
  // 28.11 Лёша: в витрине построены не все дома - зоны домов открываются по одной (siege.js zoneBlocked: следующая - когда
  // предыдущий дом готов), а заказ ставит дом в стройку. Готовим дома сразу и даём econ.js sync открыть следующую зону
  const houseOpen = () => ES.plots.filter((q) => (q.kind === 'core' || q.kind === 'house') && q.building === null && ER.plotOpen(ES, q.id) && (typeOf(q.id) || 'house') === 'house');
  for (let k = 0; k < 40; k++) {
    for (const b of ES.buildings) if (b.job && b.type === 'house') ER.finishNow(ES, b.id);
    G.advance(0.6); G.setTime(START, true);
    const open = houseOpen(); if (!open.length) break;
    for (const q of open) { rich(); const r = E.build(q.id, 'house'); if (typeof r === 'number') { report.built.push('house@' + q.land); ER.finishNow(ES, r); } }
  }
  for (const q of ES.plots) if ((q.kind === 'core' || q.kind === 'house') && q.building === null && (typeOf(q.id) || 'house') === 'house') report.skipped.push('집이 열리지 않음: 터 ' + q.id + '@' + q.land);
  rich(); if (E.upgrade() === 'ok') { const t = ES.buildings.find((b) => b.type === 'tent' && b.job); if (t) { ER.finishNow(ES, t.id); report.built.push('천막 -> 집'); } }

  // 6. жители (требование Лёши 13:55): все рабочие места производств заняты, у ворот полный гарнизон сторожей.
  // Работников даёт найм бродяг; лагеря заселяются сразу (таймер пустого места - на срок заселения, само правило то же),
  // инструменты покупаются на стойках, за ними жители идут сами - время промотано (часы держим на дне)
  // Ж2 (тест руками 5): у рыбацкого навеса стойка на 3 копья (crew) - рабочее место тоже, достаточно одного работника
  const workplaces = () => ES.buildings.filter((b) => b.rack && (b.rack.max === 1 || b.rack.crew) && b.state === 'done');
  // Ж10: поле в витрине - сразу спелое (последняя стадия роста), будто посеяно 3 суток назад
  // Ж10: поле улучшено (мельница и второе поле), оба поля спелые
  for (const b of ES.buildings) if (b.type === 'field') {
    if (ER.RULES.fieldMillUp && ER.RULES.fieldMillUp.on && !b.millUp) { rich(); if (E.fieldUp(b.id) === 'ok') { ER.finishNow(ES, b.id); report.built.push('풍차와 둘째 밭'); } }
    if (ER.RULES.fieldGrow && ER.RULES.fieldGrow.on) { b.sownDay = ES.day - ER.RULES.fieldGrow.days; b.sownT = 0; }
  }
  // на каждую башню лучник и по два копейщика у проёма каждой стороны; с рыбаком-копейщиком (26.11) копьё на кузне не продаётся -
  // копейщики приходят с рыбацкого навеса (рабочее место), выключенные башни (глухая стена В/З) не считаем
  const bowsWant = DEF.D.towers.filter((t) => !t.off).length, spearsWant = ER.RULES.fisherSpear ? 0 : 2 * SG.plots.length;
  const guardsWant = bowsWant + spearsWant;
  const count = (tool) => ES.people.filter((p) => p.tool === tool).length + ES.buildings.reduce((n, b) => n + (b.rack ? b.rack.items.filter((t) => t === tool).length : 0), 0);
  const refillCamps = () => { for (const c of ES.camps) if (c.filled) for (let k = 0; k < c.n; k++) if (c.slots[k] === null) c.wait[k] = Math.max(c.wait[k], c.refill || ER.RULES.campRefill); };
  // нанимаем столько, сколько ждут инструменты (до 8 безработных разом): лишние безработные у костра только грузили бы кадр
  const hireAll = () => { for (const p of ES.people.filter((q) => q.kind === 'tramp' && q.task && q.task.type === 'camp')) { if (ER.unemployed(ES).length >= 8) break; rich(); E.hire(p.id); } };
  const buyAll = () => {
    for (const b of ES.buildings) {
      if (!b.rack || b.state !== 'done') continue;
      if (b.type === 'smithy') { for (const [tool, want] of [['spear', spearsWant], ['bow', bowsWant]]) for (let n = count(tool); n < want && b.rack.n < b.rack.max; n++) { rich(); E.buyAt(b.id, tool); } continue; }
      if (b.type === 'carpentry') { for (let n = count('hammer'); n < 2 && b.rack.n < b.rack.max; n++) { rich(); E.buyAt(b.id, 'hammer'); } continue; }
      if (b.type === 'field' && b.millUp && b.rack.crew) { if (ER.crewOf(ES, b) + b.rack.n < b.rack.crew) { rich(); E.buyAt(b.id); } continue; }   // Ж10: два жнеца у улучшенного поля
      if (b.worker === null && b.rack.n === 0) { rich(); E.buyAt(b.id); }
    }
  };
  const done = () => workplaces().every((b) => b.worker !== null) && ES.people.filter((p) => p.role === 'guard').length >= guardsWant && ES.people.filter((p) => p.role === 'carpenter').length >= 2;
  let simT = 0;
  for (; simT < 240 && !done(); simT += 4) { refillCamps(); G.advance(0.1); hireAll(); buyAll(); G.advance(3.9); G.setTime(START, true); }
  report.simS = simT;
  for (const b of workplaces()) if (b.worker === null) report.skipped.push('일꾼 없음: ' + b.type);
  for (const p of ES.people) if (p.kind === 'peasant') report.roles[p.role === 'guard' ? p.tool : p.role || 'free'] = (report.roles[p.role === 'guard' ? p.tool : p.role || 'free'] || 0) + 1;
  for (const p of ES.people) if (p.kind === 'decor') report.roles[p.decor] = (report.roles[p.decor] || 0) + 1;
  report.roles.tramp = ES.people.filter((p) => p.kind === 'tramp').length;

  // 7. кошелёк полон. Сутки идут как обычно (требование 13:55): день с START, закат, ночь с набегом по обычной логике осады
  const fill = () => { const max = SP && SP.sp ? SP.sp.max : 0; F.n = max > 0 ? max : 99; };
  fill(); G.setTime(START, true);
  report.ms = Math.round(performance.now() - t0); report.ready = true;
}
