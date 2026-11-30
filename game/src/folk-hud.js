// 27.11 UI: плашка жителей под "Вера" (отзыв игрока 27.11 17:59: "не хватает короткой статистики жителей, сколько свободной
// рабочей силы"). Флаг FOLK_HUD (false - плашки нет, как было). Четыре числа со значками:
// - жители - крестьяне (econ-rules.js residents: безработные и с ролью; бродяги и декор не считаются);
// - свободные - крестьяне без роли, которые ещё не идут за инструментом (econ-rules.js unemployed без task 'fetch'): их
//   можно занять - купить инструмент на стойке; строители плотницкой и кузни без роли тоже здесь (роли у них нет);
// - бродяги в лагерях - бродяги на поднятой земле, сидят у лагеря (task 'camp', как onboard.js anyTramps): брось очко - наймёшь;
// - воины - сторожа с оружием (role 'guard' и tool: лук - лучник, копьё - копейщик; выбитый без оружия - не воин).
// Числа считаются раз в 0.5 с, DOM меняется только при смене чисел. Класс hud - прячется вместе с интерфейсом по H.
// Подписи словами - на широком экране (от 960 px), на узком (телефон, в ландшафте - чтобы не упираться в циферблат) - только
// значки и числа; полное - в title.
import * as E from './econ-rules.js';

export const FOLK_HUD = true;

const ICO = {
  people: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.6 2.7-6 6-6s6 2.4 6 6"/><circle cx="17" cy="9" r="2.4"/><path d="M15.8 14.3c2.9.3 5.2 2.4 5.2 5.7"/>',
  free: '<circle cx="9" cy="7.5" r="3"/><path d="M3 20c0-3.6 2.7-6 6-6s6 2.4 6 6"/><path d="M16 6a2.4 2.4 0 1 1 3.3 2.2c-.8.4-1.1.9-1.1 1.7"/><path d="M18.2 13v.1"/>',
};
const LABEL = { people: '주민', free: '실직자' };   // 28.11 Лёша: только жители и безработные (сколько работы можно дать); бродяг и воинов в плашке нет

// числа по состоянию экономики (econ.state); вынесено отдельно - можно проверить без страницы
export function folkCounts(S) {
  let people = 0, free = 0, tramps = 0, archers = 0, spears = 0;
  for (const p of S.people) {
    if (p.kind === 'peasant') {
      people++;
      if (!p.role && !(p.task && p.task.type === 'fetch')) free++;
      if (p.role === 'guard' && p.tool) { if (p.tool === 'spear') spears++; else archers++; }
    } else if (p.kind === 'tramp' && p.task && p.task.type === 'camp') {
      const c = S.camps && S.camps[p.camp];
      if (!c || !S.lands || S.lands[c.key]) tramps++;
    }
  }
  return { people, free, tramps, guards: archers + spears, archers, spears, beds: E.capacity(S) };
}

export function createFolkHud({ econ, born }) {
  if (!FOLK_HUD || typeof document === 'undefined') return null;
  const ES = econ.state;
  const css = document.createElement('style');
  css.textContent = `.folk{top:calc(var(--st) + 40px);right:var(--sr);display:flex;align-items:center;gap:10px;background:var(--panel);border:1px solid var(--line);border-radius:999px;padding:4px 11px;backdrop-filter:blur(10px);font-size:12.5px;font-weight:500;line-height:1;color:var(--ink);font-variant-numeric:tabular-nums}
.folk span{display:flex;align-items:center;gap:4px;white-space:nowrap}.folk svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;opacity:.85;flex:none}
.folk small{font-size:11.5px;color:var(--ink-soft)}.folk b{font-weight:700}.folk .hot b{color:var(--accent)}
@media (max-width: 959px){.folk small{display:none}.folk{gap:9px;padding:4px 10px}}
@media (min-width: 641px){body.folk-on .hint,body.folk-on .path{top:calc(var(--st) + 74px)}}
@media (orientation: portrait){.touch body.folk-on .hint{top:calc(var(--st) + 74px)}.touch body.folk-on .path{top:calc(var(--st) + 118px)}}`;   // подсказка сверху - под плашкой (на узком окне без касания она внизу - не трогаем)
  document.head.appendChild(css);
  const el = document.createElement('div'); el.className = 'hud folk'; el.hidden = true; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'off');
  el.innerHTML = Object.keys(ICO).map((k) => '<span data-k="' + k + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICO[k] + '</svg><small>' + LABEL[k] + '</small><b>0</b></span>').join('');
  const faith = document.querySelector('.hud.faith');
  if (faith && faith.parentNode) faith.parentNode.insertBefore(el, faith.nextSibling); else document.body.appendChild(el);
  const cells = {}; for (const s of el.querySelectorAll('span')) cells[s.dataset.k] = { s, b: s.querySelector('b') };
  let t = 0, key = '', last = null;
  function refresh() {
    const on = born();
    if (el.hidden === on) { el.hidden = !on; document.body.classList.toggle('folk-on', on); }
    if (!on) return;
    const c = folkCounts(ES); last = c;
    const k = [c.people, c.free, c.tramps, c.guards, c.archers, c.spears, c.beds].join(',');
    if (k === key) return; key = k;
    for (const n of ['people', 'free']) cells[n].b.textContent = c[n];
    cells.free.s.classList.toggle('hot', c.free > 0);
    cells.people.s.title = '주민: ' + c.people + ', 집 자리 ' + c.beds;
    cells.free.s.title = '실직자: ' + c.free + ' - 할 일 없이 도구를 기다립니다 (선반에서 구매)';
    el.setAttribute('aria-label', '주민 ' + c.people + ', 실직자 ' + c.free);
  }
  function update(dt) { t -= dt; if (t > 0) return; t = 0.5; refresh(); }
  return { update, el, refresh, get counts() { return last; } };
}
