// Общий список событий Krai для приёма статистики (collect.js - браузер, track.js - Telegram).
// Файл с подчёркиванием в начале имени Vercel не делает отдельной функцией: это просто модуль для require.
// План событий и зачем каждое - в плане отслеживания проекта. Новое событие - сначала в план, потом сюда.
const KRAI_EVENTS = [
  'session.started', 'session.heartbeat', 'session.hidden', 'session.resumed', 'error.caught',
  'onboarding.step', 'spirit.born', 'land.raised', 'build.paid', 'build.done', 'tool.bought', 'folk.hired',
  'night.start', 'night.end', 'spirit.hit', 'spirit.out', 'spirit.died', 'game.lost', 'lair.raided', 'sacred.possessed', 'game.won',
  'feedback.shown', 'feedback.sent',
];
// версия страницы: старая "v23" или новая "krai-1126" (не длиннее 12 знаков - столько хранит база)
const VERSION_RE = /^(v\d{1,4}|krai-[a-z0-9-]{1,7})$/;
module.exports = { KRAI_EVENTS, VERSION_RE };
