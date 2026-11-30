// Вопрос игроку в финале: "чего не хватает острову?".
// Цифры показывают, где игрок ушёл, но не почему. Этот вопрос закрывает вторую половину.
// Показывается один раз после выбора пути. "Не сейчас" откладывает до следующего захода, после второго отказа больше не спрашиваем.
// Вне Telegram ответ некуда отправить, поэтому там вопрос не показывается (для проверок есть адрес с ?fb).
const KEY = 'island-fb';

export function createFeedback(stats, info) {
  const box = null; /* 한국어판: 응답을 받을 서버가 없어 설문 창을 끔 */ if (!box) return { update() {}, hurry() {}, get open() { return false; } };
  const chips = [...box.querySelectorAll('.chip')], text = document.getElementById('fb-text'), sendBtn = document.getElementById('fb-send'), skipBtn = document.getElementById('fb-skip'), head = document.getElementById('fb-h');
  const FORCE = /[?&]fb/.test(location.search);
  let st = 0; try { st = parseInt(localStorage.getItem(KEY), 10) || 0; } catch (e) { /* нет памяти */ } // 0 не спрашивали, 1 отложил один раз, 9 больше не спрашивать
  let shown = false, open = false, timer = 0, askedThisSession = false;
  const remember = (v) => { st = v; try { localStorage.setItem(KEY, String(v)); } catch (e) { /* нет памяти */ } };
  const close = () => { open = false; box.classList.remove('open'); setTimeout(() => { box.hidden = true; }, 350); };
  const picked = () => chips.filter((c) => c.getAttribute('aria-pressed') === 'true').map((c) => c.dataset.k);
  const sync = () => { sendBtn.disabled = !picked().length && !text.value.trim(); };
  chips.forEach((c) => c.addEventListener('click', () => { c.setAttribute('aria-pressed', String(c.getAttribute('aria-pressed') !== 'true')); sync(); }));
  text.addEventListener('input', sync);
  skipBtn.addEventListener('click', () => { stats.send('feedback.dismissed', { ...info(), times: st + 1 }); remember(st >= 1 ? 9 : 1); close(); });
  sendBtn.addEventListener('click', () => {
    stats.send('feedback.sent', { ...info(), choices: picked().join(','), text: text.value.trim().slice(0, 300) }, true);
    remember(9); head.textContent = '부족이 들었습니다. 감사합니다.'; box.classList.add('thanks'); setTimeout(close, 1800);
  });
  function show() { if (shown) return; shown = true; open = true; askedThisSession = true; box.hidden = false; requestAnimationFrame(() => box.classList.add('open')); stats.send('feedback.shown', info()); }
  return {
    get open() { return open; },
    // вызывается каждый кадр: finale - путь выбран и перемены закончились, busy - на экране облёт или другое окно
    update(dt, finale, busy) {
      if (shown || askedThisSession || st >= 9 || !(stats.on || FORCE) || !finale) return;
      timer += dt; if (timer > 30 && !busy) show();
    },
    // игрок прервал финальный облёт: ждать его конца незачем
    hurry() { timer = Math.max(timer, 26); },
  };
}
