// Приём статистики Krai из обычного браузера (без Telegram). Сделано 26.11 для конкурсной версии.
// Пишет в ту же базу и тем же способом, что track.js: функция island_ingest в Supabase с паролем сервера.
// Переменные окружения проекта на Vercel - те же, что у track.js (новых нет):
//   SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, TRACK_SECRET. BOT_TOKEN здесь не нужен.
//
// Страница шлёт пачку: { pid, sid, v, events: [{ n, ev, t, p }] }.
//   pid - анонимный номер браузера (16 случайных знаков из localStorage), sid - номер сессии, остальное как в track.js.
// Входа нет, поэтому подпись проверить нечем. Вместо неё - ограничения:
//   - только события Krai из общего списка (_krai-events.js), свойства - числа, да/нет и короткие строки;
//   - пачка не больше 40 событий и 48 КБ, строка до 160 знаков (текст баг-репорта - до 500);
//   - не чаще 30 пачек в минуту с одного адреса и 120 пачек на сессию (в памяти функции; база сверху режет 900 событий
//     на сессию и 8000 в сутки на игрока).
// Игрок в базе: island_events.tg_id = отрицательное число из отпечатка pid. У настоящих id Telegram оно всегда
// положительное, поэтому веб-игроки не пересекаются с Telegram и видны в отчётах как tg_id < 0. Схему менять не нужно.
// IP-адрес используется только для ограничения частоты, живёт в памяти функции около минуты и в базу не пишется.
const crypto = require('node:crypto');
const { KRAI_EVENTS, VERSION_RE } = require('./_krai-events.js');

const ALLOWED = new Set(KRAI_EVENTS);
const KEY = /^[a-z0-9_]{1,24}$/;
const LONG = { text: 500 };   // длинный текст разрешён только в баг-репорте
const MAX_BYTES = 48 * 1024, MAX_EVENTS = 40, PER_MIN = 30, PER_SID = 120;

// пид -> отрицательный номер игрока (48 бит отпечатка: столкновения практически невозможны)
function webId(pid) { const h = crypto.createHash('sha256').update('krai-web:' + pid).digest(); return -(h.readUIntBE(0, 6) + 1); }

function clean(p, ev) {
  const out = {}; let keys = 0;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return out;
  for (const [k, v] of Object.entries(p)) {
    if (keys >= 40) break; if (!KEY.test(k)) continue;
    if (typeof v === 'number') { if (Number.isFinite(v)) { out[k] = Math.round(v * 1000) / 1000; keys++; } }
    else if (typeof v === 'boolean') { out[k] = v; keys++; }
    else if (typeof v === 'string') { out[k] = v.slice(0, ev === 'feedback.sent' && LONG[k] ? LONG[k] : 160); keys++; }
    else if (v && typeof v === 'object' && !Array.isArray(v)) {   // один уровень вложенности и только числа (счётчики)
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
  for (const e of list.slice(0, MAX_EVENTS)) {
    if (!e || typeof e !== 'object' || !ALLOWED.has(e.ev)) continue;
    const n = Number(e.n), t = Number(e.t);
    if (!Number.isInteger(n) || n < 0 || n > 9999) continue;
    out.push({ n, ev: e.ev, t: Number.isFinite(t) ? Math.max(0, Math.min(999999999, Math.round(t))) : 0, p: clean(e.p, e.ev) });
  }
  return out;
}

// ограничение частоты: в памяти одного экземпляра функции (Vercel держит его тёплым минуты). Не броня, но от сломанной
// страницы или простого скрипта-спамера спасает; потолки базы - второй рубеж
const byIp = new Map(), bySid = new Map();
function limited(ip, sid) {
  const now = Date.now();
  if (byIp.size > 5000) byIp.clear(); if (bySid.size > 20000) bySid.clear();
  let r = byIp.get(ip); if (!r || now - r.t > 60000) { r = { t: now, n: 0 }; byIp.set(ip, r); }
  r.n++; const s = (bySid.get(sid) || 0) + 1; bySid.set(sid, s);
  return r.n > PER_MIN || s > PER_SID;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, TRACK_SECRET } = process.env;
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !TRACK_SECRET) return res.status(503).json({ ok: false, error: 'not configured' });
  if (Number(req.headers['content-length'] || 0) > MAX_BYTES) return res.status(413).json({ ok: false });
  let body = req.body || {};
  if (typeof body === 'string') { if (body.length > MAX_BYTES) return res.status(413).json({ ok: false }); try { body = JSON.parse(body || '{}'); } catch (e) { return res.status(400).json({ ok: false }); } }
  if (!body || typeof body !== 'object') return res.status(400).json({ ok: false });
  if (typeof body.sid !== 'string' || !/^[a-z0-9]{8,32}$/.test(body.sid)) return res.status(400).json({ ok: false });
  if (typeof body.pid !== 'string' || !/^[a-z0-9]{12,32}$/.test(body.pid)) return res.status(400).json({ ok: false });
  if (!Array.isArray(body.events) || body.events.length > MAX_EVENTS) return res.status(400).json({ ok: false });
  const ip = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || '').split(',')[0].trim();
  if (limited(ip, body.sid)) return res.status(429).json({ ok: false });
  const events = cleanEvents(body.events);
  if (!events.length) return res.status(200).json({ ok: true, added: 0 });
  const v = typeof body.v === 'string' && VERSION_RE.test(body.v) ? body.v : '';
  const r = await fetch(SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/rpc/island_ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_PUBLISHABLE_KEY },
    body: JSON.stringify({ p_secret: TRACK_SECRET, p_tg_id: webId(body.pid), p_sid: body.sid, p_v: v, p_events: events }),
  });
  let added = 0; if (r.ok) { try { added = Number(await r.json()) || 0; } catch (e) { /* ответ без числа - не страшно */ } }
  return res.status(r.ok ? 200 : 502).json({ ok: r.ok, added });
};
module.exports.cleanEvents = cleanEvents;
module.exports.webId = webId;
