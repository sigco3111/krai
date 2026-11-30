// Управление духом с тач-экрана (решение Лёши 26.11 13:01): телефон "на всякий случай".
// Включается только на тач-устройствах: основной указатель грубый (pointer: coarse), или есть касание и нет мыши
// (?touch в адресе - включить на компьютере для проверки). На компьютере модуль ничего не делает: pad остаётся нулём.
//
// Что под пальцами:
// - джойстик (нижняя часть экрана по центру, зона ZONE): круг стоит в покое внизу по центру (до 26.11 18:48 - у левого нижнего угла), но встаёт туда, куда
//   поставил палец (в пределах зоны). Так не надо попадать в маленький круг, а где он - видно всегда.
//   Направление - по экрану, как WASD (вверх по экрану = W). Отклонение до края (> RUN) - бег, как Shift: та же выносливость
//   (spirit-rules.js move). Скорость не аналоговая: move берёт только направление, как у клавиш;
// - трата очков: касание в любом месте вне зоны джойстика и вне кнопок = пробел. Коротко - бросить очко, держать у знака -
//   платить по слотам подряд (spirit-rules.js pressDown / pressUp, тот же путь, что пробел). Отдельной кнопки нет: правая
//   половина экрана в ландшафте и весь верх в портрете - и есть кнопка, по ней не промахнёшься;
// - щипок двумя пальцами - ступень зума (близко / игра / карта, как +/-). Второй палец сразу после первого - это щипок,
//   нажатие первого отменяется (очко не бросится).
// Ввод отдаётся в spirit.js: направление и бег - через pad (inputDir и строка бега), пробел и зум - через ручки spirit.dbg.
export const pad = { x: 0, y: 0, run: false, on: false };

export const ZONE = { w: 0.42, minW: 170, h: 0.5 };   // зона джойстика: левые 42% ширины (не уже 170 px), нижняя половина высоты
export const STICK = { r: 46, dead: 0.22, run: 0.85, pinch: 1.28, pinchWin: 260 };   // радиус круга, мёртвая зона, бег; щипок - в 1.28 раза

export function touchDevice() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  if (/[?&]touch\b/.test(location.search)) return true;
  return window.matchMedia('(pointer: coarse)').matches || ('ontouchstart' in window && navigator.maxTouchPoints > 0 && !window.matchMedia('(any-pointer: fine)').matches);
}

// чистая логика джойстика: смещение пальца от центра -> направление по экрану (x вправо, y вверх) и бег
export function stickOf(dx, dy, R = STICK) {
  const l = Math.hypot(dx, dy), k = Math.min(1, l / R.r);
  if (k < R.dead) return { x: 0, y: 0, k, run: false };
  return { x: dx / l, y: -dy / l, k, run: k > R.run };
}

// подсказки про клавиши - словами для пальцев (тосты всех модулей идут через econ.toast, подсказка - #hint из main.js)
const WORDS = [
  [/WASD - 이동, Shift - 달리기, 스페이스 - 점 던지기, 장소에서 길게 누르기 - 지불, 휠과 \+\/- - 확대/g, '조이스틱 - 이동, 끝까지 - 달리기; 터치 - 점 던지기, 표지 앞에서 길게 - 지불; 핀치 - 확대'],
  [/WASD - 이동, Shift - 달리기, 스페이스 - /g, '조이스틱 - 이동, 끝까지 - 달리기, 터치 - '],
  [/\(Shift\)/g, '(조이스틱 끝까지)'], [/스페이스를 누른 채로/g, '화면에 손가락을 누른 채로'], [/스페이스바를 누르세요/g, '화면을 길게 누르세요'], [/스페이스로/g, '터치로'], [/스페이스/g, '터치'],
];
export function touchText(s) { if (typeof s !== 'string') return s; for (const [a, b] of WORDS) s = s.replace(a, b); return s; }

