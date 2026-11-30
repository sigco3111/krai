// Кнопка с жуком: баг-репорт или предложение прямо из игры (решение Лёши 26.11 13:34).
// Маленькая красная круглая кнопка в углу: на компьютере - правый нижний угол (панель кнопок - по центру внизу),
// на телефоне - правый край посередине высоты (джойстик слева внизу, панель справа внизу, полуциферблат и вера - сверху).
// Форма: "Ошибка / Предложение", текст до 500 знаков, "Отправить". К отчёту приложено: версия, сутки и ночь, кошелёк духа,
// жители, экран, браузер, режим и последние 5 ошибок страницы. Никаких личных данных.
//
// Пока форма открыта, игра стоит (__dbg.pause), а клавиши не доходят до духа:
//   - все поля и кнопки формы - INPUT и TEXTAREA (кнопки сделаны <input type="button">). Обработчики духа и камеры
//     (spirit.js, main.js) пропускают нажатия в полях ввода, поэтому пробел, WASD и стрелки пишутся в текст;
//   - щелчок по фону формы не уводит фокус из поля (иначе пробел ушёл бы духу и бросил очко);
//   - при открытии зажатые клавиши отпускаются (событие blur окна: так их сбрасывают spirit.js, main.js, mobile-input.js).
// Отправка - событием feedback.sent через тот же журнал (stats.deliver). Не дошло - кнопка "Скопировать отчёт".
const CSS = `
#krai-bug { position: fixed; right: var(--sr, 16px); bottom: var(--sb, 16px); z-index: 15; width: 34px; height: 34px; padding: 0; border-radius: 50%;
  border: 1px solid rgba(255, 220, 210, .35); background: #c8372d; color: #fff; display: grid; place-items: center; cursor: pointer;
  box-shadow: 0 2px 8px rgba(0, 0, 0, .35); opacity: .82; transition: opacity .2s ease, transform .2s ease; }
#krai-bug:hover, #krai-bug:focus-visible { opacity: 1; transform: scale(1.06); }
#krai-bug svg { width: 20px; height: 20px; display: block; }
body:not(.ready) #krai-bug, body.ui-hidden #krai-bug { display: none; }
@media (max-width: 640px) { #krai-bug { bottom: calc(var(--sb, 16px) + 66px); } }
.touch #krai-bug { bottom: auto; top: calc(50% - 17px); right: var(--sr, 16px); }
#krai-bugf { position: fixed; inset: 0; z-index: 40; display: grid; place-items: center; background: rgba(12, 9, 6, .45); }
#krai-bugf[hidden] { display: none; }
#krai-bugf .bx { width: min(380px, calc(100% - 28px)); max-height: calc(100% - 28px); overflow: auto; background: rgba(28, 20, 14, .96); border: 1px solid rgba(243, 234, 217, .2);
  border-radius: 14px; padding: 16px; color: #f3ead9; font: 14px/1.4 system-ui, -apple-system, 'Segoe UI', sans-serif; box-shadow: 0 10px 40px rgba(0, 0, 0, .5); }
#krai-bugf h2 { margin: 0 0 10px; font-size: 16px; }
#krai-bugf .seg { display: flex; gap: 6px; margin-bottom: 10px; }
#krai-bugf .seg label { flex: 1; position: relative; }
#krai-bugf .seg input { position: absolute; opacity: 0; inset: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
#krai-bugf .seg span { display: block; text-align: center; padding: 8px 6px; border-radius: 9px; border: 1px solid rgba(243, 234, 217, .22); font-size: 13.5px; }
#krai-bugf .seg input:checked + span { background: rgba(242, 179, 61, .22); border-color: #f2b33d; }
#krai-bugf .seg input:focus-visible + span { outline: 2px solid #f2b33d; outline-offset: 1px; }
#krai-bugf textarea { width: 100%; box-sizing: border-box; min-height: 110px; resize: vertical; padding: 9px 10px; border-radius: 9px; border: 1px solid rgba(243, 234, 217, .25);
  background: rgba(0, 0, 0, .25); color: inherit; font: inherit; font-size: 14px; }
#krai-bugf .cnt { text-align: right; font-size: 11.5px; opacity: .65; margin: 3px 0 6px; }
#krai-bugf .note { font-size: 11.5px; opacity: .7; margin: 0 0 12px; }
#krai-bugf .st { font-size: 13px; min-height: 1.3em; margin: 0 0 10px; }
#krai-bugf .row { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
#krai-bugf input[type=button] { font: inherit; font-size: 14px; padding: 9px 14px; min-height: 40px; border-radius: 10px; cursor: pointer; border: 1px solid rgba(243, 234, 217, .25); background: transparent; color: inherit; }
#krai-bugf input[type=button].go { background: #f2b33d; color: #2a1a08; border-color: #f2b33d; font-weight: 600; }
#krai-bugf input[type=button]:disabled { opacity: .45; cursor: default; }
#krai-bugf input[type=button][hidden] { display: none; }
`;
const BUG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M8 7.5a4 4 0 0 1 8 0"/><rect x="7" y="7.5" width="10" height="11.5" rx="5"/><path d="M12 10.5v8M4 13h3M17 13h3M4.5 8.5 7.3 10M19.5 8.5 16.7 10M4.5 18.5 7.4 16.8M19.5 18.5 16.6 16.8M9.5 4.5 8.5 3M14.5 4.5l1-1.5"/></svg>';
const MAX = 500;

