// Журнал событий игры: что игрок делал, в каком порядке и на чём остановился.
// Страница копит события и раз в несколько секунд шлёт их пачкой на свой же сервер. Два пути:
//   - Telegram Mini App: на /api/track вместе с подписанной строкой Telegram (initData). Сервер проверяет подпись токеном бота,
//     поэтому подделать чужой id нельзя. Токена бота в этой странице нет и быть не должно;
//   - обычный браузер (Krai на конкурсе, 26.11): на /api/collect без входа, с анонимным номером игрока (pid, случайная строка
//     в памяти браузера - ни имени, ни адреса). Сервер принимает только события из своего списка и режет длину и частоту.
// Если сервер отвечает 404/503 (статистика не настроена, файл открыт с диска, проверочный сервер) - журнал тихо выключается
// и дальше копит события только для проверок (peek). Игре он никогда не мешает: ошибки сети глотаются.
//
// Пачками, а не по одному, по двум причинам: меньше запросов с телефона и ни одного запроса в момент действия,
// когда важна скорость кадра. У каждого события есть номер внутри сессии, поэтому повторная отправка ничего не задваивает.
//
// Здесь же запускаются два модуля Krai, чтобы не трогать main.js (его параллельно правят другие исполнители):
// krai-watch.js - события партии (дух, ночи, покупки, победа) по состоянию игры из window.__dbg, и bugreport.js - кнопка с жуком.
import { startWatch } from './krai-watch.js';
import { createBugReport } from './bugreport.js';
import { createPrivacy } from './privacy.js';

export const VERSION = 'krai-1126';   // не длиннее 12 знаков: столько хранит база (island_ingest, поле v)

const HAS_LOC = typeof location !== 'undefined';
// ?new main.js стирает из адреса сразу при запуске: запоминаем здесь, модуль выполняется раньше тела main.js
const NEW_AT_LOAD = HAS_LOC && /[?&]new\b/.test(location.search);
const IN_TG = typeof window !== 'undefined' && !!(window.TelegramWebviewProxy || (HAS_LOC && /tgWebApp/.test(location.hash)));
// веб-путь: только со своего сайта (http/https), не в Telegram, не с ?nostats
const WEB_OK = false && HAS_LOC && !IN_TG && /^https?:$/.test(location.protocol) && !/[?&]nostats\b/.test(location.search);
// эти события дополняются снимком партии Krai (сутки, ночь, кошелёк, жители) - его даёт krai-watch.js
const DECOR = new Set(['session.started', 'session.heartbeat', 'session.hidden', 'error.caught']);

// выбор игрока "не собирать статистику" (заставка или кнопка в панели): хранится в памяти браузера, не в куки
const OFF_KEY = 'krai-stats';
export function statsOff() { try { return localStorage.getItem(OFF_KEY) === 'off'; } catch (e) { return false; } }
function rnd(len) { try { return Array.from(crypto.getRandomValues(new Uint8Array(len)), (b) => (b % 36).toString(36)).join(''); } catch (e) { return (Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) + '000000000000').slice(0, len); } }
// анонимный номер игрока для веба: один на браузер, чтобы считать игроков и возвраты. Не связан ни с чем личным
function playerId() { let p = ''; try { p = localStorage.getItem('krai-pid') || ''; if (!/^[a-z0-9]{16}$/.test(p)) { p = rnd(16); localStorage.setItem('krai-pid', p); } } catch (e) { p = p || rnd(16); } return p; }