// o: { spirit, controls, canvas, econ } - spirit из createSpiritView (main.js)
export function initMobileInput(o) {
  if (!touchDevice()) return null;
  const { spirit, controls, canvas, econ } = o, D = spirit.dbg;
  if (econ && econ.toast) { const t0 = econ.toast; econ.toast = (txt, sec) => t0(typeof txt === 'function' ? () => touchText(txt()) : touchText(txt), sec); }
  const hintEl = document.getElementById('hint');
  if (hintEl) { const fix = () => { const t = touchText(hintEl.textContent); if (t !== hintEl.textContent) hintEl.textContent = t; }; new MutationObserver(fix).observe(hintEl, { childList: true, characterData: true, subtree: true }); fix(); }
  document.documentElement.classList.add('touch');
  controls.touches = { ONE: null, TWO: null };   // камеру ведёт дух; пальцы - джойстик, касание и щипок (ниже)

  const css = document.createElement('style');
  css.textContent = `.mi-stick{position:fixed;z-index:2;width:${STICK.r * 2}px;height:${STICK.r * 2}px;margin:-${STICK.r}px 0 0 -${STICK.r}px;border-radius:50%;
background:rgba(20,14,8,.18);border:2px solid rgba(243,234,217,.38);box-shadow:0 0 0 1px rgba(0,0,0,.18);pointer-events:none;opacity:.55;transition:opacity .2s}
.mi-stick.on{opacity:1;transition:none}.mi-stick.run{border-color:rgba(242,179,61,.85)}
.mi-knob{position:absolute;left:50%;top:50%;width:40px;height:40px;margin:-20px 0 0 -20px;border-radius:50%;background:rgba(243,234,217,.55);box-shadow:0 1px 4px rgba(0,0,0,.4)}
.mi-stick.run .mi-knob{background:rgba(242,179,61,.8)}
.ui-hidden .mi-stick{opacity:.25}`;
  document.head.appendChild(css);
  const base = document.createElement('div'); base.className = 'mi-stick'; base.setAttribute('aria-hidden', 'true');
  const knob = document.createElement('div'); knob.className = 'mi-knob'; base.appendChild(knob); document.body.appendChild(base);

  // место круга в покое: левый нижний угол над панелью кнопок (в портрете панель во всю ширину - круг выше неё)
  const cssPx = (name, fb) => { const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)); return Number.isFinite(v) ? v : fb; };
  const bar = () => document.querySelector('.hud.bar');
  function restAt() {
    const W = innerWidth, H = innerHeight, b = bar(), br = b && b.getBoundingClientRect();
    // 26.11 18:48 Лёша: в портрете джойстик по центру внизу, под большой палец; 19:01 - в ландшафте слева внизу, как раньше
    const x = W > H ? Math.max(cssPx('--sl', 16), 16) + STICK.r + 8 : W / 2;
    const low = !!br && br.width > 0 && br.top > H / 2;   // кнопка меню внизу (с 26.11 18:34 она вверху слева - джойстик просто в углу)
    const overBar = low && br.left < x + STICK.r + 8;   // панель доходит до левого края - круг над ней
    const bottom = overBar ? H - br.top + 10 : low ? Math.max(16, H - br.bottom) : Math.max(16, cssPx('--sb', 16));
    return { x, y: H - bottom - STICK.r - 6, W, H };
  }
  let stick = null, act = null, pinch = null;
  let rest = null; const place = (x, y) => { base.style.left = x + 'px'; base.style.top = y + 'px'; };
  // --mi-top: от низа экрана до верха круга в покое + зазор - выше него в портрете встают тост и реплики (index.html)
  const relayout = () => { rest = restAt(); document.documentElement.style.setProperty('--mi-top', Math.round(rest.H - rest.y + STICK.r + 12) + 'px'); if (!stick) place(rest.x, rest.y); };
  relayout();
  addEventListener('resize', relayout); setTimeout(relayout, 300);
  // зона в нижней половине: в портрете - полоса по центру шириной ZONE.w (не уже minW), в ландшафте - левые ZONE.w; вне её касание платит
  const inZone = (x, y) => { const w = Math.max(innerWidth * ZONE.w, ZONE.minW); if (y <= innerHeight * (1 - ZONE.h)) return false; return innerWidth > innerHeight ? x < w : Math.abs(x - innerWidth / 2) < w / 2; };   // ландшафт - левая полоса
  const onBar = (x, y) => { const b = bar(), r = b && b.getBoundingClientRect(); return !!r && r.width > 0 && x > r.left - 6 && x < r.right + 6 && y > r.top - 6 && y < r.bottom + 6; };

  const ptr = new Map();   // id -> { x, y, x0, y0, t0, role: 'stick' | 'act' | 'pinch' }
  const born = () => spirit.born();
  function setPad(s) { pad.x = s.x; pad.y = s.y; pad.run = s.run; pad.on = !!(s.x || s.y); base.classList.toggle('run', s.run); }
  function stickMove(p) {
    let dx = p.x - stick.cx, dy = p.y - stick.cy; const l = Math.hypot(dx, dy);
    setPad(stickOf(dx, dy));
    if (l > STICK.r) { dx *= STICK.r / l; dy *= STICK.r / l; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
  }
  function stickEnd() { stick = null; setPad({ x: 0, y: 0, run: false }); knob.style.transform = ''; base.classList.remove('on'); place(rest.x, rest.y); }
  function actDown() { if (born()) D.hold(true); }   // как пробел: до появления духа ничего
  function actUp() { D.hold(false); }
  function actCancel() { D.sp.press = null; }   // щипок: нажатие без броска
  function startPinch(a, b) {
    if (stick && (stick.id === a || stick.id === b)) stickEnd();
    if (act && (act.id === a || act.id === b)) { actCancel(); act = null; }
    const A = ptr.get(a), B = ptr.get(b); A.role = B.role = 'pinch'; pinch = { a, b, d0: Math.hypot(A.x - B.x, A.y - B.y) || 1 };
  }

  function down(e) {
    if (e.target !== canvas || e.pointerType === 'mouse') return;
    const x = e.clientX, y = e.clientY, now = performance.now();
    const p = { id: e.pointerId, x, y, x0: x, y0: y, t0: now, role: null }; ptr.set(p.id, p);
    try { canvas.setPointerCapture(p.id); } catch (err) { /* уже снят */ }
    // второй палец сразу после первого (первый ещё не сдвинулся) - щипок
    const others = [...ptr.values()].filter((q) => q.id !== p.id && q.role !== 'pinch');
    const fresh = others.find((q) => now - q.t0 < STICK.pinchWin && Math.hypot(q.x - q.x0, q.y - q.y0) < 14);
    if (!pinch && fresh) { startPinch(fresh.id, p.id); return; }
    if (!pinch && act && others.some((q) => q.id === act.id)) { startPinch(act.id, p.id); return; }
    if (pinch) { p.role = 'pinch'; return; }   // третий палец в щипке ничего не делает
    if (!stick && inZone(x, y)) {
      const cx = Math.max(STICK.r + 6, Math.min(innerWidth - STICK.r - 6, x)), cy = Math.max(STICK.r + 6, Math.min(innerHeight - STICK.r - 6, y));
      stick = { id: p.id, cx, cy }; p.role = 'stick'; place(cx, cy); base.classList.add('on'); stickMove(p); return;
    }
    if (!act && !onBar(x, y) && !inZone(x, y)) { act = { id: p.id }; p.role = 'act'; actDown(); }
  }
  function move(e) {
    const p = ptr.get(e.pointerId); if (!p) return; p.x = e.clientX; p.y = e.clientY;
    if (p.role === 'stick' && stick) stickMove(p);
    else if (p.role === 'pinch' && pinch && ptr.has(pinch.a) && ptr.has(pinch.b)) {
      const A = ptr.get(pinch.a), B = ptr.get(pinch.b), d = Math.hypot(A.x - B.x, A.y - B.y), r = d / pinch.d0;
      if (r > STICK.pinch) { D.zoom(-1); pinch.d0 = d; pinch.n = (pinch.n || 0) + 1; }        // пальцы врозь - ближе
      else if (r < 1 / STICK.pinch) { D.zoom(1); pinch.d0 = d; pinch.n = (pinch.n || 0) + 1; } // вместе - дальше
    }
  }
  function up(e) {
    const p = ptr.get(e.pointerId); if (!p) return; ptr.delete(e.pointerId);
    if (p.role === 'stick' && stick && stick.id === p.id) stickEnd();
    else if (p.role === 'act' && act && act.id === p.id) { act = null; if (e.type === 'pointercancel') actCancel(); else actUp(); }
    if (pinch && (p.id === pinch.a || p.id === pinch.b)) pinch = null;
  }
  addEventListener('pointerdown', down, true);
  addEventListener('pointermove', move, true);
  addEventListener('pointerup', up, true);
  addEventListener('pointercancel', up, true);
  addEventListener('blur', () => { ptr.clear(); if (stick) stickEnd(); if (act) { actCancel(); act = null; } pinch = null; });
  // страница не листается, не приближается и не выделяется пальцем; долгое нажатие - без меню (поля ввода - как обычно)
  const field = (t) => !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
  addEventListener('contextmenu', (e) => { if (!field(e.target)) e.preventDefault(); }, true);
  for (const g of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(g, (e) => e.preventDefault(), { passive: false });   // iOS: щипок страницы
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || e.target === canvas) e.preventDefault(); }, { passive: false });
  let lastEnd = 0;
  document.addEventListener('touchend', (e) => { const now = performance.now(); if (now - lastEnd < 320 && !field(e.target) && e.target === canvas) e.preventDefault(); lastEnd = now; }, { passive: false });   // двойное касание не приближает страницу

  const api = { pad, dbg: { get stick() { return stick && { ...stick }; }, get act() { return !!act; }, get pinch() { return pinch && { ...pinch }; }, rest: () => ({ ...rest }), inZone, onBar, base, toast: (t, sec) => econ && econ.toast(t, sec) } };
  window.__mobile = api;   // для проверок (tools/mobile-check.mjs)
  return api;
}
