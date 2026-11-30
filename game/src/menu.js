// Меню настроек (задача Лёши 26.11 14:27): нижняя панель кнопок спрятана в одну кнопку-шестерёнку в углу
// (компьютер и телефон в портрете - левый нижний, телефон в ландшафте - правый нижний: слева джойстик).
// По ней слева выезжает панель со всем, что игрок может менять: размытие (вкл/выкл и сила), звук, "Вечер" (только ?dev),
// скрыть интерфейс, статистика (вкл/выкл и "Подробнее"), подсказка по управлению, "Начать заново" (в ?showcase её нет).
// Разметка и стили - в index.html, кнопки там с прежними id (#btn-tilt, #btn-sound, #btn-again, #btn-hide, #btn-evening):
// их обработчики остались в main.js, кнопку "Статистика" ставит privacy.js. Здесь - только открыть, закрыть и ввод.
//
// Пока меню открыто, игра стоит и ввод до неё не доходит (как у формы с жуком, bugreport.js):
//   - пауза: __dbg.pause = true (кадр не считается, main.js frame), при закрытии - как было;
//   - при открытии зажатые клавиши и палец джойстика отпускаются (событие blur окна: spirit.js, main.js, mobile-input.js);
//   - клавиши ловит обработчик на window в фазе захвата. Он ставится при загрузке этого модуля - раньше, чем spirit.js
//     ставит свой (тоже на window в захвате, из createSpiritView в теле main.js), поэтому stopImmediatePropagation
//     не пускает пробел, WASD, стрелки, Shift и +/- ни к духу, ни к камере. Действие клавиши по умолчанию не отменяется:
//     Tab, Enter и пробел нажимают кнопки меню, стрелки двигают ползунок. T, M, H (и E с ?dev, P) проходят в main.js;
//     H заодно закрывает меню (интерфейс прячется весь). Esc закрывает меню (если поверх открыто окно "Подробнее" - сначала его);
//   - нажатие мимо панели попадает в затемнение, а не в холст: меню закрывается, очко не бросается.
import { SHOWCASE } from './showcase.js';
import { SPIRIT_ON, BOOM_ON } from './spirit-rules.js';

const PASS = new Set(['t', 'е', 'm', 'ь', 'h', 'р', 'e', 'у', 'p', 'з']);   // клавиши настроек: идут дальше, в main.js
const KEYS = SPIRIT_ON
  ? '<b>WASD</b> 또는 화살표 - 이동, <b>Shift</b> - 달리기. <b>스페이스</b>: 짧게 - 점 던지기, 표지 앞에서 길게 - 지불. <b>휠</b> 또는 <b>+/-</b> - 확대. <b>T</b> - 흐림, <b>M</b> - 소리, <b>H</b> - 인터페이스 숨김, <b>Esc</b> - 메뉴 닫기.' + (BOOM_ON ? ' 부메랑은 영혼이 알아서 가장 가까운 괴물에게 던집니다.' : '')
  : '<b>마우스</b> - 섬 회전, <b>휠</b> - 확대, <b>WASD</b> - 카메라 이동, 더블클릭 - 날아가기. <b>T</b> - 흐림, <b>M</b> - 소리, <b>H</b> - 인터페이스 숨김.';
const TOUCH = SPIRIT_ON
  ? '<b>조이스틱</b> 왼쪽 아래 - 이동, 끝까지 - 달리기. 화면 <b>터치</b>: 짧게 - 점 던지기, 표지 앞에서 길게 - 지불. <b>핀치</b> - 확대. 화면을 터치하면 인터페이스가 돌아옵니다.' + (BOOM_ON ? ' 부메랑은 영혼이 알아서 가장 가까운 괴물에게 던집니다.' : '')
  : '<b>손가락</b> - 섬 회전, <b>핀치</b> - 확대. 화면을 터치하면 인터페이스가 돌아옵니다.';