export function createStats() {
  let tg = null, avail = false, off = statsOff(), web = false, n = 0, timer = 0, busy = false, fails = 0, pauseUntil = 0;
  const t0 = performance.now(), queue = [], log = [];
  let base = {}, snap = null;   // base - постоянные свойства session.started (режим, ?new), snap - снимок партии
  // номер сессии: случайная строка, новая при каждом запуске страницы
  const sid = rnd(12), pid = WEB_OK ? playerId() : '';
  const url = () => (web ? '/api/collect' : '/api/track');
  const body = (events) => JSON.stringify(web ? { pid, sid, v: VERSION, events } : { initData: tg.initData, sid, v: VERSION, events });
  // avail - есть куда слать (Telegram или веб) и сервер не отказал; off - игрок выключил статистику
  const isOn = () => avail && !off;
  const plan = (ms) => { if (!timer && isOn()) timer = setTimeout(() => { timer = 0; flush(); }, ms); };
  const retry = (len) => { busy = false; fails++; if (fails > 4) { queue.splice(0, len); fails = 0; } plan(15000); }; // пять неудач подряд - пачку бросаем, игра важнее статистики
  // ответ сервера: не настроен или не принимает - выключаемся насовсем; просит реже - ждём минуту
  const refuse = (r) => { if ([400, 401, 403, 404, 405, 413, 503].includes(r.status)) { avail = false; busy = false; queue.length = 0; return true; } if (r.status === 429) { busy = false; pauseUntil = performance.now() + 60000; plan(60000); return true; } return false; };
  // force - страница закрывается: шлём сразу всё, что есть, не дожидаясь ответа на прошлую пачку
  function flush(force = false) {
    if (!isOn() || !queue.length || (busy && !force)) return;
    if (!force && performance.now() < pauseUntil) { plan(pauseUntil - performance.now()); return; }
    const batch = queue.slice(0, 40); busy = true;
    try {
      fetch(url(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body(batch), keepalive: true })
        .then((r) => {
          if (r.ok) { busy = false; fails = 0; for (const e of batch) { const i = queue.indexOf(e); if (i >= 0) queue.splice(i, 1); } if (queue.length) plan(1500); }
          else if (!refuse(r)) retry(batch.length);
        }).catch(() => retry(batch.length));
    } catch (e) { retry(batch.length); }
  }
  function make(ev, p) {
    if (DECOR.has(ev)) { let s = null; try { s = snap && snap(); } catch (e) { /* снимок не должен ломать отправку */ } p = { ...p, ...(ev === 'session.started' ? base : null), ...s }; }
    return { n: n++, ev, t: Math.round(performance.now() - t0), p };
  }
  const api = {
    sid,
    // вызвать, когда библиотека Telegram загрузилась: с этого момента события уходят на сервер
    ready(webApp) { if (!webApp || !webApp.initData) return; tg = webApp; web = false; avail = true; flush(); },
    // urgent - событие важное или страница может закрыться: не ждём общей пачки
    send(ev, p = {}, urgent = false) {
      if (n >= 700) return; // потолок на сессию
      const e = make(ev, p); log.push(e); if (off) return;   // выключено игроком: событие остаётся только в странице (peek)
      queue.push(e);
      if (!avail && queue.length > 300) queue.shift();
      if (urgent) flush(); else plan(10000);
    },
    // отправить одно событие сразу и узнать, дошло ли (баг-репорт: не дошло - игрок копирует отчёт руками).
    // Уходит и при выключенной статистике: игрок сам нажал "Отправить" (так и написано в форме)
    deliver(ev, p = {}) {
      if (n >= 760) return Promise.resolve(false);
      const e = make(ev, p); log.push(e);
      if (!avail) return Promise.resolve(false);
      try {
        return fetch(url(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body([e]), keepalive: true })
          .then((r) => { if (r.ok) return true; refuse(r); return false; }).catch(() => false);
      } catch (e2) { return Promise.resolve(false); }
    },
    flush,
    get on() { return isOn(); },
    get off() { return off; },
    // переключатель игрока: false - не собирать (что не ушло - стирается), true - снова собирать
    setEnabled(v) { off = !v; try { localStorage.setItem(OFF_KEY, off ? 'off' : 'on'); } catch (e) { /* нет памяти: действует до перезагрузки */ } if (off) queue.length = 0; else flush(); },
    get web() { return web; },
    // постоянные свойства первой строки сессии и снимок партии (krai-watch.js)
    setBase(p) { base = { ...base, ...p }; },
    setSnap(fn) { snap = fn; },
    // для проверок: все события сессии, в том числе те, что никуда не ушли
    peek() { return log; },
    get queue() { return queue; },
  };
  base = { is_new: NEW_AT_LOAD, src: IN_TG ? 'tg' : WEB_OK ? 'web' : 'local' };
  // веб: начинаем слать чуть погодя, когда игра уже грузится (первые события лягут в одну пачку)
  if (WEB_OK) setTimeout(() => { if (!avail && !tg) { web = true; avail = true; flush(); } }, 1500);
  try { startWatch(api); } catch (e) { /* без событий партии игра идёт как шла */ }
  try { /* 한국어판: 서버가 없어 버그 리포트 버튼을 만들지 않음 */ } catch (e) { /* без кнопки тоже играть можно */ }
  try { createPrivacy(api); } catch (e) { /* без строки на заставке игра идёт */ }
  return api;
}
