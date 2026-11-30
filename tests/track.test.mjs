// Проверка серверной функции без сети: подпись Telegram делаем сами вымышленным токеном, базу подменяем.
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const handler = require('../api/track.js');
const TOKEN = '123456:FAKE-TOKEN-FOR-TEST';
function sign(user, ageSec = 10) {
  const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000) - ageSec), query_id: 'AAA', user: JSON.stringify(user) });
  const check = [...p.entries()].map(([k, v]) => k + '=' + v).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  p.set('hash', crypto.createHmac('sha256', secret).update(check).digest('hex')); return p.toString();
}
Object.assign(process.env, { BOT_TOKEN: TOKEN, SUPABASE_URL: 'https://db.test', SUPABASE_PUBLISHABLE_KEY: 'pk', TRACK_SECRET: 'sec' });
let calls = [];
globalThis.fetch = async (url, opt) => { const b = JSON.parse(opt.body); calls.push({ url, b }); return { ok: true, json: async () => (b.p_events ? b.p_events.length : null) }; };
const call = async (method, body) => { calls = []; let status = 0, out = null; const res = { status(s) { status = s; return this; }, json(o) { out = o; return this; } }; await handler({ method, body }, res); return { status, out, calls }; };
const good = sign({ id: 777000111, first_name: 'T' });
const show = (name, r, extra = '') => console.log(name + ':', r.status, JSON.stringify(r.out), extra);
let r = await call('GET', {}); show('GET', r);
r = await call('POST', { initData: 'hash=00', sid: 'abcdefgh12', events: [] }); show('плохая подпись', r);
r = await call('POST', { initData: sign({ id: 5 }, 90000), sid: 'abcdefgh12', events: [{ n: 0, ev: 'session.started', t: 1, p: {} }] }); show('подпись старше суток', r);
r = await call('POST', { initData: good, sid: 'BAD', events: [{ n: 0, ev: 'session.started', t: 1, p: {} }] }); show('плохой sid', r);
r = await call('POST', JSON.stringify({ initData: good, sid: 'abcdefgh12', v: 'v22', events: [
  { n: 0, ev: 'session.started', t: 12.7, p: { restart: false, lands_restored: 2, gpu: 'x'.repeat(400), 'Bad Key': 1, nested: { a: 1, b: 'no', c: { d: 1 } }, arr: [1, 2], nan: NaN, frame_ms: 27.123456 } },
  { n: 1, ev: 'hack.attempt', t: 1, p: {} }, { n: -1, ev: 'land.raised', t: 1, p: {} }, { n: 2, ev: 'feedback.sent', t: 9e12, p: { text: 'я'.repeat(900), choices: 'wait,control' } },
] })); show('пачка строкой', r, '\n  ушло в базу: ' + JSON.stringify(r.calls[0] && { url: r.calls[0].url, tg: r.calls[0].b.p_tg_id, sid: r.calls[0].b.p_sid, v: r.calls[0].b.p_v, secret: r.calls[0].b.p_secret === 'sec', events: r.calls[0].b.p_events.map((e) => ({ n: e.n, ev: e.ev, t: e.t, keys: Object.keys(e.p).join(','), gpuLen: (e.p.gpu || '').length, textLen: (e.p.text || '').length, nested: e.p.nested, frame: e.p.frame_ms })) }));
r = await call('POST', { initData: good, sid: 'abcdefgh12', events: [{ n: 0, ev: 'nope.nope' }] }); show('только мусор', r, 'вызовов базы: ' + r.calls.length);
r = await call('POST', '{не json'); show('битое тело', r);
r = await call('POST', { initData: good, event: 'land', lands: 4 }); show('старый формат', r, r.calls[0] && r.calls[0].url);
r = await call('POST', { initData: good, event: 'zzz' }); show('старый формат, чужое событие', r);