// короткое имя браузера и системы: без полной строки браузера (по ней можно узнать человека)
export function browserOf(ua) {
  ua = String(ua || '');
  const m = /(YaBrowser|Edg|OPR|SamsungBrowser|Firefox|FxiOS|CriOS|Chrome)\/(\d+)/.exec(ua) || (/Safari/.test(ua) && /Version\/(\d+)/.exec(ua) && ['', 'Safari', /Version\/(\d+)/.exec(ua)[1]]);
  const b = m ? (m[1] === 'Edg' ? 'Edge' : m[1] === 'OPR' ? 'Opera' : m[1] === 'CriOS' ? 'Chrome' : m[1] === 'FxiOS' ? 'Firefox' : m[1]) + ' ' + m[2] : '기타';
  const os = /Android ([\d.]+)/.exec(ua), ios = /(?:iPhone|iPad).*? OS (\d+)/.exec(ua);
  return (b + ', ' + (os ? 'Android ' + os[1] : ios ? 'iOS ' + ios[1] : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '?')).slice(0, 48);
}

export function createBugReport(stats, version) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  // последние ошибки страницы: слушаем с самого начала, до открытия формы
  const errs = [];
  const note = (m) => { const s = String(m || '').replace(/\s+/g, ' ').trim().slice(0, 150); if (!s) return; errs.push(s); if (errs.length > 5) errs.shift(); };
  window.addEventListener('error', (e) => note((e.message || 'error') + (e.filename ? ' @' + String(e.filename).split('/').pop() + ':' + (e.lineno | 0) : '')));
  window.addEventListener('unhandledrejection', (e) => note('promise: ' + ((e.reason && e.reason.message) || e.reason)));
  try { const ce = console.error.bind(console); console.error = (...a) => { try { note(a.map((x) => (x && x.message) || String(x)).join(' ')); } catch (err) { /* не мешаем */ } ce(...a); }; } catch (err) { /* консоль не трогаем */ }

  let btn = null, box = null, open = false, wasPause = false, kind = 'bug', report = '';
  function info() {
    const D = window.__dbg || {}, p = { v: version, mode: D.spirit ? 'spirit' : 'old' };
    try { p.day = D.econ.S.day | 0; } catch (e) { /* нет экономики */ }
    try { p.night = D.siege.S.night | 0; p.phase = D.siege.S.isNight ? 'night' : (D.econ.S.phase || ''); } catch (e) { /* нет ночи */ }
    try { p.wallet = D.spirit.state().n | 0; p.spirit = D.spirit.born ? (D.spirit.sp.alive ? 'alive' : 'dead') : 'unborn'; } catch (e) { /* нет духа */ }
    try { p.folk = D.econ.state().people | 0; } catch (e) { /* нет жителей */ }
    try { p.active_s = Math.round(D.tele.active); } catch (e) { /* нет телеметрии */ }
    try { const A = D.life.audio._dbg; p.snd = [A.ac ? A.ac.state : 'noctx', 'rb' + A.rebuilds, 'heal' + (A.heals | 0), 'live' + A.live, 'gain' + (A.out ? Math.round(A.out.gain.value * 100) / 100 : '-'), A.clockStuck ? 'clockStuck' : 'clockOk', 'mute' + A.mute, 'deaf' + A.deaf, 'why:' + A.why.join('/')].join(' ').slice(0, 200); } catch (e) { /* нет звука */ }   // 28.11: звук пропал у Лёши на маке - отчёт покажет состояние
    p.screen = innerWidth + 'x' + innerHeight + '@' + (Math.round((devicePixelRatio || 1) * 100) / 100);
    p.device = document.documentElement.classList.contains('touch') ? 'phone' : 'desktop';
    p.browser = browserOf(navigator.userAgent);
    p.errors_n = errs.length; errs.forEach((m, i) => { p['e' + (i + 1)] = m; });
    return p;
  }
  function build() {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    btn = document.createElement('button'); btn.type = 'button'; btn.id = 'krai-bug'; btn.innerHTML = BUG;
    btn.title = '오류 또는 제안'; btn.setAttribute('aria-label', '오류 신고 또는 아이디어 제안');
    box = document.createElement('div'); box.id = 'krai-bugf'; box.hidden = true; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'krai-bug-h');
    box.innerHTML = '<div class="bx"><h2 id="krai-bug-h">개발자에게 보내기</h2>' +
      '<div class="seg" role="radiogroup" aria-label="종류"><label><input type="radio" name="krai-bk" value="bug" checked><span>오류</span></label><label><input type="radio" name="krai-bk" value="idea"><span>제안</span></label></div>' +
      '<textarea id="krai-bug-t" maxlength="' + MAX + '" aria-label="내용" placeholder="무슨 일이 있었나요? 무엇을 개선할까요?"></textarea><div class="cnt" id="krai-bug-c">0/' + MAX + '</div>' +
      '<p class="note">내용에 게임 버전, 낮과 밤, 영혼의 지갑, 주민 수, 화면 크기, 브라우저, 최근 페이지 오류를 함께 보냅니다. 이름 등 개인정보는 포함되지 않습니다.</p>' +
      '<p class="st" id="krai-bug-s" role="status" aria-live="polite"></p>' +
      '<div class="row"><input type="button" id="krai-bug-x" value="닫기"><input type="button" id="krai-bug-copy" value="리포트 복사" hidden><input type="button" class="go" id="krai-bug-go" value="보내기" disabled></div></div>';
    document.body.appendChild(btn); document.body.appendChild(box);
    const ta = box.querySelector('#krai-bug-t'), cnt = box.querySelector('#krai-bug-c'), go = box.querySelector('#krai-bug-go'), cp = box.querySelector('#krai-bug-copy'), x = box.querySelector('#krai-bug-x'), sEl = box.querySelector('#krai-bug-s');
    const sync = () => { cnt.textContent = ta.value.length + '/' + MAX; go.disabled = !ta.value.trim(); };
    ta.addEventListener('input', sync);
    box.querySelectorAll('input[type=radio]').forEach((r) => r.addEventListener('change', () => { kind = r.value; ta.placeholder = kind === 'bug' ? '무슨 일이 있었나요? 그 전에 무엇을 하셨나요?' : '무엇을 추가하거나 바꿀까요?'; }));
    // фон формы фокус не забирает: пробел и WASD остаются в поле, до духа не доходят
    box.addEventListener('pointerdown', (e) => { if (e.target === box || (e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA')) { e.preventDefault(); if (e.target === box) close(); } });
    // клавиши формы дальше неё не идут (клавиши панели main.js: T, M, H, P); Escape закрывает
    for (const t of ['keydown', 'keyup', 'keypress']) box.addEventListener(t, (e) => { e.stopPropagation(); if (t === 'keydown' && e.key === 'Escape') close(); });
    btn.addEventListener('click', show);
    x.addEventListener('click', close);
    go.addEventListener('click', () => {
      const p = { ...info(), kind, text: ta.value.trim().slice(0, MAX) }; report = text(p);
      go.disabled = true; sEl.textContent = '보내는 중...';
      stats.deliver('feedback.sent', p).then((ok) => {
        if (ok) { sEl.textContent = '감사합니다! 리포트가 개발자에게 전달되었습니다.'; ta.value = ''; sync(); setTimeout(() => { if (open) close(); }, 1600); }
        else { sEl.textContent = '보내지 못했어요. 리포트를 복사해서 개발자에게 직접 보내 주세요.'; cp.hidden = false; go.disabled = false; }
      });
    });
    cp.addEventListener('click', () => {
      const done = () => { sEl.textContent = '리포트를 복사했습니다.'; };
      const fall = () => { const t = document.createElement('textarea'); t.value = report; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;left:-9999px'; box.appendChild(t); t.select(); try { document.execCommand('copy'); done(); } catch (e) { sEl.textContent = '복사하지 못했어요: 리포트 텍스트를 직접 선택해 주세요.'; ta.value = report; } t.remove(); ta.focus(); };
      try { navigator.clipboard.writeText(report).then(done, fall); } catch (e) { fall(); }
    });
    box._ta = ta; box._s = sEl; box._cp = cp; box._go = go; box._sync = sync;
  }
  function text(p) {
    const head = (p.kind === 'bug' ? '오류' : '제안') + ' - Krai ' + p.v;
    const rest = Object.entries(p).filter(([k]) => !['kind', 'text', 'v'].includes(k)).map(([k, v]) => k + ': ' + v);
    return [head, '', p.text, '', ...rest].join('\n');
  }
  function show() {
    if (open || !box) return; open = true;
    window.dispatchEvent(new Event('blur'));   // отпустить зажатые клавиши и палец джойстика (spirit.js, main.js, mobile-input.js)
    const D = window.__dbg; wasPause = !!(D && D.pause); if (D) D.pause = true;   // игра на паузе: кадр не считается (main.js frame)
    box._s.textContent = ''; box._cp.hidden = true; box._sync(); box.hidden = false; box._ta.focus();
    stats.send('feedback.shown', { src: 'bug' });
  }
  function close() {
    if (!open) return; open = false; box.hidden = true;
    const D = window.__dbg; if (D) D.pause = wasPause;
    try { btn.focus({ preventScroll: true }); btn.blur(); } catch (e) { /* фокус не важен */ }
  }
  const api = { show, close, get open() { return open; }, info };
  window.__bug = api;   // для проверок
  if (document.body) build(); else document.addEventListener('DOMContentLoaded', build);
  return api;
}
