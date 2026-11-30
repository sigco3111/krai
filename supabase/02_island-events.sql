-- Журнал событий Krai.
-- Раньше в базе была одна строка на игрока со счётчиками. Она отвечает на вопрос "сколько",
-- но не на вопрос "где и почему ушёл". Здесь каждое действие игрока лежит отдельной строкой.
--
-- Правила те же, что у island_players:
--   напрямую в таблицы никто писать и читать не может (RLS включён, права у anon и authenticated отозваны);
--   запись идёт только через функцию island_ingest, а она требует пароль сервера (TRACK_SECRET на Vercel);
--   в базе лежит только отпечаток пароля.

alter table public.island_players add column if not exists is_internal boolean not null default false; -- свои и тестовые аккаунты: в отчёты не попадают

create table if not exists public.island_events (
  id     bigint generated always as identity primary key,
  tg_id  bigint not null,                       -- id пользователя Telegram
  sid    text not null,                         -- номер сессии: случайная строка, которую страница придумывает при запуске
  n      integer not null,                      -- порядковый номер события внутри сессии
  ev     text not null,                         -- имя события: объект.действие
  t_ms   integer not null default 0,            -- миллисекунд от запуска страницы (часы игрока)
  props  jsonb not null default '{}'::jsonb,    -- свойства события
  v      text,                                  -- версия игры
  ts     timestamptz not null default now(),    -- когда событие дошло до сервера
  unique (tg_id, sid, n)                        -- повторная отправка той же пачки ничего не задваивает
);
create index if not exists island_events_player_idx on public.island_events (tg_id, ts);
create index if not exists island_events_ev_idx on public.island_events (ev, ts);
alter table public.island_events enable row level security;
revoke all on table public.island_events from anon, authenticated;

-- число из свойств события: если там не число, вернёт пусто, а не ошибку
create or replace function public.island_num(j jsonb, k text) returns numeric
language sql immutable set search_path = public, pg_temp as $$
  select case when jsonb_typeof(j -> k) = 'number' then (j ->> k)::numeric end
$$;
revoke all on function public.island_num(jsonb, text) from public, anon, authenticated;

-- Приём пачки событий. Возвращает, сколько строк добавлено.
create or replace function public.island_ingest(p_secret text, p_tg_id bigint, p_sid text, p_v text, p_events jsonb)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare want text; have integer; added integer := 0; r record; lc integer;
begin
  select value into want from island_config where name = 'track_secret_sha256';
  if want is null or encode(sha256(convert_to(coalesce(p_secret, ''), 'UTF8')), 'hex') <> want then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' then return 0; end if;
  if coalesce(p_sid, '') !~ '^[a-z0-9]{8,32}$' then return 0; end if;
  -- потолки, чтобы сломанная или чужая страница не залила базу
  select count(*) into have from island_events where tg_id = p_tg_id and sid = p_sid;
  if have >= 900 then return 0; end if;
  select count(*) into have from island_events where tg_id = p_tg_id and ts > now() - interval '1 day';
  if have >= 8000 then return 0; end if;

  insert into island_players (tg_id) values (p_tg_id) on conflict (tg_id) do nothing;
  for r in
    with src as (
      select case when (e ->> 'n') ~ '^\d{1,5}$' then (e ->> 'n')::integer end as n, e ->> 'ev' as ev,
             case when (e ->> 't') ~ '^\d{1,9}$' then (e ->> 't')::integer else 0 end as t,
             case when jsonb_typeof(e -> 'p') = 'object' and pg_column_size(e -> 'p') <= 4000 then e -> 'p' else '{}'::jsonb end as p
      from jsonb_array_elements(p_events) with ordinality as x(e, ord)
      where ord <= 60 and (e ->> 'n') ~ '^\d{1,5}$' and (e ->> 'ev') ~ '^[a-z_]{2,20}\.[a-z_]{2,24}$'
    ), ins as (
      insert into island_events (tg_id, sid, n, ev, t_ms, props, v)
      select p_tg_id, p_sid, n, ev, t, p, left(coalesce(p_v, ''), 12) from src
      on conflict (tg_id, sid, n) do nothing
      returning ev, props
    )
    select ev, props from ins
  loop
    added := added + 1;
    -- строка игрока со счётчиками живёт дальше: её удобно смотреть одним взглядом
    if r.ev = 'session.started' then
      lc := coalesce(island_num(r.props, 'lands_restored'), 0)::integer;
      if r.props ->> 'restart' = 'true' then
        update island_players set replays = replays + 1, lands_now = 0 where tg_id = p_tg_id;
      else
        update island_players set launches = launches + 1, lands_now = least(greatest(lc, 0), 9) where tg_id = p_tg_id;
      end if;
    elsif r.ev = 'land.raised' then
      lc := least(greatest(coalesce(island_num(r.props, 'lands_count'), 0)::integer, 0), 9);
      update island_players set lands_total = lands_total + 1, lands_now = lc, lands_max = greatest(lands_max, lc) where tg_id = p_tg_id;
    elsif r.ev = 'path.chosen' and r.props ->> 'path' in ('steam', 'spirit', 'stone') then
      update island_players set last_path = r.props ->> 'path' where tg_id = p_tg_id;
    end if;
  end loop;
  update island_players set last_seen = now() where tg_id = p_tg_id;
  return added;