function init() {
  const $ = (id) => document.getElementById(id);
  const root = $('krai-menu'), btn = $('btn-menu');
  if (!root || !btn) return null;
  const panel = root.querySelector('.km-panel'), back = root.querySelector('.km-back');
  let open = false, wasPause = false, sent = 0;
  $('menu-keys').innerHTML = KEYS; $('menu-touch').innerHTML = TOUCH;
  if (SHOWCASE) { root.classList.add('km-sc'); const a = $('btn-again'), h = a && a.previousElementSibling; if (h && h.tagName === 'H3') h.hidden = true; }   // витрина: "Начать заново" спрятана (showcase.js), заголовок над ней тоже
  const dbg = () => window.__dbg;
  const note = (v) => { const D = dbg(); if (D && D.stats && sent++ < 10) D.stats.send('ui.toggled', { control: 'menu', value: v }); };

  function show() {
    if (open) return; open = true;
    window.dispatchEvent(new Event('blur'));   // отпустить зажатые клавиши и палец джойстика
    const D = dbg(); wasPause = !!(D && D.pause); if (D) D.pause = true;
    root.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
    try { panel.focus({ preventScroll: true }); } catch (e) { /* фокус не важен */ }
    note(1);
  }
  function close() {
    if (!open) return; open = false;
    root.classList.remove('open'); btn.setAttribute('aria-expanded', 'false');
    const D = dbg(); if (D) D.pause = wasPause;
    // фокус не оставляем на кнопках: иначе пробел нажал бы кнопку, а не бросил очко
    const a = document.activeElement; if (a && a !== document.body && root.contains(a) && a.blur) a.blur();
    if (document.activeElement === btn) btn.blur();
  }
  btn.addEventListener('click', () => (open ? close() : show()));
  $('btn-menu-x').addEventListener('click', close);
  back.addEventListener('pointerdown', (e) => { e.preventDefault(); close(); });
  back.addEventListener('click', (e) => e.preventDefault());

  // "Размытие": кнопка включает и выключает эффект (как клавиша T), сила - ползунок под ней.
  // В main.js эта кнопка раньше открывала всплывающий ползунок: его обработчик сюда не пускаем (наш поставлен раньше).
  const tilt = $('btn-tilt'), blurIn = $('blur'); let backV = 100;
  tilt.addEventListener('click', (e) => {
    e.stopImmediatePropagation();
    const v = +blurIn.value;
    if (v > 2) { backV = v; blurIn.value = '0'; } else blurIn.value = String(backV > 2 ? backV : 100);
    blurIn.dispatchEvent(new Event('input')); blurIn.dispatchEvent(new Event('change'));   // main.js: setBlur и событие ui.toggled
  });
  // "Скрыть интерфейс": main.js прячет всё (ui-hidden), меню закрываем
  $('btn-hide').addEventListener('click', close);
  $('menu-about').addEventListener('click', () => { if (window.__privacy) window.__privacy.about(); });

  // клавиши, пока меню открыто (см. шапку файла)
  const trap = (e) => {
    if (!open) return;
    const pv = document.getElementById('krai-pvd'), inPv = !!(pv && !pv.hidden);
    if (e.type === 'keydown' && e.key === 'Escape') {
      if (inPv) return;   // окно "Подробнее" закроется само (privacy.js), меню остаётся
      e.preventDefault(); e.stopImmediatePropagation(); close(); return;
    }
    const k = (e.key || '').toLowerCase();
    if (!inPv && PASS.has(k) && !e.metaKey && !e.ctrlKey && !e.altKey) { if (e.type === 'keydown' && (k === 'h' || k === 'р')) close(); return; }
    e.stopImmediatePropagation();
  };
  for (const t of ['keydown', 'keyup', 'keypress']) window.addEventListener(t, trap, true);

  const api = { show, close, get open() { return open; } };
  window.__menu = api;   // для проверок (tools/menu-check.mjs)
  return api;
}

export const menu = typeof document !== 'undefined' ? init() : null;
