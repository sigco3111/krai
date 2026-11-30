// Статистика игры. Вызывается страницей из Telegram Mini App.
// Секреты лежат не в коде, а в переменных окружения проекта на Vercel:
//   BOT_TOKEN                 - токен бота от @BotFather (им проверяется подпись Telegram)
//   SUPABASE_URL              - адрес проекта Supabase
//   SUPABASE_PUBLISHABLE_KEY  - публичный ключ Supabase: сам по себе ничего писать не даёт
//   TRACK_SECRET              - пароль функций island_ingest и island_track; в базе лежит только его отпечаток
// Служебный ключ Supabase (полный доступ к базе) не нужен: серверу разрешено ровно одно действие - добавить события.
//
// Страница шлёт пачку событий: { initData, sid, v, events: [{ n, ev, t, p }] }.
//   sid - номер сессии (случайная строка), n - порядковый номер события в сессии,
//   ev - имя "объект.действие", t - миллисекунды от запуска страницы, p - свойства.
// Старый формат { initData, event, lands, path } тоже принимается: страницы прошлых версий могут быть ещё открыты у игроков.
const crypto = require('node:crypto');
const { KRAI_EVENTS, VERSION_RE } = require('./_krai-events.js');   // 26.11: события Krai принимаются и из Telegram

// Telegram подписывает данные пользователя токеном бота. Пересчитываем подпись и сравниваем:
// совпало - значит id настоящий и строку не подделали.
function verify(initData, token) {
  const p = new URLSearchParams(initData || ''), hash = p.get('hash');
  if (!hash) return null;
  p.delete('hash');
  const check = [...p.entries()].map(([k, v]) => k + '=' + v).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const calc = crypto.createHmac('sha256', secret).update(check).digest('hex');
  const a = Buffer.from(calc, 'hex'), b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  // подпись старше суток не принимаем: так перехваченную строку нельзя использовать вечно
  if (Date.now() / 1000 - Number(p.get('auth_date') || 0) > 86400) return null;
  try { return JSON.parse(p.get('user')); } catch (e) { return null; }
}

// Какие события сервер вообще принимает. Всё остальное отбрасывается: так в базу не попадёт мусор.
// Список повторяет .telemetry/tracking-plan.yaml.
const ALLOWED = new Set([
  'session.started', 'session.telegram', 'session.heartbeat', 'session.hidden', 'session.resumed', 'save.late_applied',
  'faith.collected', 'land.raise_started', 'land.raised', 'land.denied', 'building.completed',
  'path.offered', 'path.previewed', 'path.chosen', 'finale.reached', 'finale.tour_skipped', 'finale.tour_watched',
  'game.restart_asked', 'game.restarted', 'ui.toggled', 'tap.empty',
  'render.context_lost', 'render.context_restored', 'error.caught',
  'feedback.shown', 'feedback.sent', 'feedback.dismissed',
  ...KRAI_EVENTS,
]);
const KEY = /^[a-z0-9_]{1,24}$/;

// Свойства события: только числа, да/нет и короткие строки. Вложенность - один уровень и только числа
// (так приходят счётчики "по чему нажимали"). Длинный текст разрешён в одном месте: ответ игрока на вопрос.
function clean(p, ev) {
  const out = {}; let keys = 0;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return out;
  for (const [k, v] of Object.entries(p)) {
    if (keys >= 40) break; if (!KEY.test(k)) continue;
    if (typeof v === 'number') { if (Number.isFinite(v)) { out[k] = Math.round(v * 1000) / 1000; keys++; } }
    else if (typeof v === 'boolean') { out[k] = v; keys++; }
    else if (typeof v === 'string') { out[k] = v.slice(0, ev === 'feedback.sent' && k === 'text' ? 500 : 160); keys++; }
    else if (v && typeof v === 'object' && !Array.isArray(v)) {
      const sub = {}; let n = 0;
      for (const [k2, v2] of Object.entries(v)) { if (n >= 30) break; if (KEY.test(k2) && typeof v2 === 'number' && Number.isFinite(v2)) { sub[k2] = v2; n++; } }
      out[k] = sub; keys++;
    }
  }
  return out;
}
function cleanEvents(list) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const e of list.slice(0, 60)) {
    if (!e || typeof e !== 'object' || !ALLOWED.has(e.ev)) continue;
    const n = Number(e.n), t = Number(e.t);
    if (!Number.isInteger(n) || n < 0 || n > 9999) continue;
    out.push({ n, ev: e.ev, t: Number.isFinite(t) ? Math.max(0, Math.min(999999999, Math.round(t))) : 0, p: clean(e.p, e.ev) });
  }
  return out;
}

const OLD_EVENTS = new Set(['launch', 'replay', 'land', 'path']);
const PATHS = new Set(['steam', 'spirit', 'stone']);

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  const { BOT_TOKEN, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, TRACK_SECRET } = process.env;
  if (!BOT_TOKEN || !SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !TRACK_SECRET) return res.status(503).json({ ok: false, error: 'not configured' });
  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body || '{}'); } catch (e) { return res.status(400).json({ ok: false }); } }
  const user = verify(body.initData, BOT_TOKEN);
  if (!user || !Number.isSafeInteger(user.id)) return res.status(401).json({ ok: false });
  const rpc = (name, args) => fetch(SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/rpc/' + name, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_PUBLISHABLE_KEY },
    body: JSON.stringify({ p_secret: TRACK_SECRET, p_tg_id: user.id, ...args }),
  });

  // новый формат: пачка событий
  if (Array.isArray(body.events)) {
    if (typeof body.sid !== 'string' || !/^[a-z0-9]{8,32}$/.test(body.sid)) return res.status(400).json({ ok: false });
    const events = cleanEvents(body.events);
    if (!events.length) return res.status(200).json({ ok: true, added: 0 });
    const v = typeof body.v === 'string' && VERSION_RE.test(body.v) ? body.v : '';
    const r = await rpc('island_ingest', { p_sid: body.sid, p_v: v, p_events: events });
    let added = 0; if (r.ok) { try { added = Number(await r.json()) || 0; } catch (e) { /* ответ без числа - не страшно */ } }
    return res.status(r.ok ? 200 : 502).json({ ok: r.ok, added });
  }

  // старый формат: одно событие со счётчиком
  if (!OLD_EVENTS.has(body.event)) return res.status(400).json({ ok: false });
  const lands = Math.max(0, Math.min(9, parseInt(body.lands, 10) || 0));
  const path = PATHS.has(body.path) ? body.path : null;
  const r = await rpc('island_track', { p_event: body.event, p_lands: lands, p_path: path });
  return res.status(r.ok ? 200 : 502).json({ ok: r.ok });
};
module.exports.verify = verify;
module.exports.cleanEvents = cleanEvents;