end $$;
revoke all on function public.island_ingest(text, bigint, text, text, jsonb) from public;
grant execute on function public.island_ingest(text, bigint, text, text, jsonb) to anon, service_role;
-- вошедшим пользователям Supabase функции не нужны: в игре таких нет
revoke execute on function public.island_ingest(text, bigint, text, text, jsonb) from authenticated;
revoke execute on function public.island_track(text, bigint, text, integer, text) from authenticated;

-- ---------- готовые отчёты ----------
-- Все отчёты считают только чужих игроков (is_internal = false). Смотреть их можно в SQL-редакторе Supabase.

-- Сессии: одна строка на запуск игры
create or replace view public.island_sessions_v with (security_invoker = true) as
select right(e.tg_id::text, 4) as id_tail, coalesce(p.is_internal, false) as is_internal, e.sid, max(e.v) as v,
  min(e.ts) as started_at, max(e.ts) as last_event_at,
  max(island_num(e.props, 'active_s')) as active_s,
  coalesce(max(island_num(e.props, 'lands_count')), max(island_num(e.props, 'lands_restored')), 0) as lands_end,
  max(island_num(e.props, 'lands_restored')) filter (where e.ev = 'session.started') as lands_restored,
  bool_or(e.props ->> 'restart' = 'true') filter (where e.ev = 'session.started') as is_restart,
  max(e.props ->> 'save_source') filter (where e.ev = 'session.started') as save_source,
  coalesce(max(e.props ->> 'path') filter (where e.ev = 'path.chosen'), max(e.props ->> 'path_restored') filter (where e.ev = 'session.started')) as path,
  (array_agg(e.ev order by e.n desc) filter (where e.ev not in ('session.heartbeat', 'session.hidden', 'session.resumed')))[1] as last_action,
  (array_agg(e.props ->> 'hint' order by e.n desc) filter (where e.props ? 'hint'))[1] as last_hint,
  max(island_num(e.props, 'wait_s')) as wait_s, max(island_num(e.props, 'first_wait_s')) as first_wait_s,
  max(island_num(e.props, 'ripe_idle_s')) as ripe_idle_s, max(island_num(e.props, 'go_idle_s')) as go_idle_s,
  max(island_num(e.props, 'taps')) as taps, max(island_num(e.props, 'drags')) as drags, max(island_num(e.props, 'pinches')) as pinches,
  count(*) filter (where e.ev = 'tap.empty') as empty_taps,
  round(avg(island_num(e.props, 'frame_ms')) filter (where e.ev = 'session.heartbeat'), 1) as frame_ms,
  max(coalesce(e.props ->> 'platform', '')) filter (where e.ev in ('session.started', 'session.telegram')) as platform,
  max(e.props ->> 'device') filter (where e.ev = 'session.started') as device,
  max(e.props ->> 'model') filter (where e.ev = 'session.started') as model,
  max(e.props ->> 'gpu') filter (where e.ev = 'session.started') as gpu,
  max(island_num(e.props, 'load_ms')) filter (where e.ev = 'session.started') as load_ms,
  count(*) filter (where e.ev = 'error.caught') as errors,
  count(*) filter (where e.ev = 'render.context_lost') as context_lost,
  count(*) as events
from public.island_events e left join public.island_players p on p.tg_id = e.tg_id
group by e.tg_id, p.is_internal, e.sid;

