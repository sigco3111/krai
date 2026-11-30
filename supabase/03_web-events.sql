-- Krai (26.11): отчёты по новым событиям. НЕ ОБЯЗАТЕЛЕН для приёма: события из браузера пишутся в ту же таблицу
-- island_events через ту же функцию island_ingest (файл 02_island-events.sql), схема не меняется.
-- Веб-игрок (api/collect.js) лежит с tg_id < 0 (отпечаток анонимного номера браузера), игрок Telegram - с tg_id > 0.
-- События Krai отличаются версией: v начинается с 'krai-'.
-- Применять в SQL-редакторе Supabase того же проекта, где island_events. Только представления (view): данные не трогает,
-- права как у прежних отчётов - anon и authenticated их не видят, смотреть из SQL-редактора.

-- Сессии Krai: одна строка на запуск
create or replace view public.krai_sessions_v with (security_invoker = true) as
select case when e.tg_id < 0 then 'web' else 'tg' end as src, right(e.tg_id::text, 4) as id_tail, e.sid, max(e.v) as v,
  min(e.ts) as started_at, max(e.ts) as last_event_at,
  max(island_num(e.props, 'active_s')) as active_s,
  max(e.props ->> 'device') filter (where e.ev = 'session.started') as device,
  max(e.props ->> 'mode') filter (where e.ev = 'session.started') as mode,
  bool_or(e.props ->> 'is_new' = 'true') filter (where e.ev = 'session.started') as is_new,
  max(island_num(e.props, 'session_number')) filter (where e.ev = 'session.started') as session_number,
  max(island_num(e.props, 'step')) filter (where e.ev = 'onboarding.step') as onboarding_max_step,
  max(island_num(e.props, 'day')) as day_max,
  max(island_num(e.props, 'night')) filter (where e.ev = 'night.end') as nights_survived_max,
  bool_or(e.ev = 'spirit.died') as died, bool_or(e.ev = 'game.lost') as lost_fire, bool_or(e.ev = 'game.won') as won,
  (array_agg(e.ev order by e.n desc) filter (where e.ev not in ('session.heartbeat', 'session.hidden', 'session.resumed')))[1] as last_action,
  count(*) filter (where e.ev = 'error.caught') as errors,
  count(*) filter (where e.ev = 'feedback.sent') as reports,
  count(*) as events
from public.island_events e left join public.island_players p on p.tg_id = e.tg_id
where e.v like 'krai-%' and not coalesce(p.is_internal, false)
group by e.tg_id, e.sid;

-- Онбординг: сколько сессий дошло до каждого шага и сколько секунд от предыдущего шага (медиана)
create or replace view public.krai_onboarding_v with (security_invoker = true) as
select island_num(e.props, 'step')::integer as step, e.props ->> 'name' as name, count(distinct e.sid) as sessions,
  round(percentile_cont(0.5) within group (order by island_num(e.props, 'since_prev_s'))::numeric) as median_since_prev_s,
  round(percentile_cont(0.5) within group (order by island_num(e.props, 'active_s'))::numeric) as median_at_s
from public.island_events e left join public.island_players p on p.tg_id = e.tg_id
where e.ev = 'onboarding.step' and e.v like 'krai-%' and not coalesce(p.is_internal, false)
group by 1, 2 order by 1;

-- Ночи: сколько начато и пережито, удары, унесённое, сломанные ворота, гибель
create or replace view public.krai_nights_v with (security_invoker = true) as
with s as (select island_num(e.props, 'night')::integer as night, count(*) filter (where e.ev = 'night.start') as started,
    count(*) filter (where e.ev = 'night.end' and e.props ->> 'survived' = 'true') as survived,
    round(avg(island_num(e.props, 'hits')) filter (where e.ev = 'night.end'), 1) as avg_hits,
    round(avg(island_num(e.props, 'stolen')) filter (where e.ev = 'night.end'), 1) as avg_stolen,
    round(avg(island_num(e.props, 'gates_broken')) filter (where e.ev = 'night.end'), 1) as avg_gates_broken,
    count(*) filter (where e.ev = 'spirit.out') as spirit_out,
    count(*) filter (where e.ev = 'spirit.died') as spirit_died,
    count(*) filter (where e.ev = 'game.lost') as fire_lost,
    round(avg(island_num(e.props, 'wallet')) filter (where e.ev = 'spirit.died'), 1) as died_wallet
  from public.island_events e left join public.island_players p on p.tg_id = e.tg_id
  where e.v like 'krai-%' and not coalesce(p.is_internal, false) and e.ev in ('night.start', 'night.end', 'spirit.out', 'spirit.died', 'game.lost')
  group by 1)
select * from s order by night;

-- Первые покупки: что игроки покупают первым, вторым, третьим
create or replace view public.krai_first_buys_v with (security_invoker = true) as
with b as (select e.sid, e.ev, coalesce(e.props ->> 'tool', e.props ->> 'type', e.props ->> 'kind', '') as what, e.props ->> 'kind' as kind,
    row_number() over (partition by e.tg_id, e.sid order by e.n) as k
  from public.island_events e left join public.island_players p on p.tg_id = e.tg_id
  where e.v like 'krai-%' and not coalesce(p.is_internal, false) and e.ev in ('build.paid', 'tool.bought', 'folk.hired'))
select k as nth, ev, kind, what, count(*) as times from b where k <= 3 group by 1, 2, 3, 4 order by 1, 5 desc;

-- Баг-репорты и предложения
create or replace view public.krai_feedback_v with (security_invoker = true) as
select e.ts, case when e.tg_id < 0 then 'web' else 'tg' end as src, right(e.tg_id::text, 4) as id_tail, e.v,
  e.props ->> 'kind' as kind, e.props ->> 'text' as text, island_num(e.props, 'day') as day, island_num(e.props, 'night') as night,
  e.props ->> 'phase' as phase, island_num(e.props, 'wallet') as wallet, island_num(e.props, 'folk') as folk, e.props ->> 'mode' as mode,
  e.props ->> 'device' as device, e.props ->> 'screen' as screen, e.props ->> 'browser' as browser,
  concat_ws(' | ', e.props ->> 'e1', e.props ->> 'e2', e.props ->> 'e3', e.props ->> 'e4', e.props ->> 'e5') as errors
from public.island_events e
where e.ev = 'feedback.sent' and e.v like 'krai-%'
order by e.ts desc;

revoke all on public.krai_sessions_v, public.krai_onboarding_v, public.krai_nights_v, public.krai_first_buys_v, public.krai_feedback_v from anon, authenticated;

-- Проверка, что события доходят (последние 20):
-- select ts, case when tg_id < 0 then 'web' else 'tg' end as src, sid, v, n, ev, props from public.island_events where v like 'krai-%' order by id desc limit 20;