-- Воронка: сколько игроков дошло до каждого шага
create or replace view public.island_funnel_v with (security_invoker = true) as
with pl as (
  select e.tg_id,
    bool_or(e.ev = 'session.started') as s1,
    bool_or(e.ev = 'faith.collected') as s2,
    bool_or(e.ev = 'land.raised') as s3,
    bool_or(e.ev = 'land.raised' and island_num(e.props, 'lands_count') >= 3) as s4,
    bool_or(e.ev = 'land.raised' and island_num(e.props, 'lands_count') >= 6) as s5,
    bool_or(e.ev = 'land.raised' and island_num(e.props, 'lands_count') >= 9) as s6,
    bool_or(e.ev = 'path.offered') as s7,
    bool_or(e.ev = 'path.chosen') as s8,
    bool_or(e.ev = 'finale.reached') as s9,
    bool_or(e.ev = 'feedback.sent') as s10
  from public.island_events e join public.island_players p on p.tg_id = e.tg_id and not p.is_internal
  group by e.tg_id
), tot as (select count(*) filter (where s1) as n from pl)
select x.step_no, x.step, x.players, case when tot.n > 0 then round(100.0 * x.players / tot.n) end as pct
from tot, lateral (values
  (1, 'открыл игру', (select count(*) from pl where s1)),
  (2, 'собрал первый шар веры', (select count(*) from pl where s2)),
  (3, 'поднял первую землю', (select count(*) from pl where s3)),
  (4, 'поднял 3 земли', (select count(*) from pl where s4)),
  (5, 'поднял 6 земель', (select count(*) from pl where s5)),
  (6, 'поднял все 9', (select count(*) from pl where s6)),
  (7, 'увидел выбор пути', (select count(*) from pl where s7)),
  (8, 'выбрал путь', (select count(*) from pl where s8)),
  (9, 'досмотрел перемены до конца', (select count(*) from pl where s9)),
  (10, 'ответил на вопрос', (select count(*) from pl where s10))
) as x(step_no, step, players)
order by x.step_no;

-- Темп: сколько секунд уходит на каждую следующую землю (медиана по игрокам)
create or replace view public.island_land_pace_v with (security_invoker = true) as
select island_num(e.props, 'lands_count')::integer as land_no, count(*) as times,
  round(percentile_cont(0.5) within group (order by island_num(e.props, 'since_prev_s'))::numeric) as median_since_prev_s,
  round(percentile_cont(0.5) within group (order by island_num(e.props, 'active_s'))::numeric) as median_active_s
from public.island_events e join public.island_players p on p.tg_id = e.tg_id and not p.is_internal
where e.ev = 'land.raised' and island_num(e.props, 'lands_count') is not null
group by 1 order by 1;

-- Тапы в пустоту: по чему игроки нажимают, хотя там ничего не происходит
create or replace view public.island_empty_taps_v with (security_invoker = true) as
select e.props ->> 'target' as target, count(*) as taps, count(distinct e.tg_id) as players
from public.island_events e join public.island_players p on p.tg_id = e.tg_id and not p.is_internal
where e.ev = 'tap.empty'
group by 1 order by 2 desc;

-- Ответы на вопрос "чего не хватает"
create or replace view public.island_feedback_v with (security_invoker = true) as
select e.ts, right(e.tg_id::text, 4) as id_tail, coalesce(p.is_internal, false) as is_internal,
  e.props ->> 'choices' as choices, e.props ->> 'text' as text, e.props ->> 'path' as path,
  island_num(e.props, 'lands_count') as lands_count, island_num(e.props, 'active_s') as active_s
from public.island_events e left join public.island_players p on p.tg_id = e.tg_id
where e.ev = 'feedback.sent'
order by e.ts desc;

-- Возвращаемость: вернулся ли игрок на следующий день и через неделю
create or replace view public.island_retention_v with (security_invoker = true) as
with d as (
  select e.tg_id, (e.ts at time zone 'UTC')::date as day
  from public.island_events e join public.island_players p on p.tg_id = e.tg_id and not p.is_internal
  where e.ev = 'session.started' group by 1, 2
), f as (select tg_id, min(day) as first_day from d group by 1)
select f.first_day, count(*) as players,
  count(*) filter (where exists (select 1 from d where d.tg_id = f.tg_id and d.day = f.first_day + 1)) as back_day_1,
  count(*) filter (where exists (select 1 from d where d.tg_id = f.tg_id and d.day between f.first_day + 2 and f.first_day + 7)) as back_day_2_7
from f group by 1 order by 1;

revoke all on public.island_sessions_v, public.island_funnel_v, public.island_land_pace_v, public.island_empty_taps_v, public.island_feedback_v, public.island_retention_v from anon, authenticated;

-- Свой или тестовый аккаунт помечается вручную, по последним цифрам id:
-- update public.island_players set is_internal = true where tg_id::text like '%1234';
