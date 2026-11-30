-- Статистика Krai: одна строка на игрока Telegram.
-- Напрямую в таблицы никто писать не может. Запись идёт только через функцию island_track,
-- а она требует пароль, который знает один сервер на Vercel (переменная TRACK_SECRET).
-- В базе хранится не пароль, а его отпечаток sha256: из отпечатка пароль не восстановить.

create table if not exists public.island_players (
  tg_id        bigint primary key,           -- id пользователя Telegram
  launches     integer not null default 0,   -- сколько раз открывал игру
  replays      integer not null default 0,   -- сколько раз нажал "Начать заново"
  lands_now    integer not null default 0,   -- сколько земель открыто в текущей партии
  lands_max    integer not null default 0,   -- рекорд земель за одну партию
  lands_total  integer not null default 0,   -- сколько земель открыл за всё время
  last_path    text,                         -- последний выбранный путь: steam, spirit, stone
  first_seen   timestamptz not null default now(),
  last_seen    timestamptz not null default now()
);
create table if not exists public.island_config (
  name  text primary key,
  value text not null
);
alter table public.island_players enable row level security;
alter table public.island_config  enable row level security;
revoke all on table public.island_players, public.island_config from anon, authenticated;

drop function if exists public.island_track(bigint, text, integer, text);
create or replace function public.island_track(p_secret text, p_tg_id bigint, p_event text, p_lands integer default 0, p_path text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare want text;
begin
  select value into want from island_config where name = 'track_secret_sha256';
  if want is null or encode(sha256(convert_to(coalesce(p_secret, ''), 'UTF8')), 'hex') <> want then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into island_players (tg_id) values (p_tg_id) on conflict (tg_id) do nothing;
  if p_event = 'launch' then
    update island_players set launches = launches + 1, lands_now = 0, last_seen = now() where tg_id = p_tg_id;
  elsif p_event = 'replay' then
    update island_players set replays = replays + 1, lands_now = 0, last_seen = now() where tg_id = p_tg_id;
  elsif p_event = 'land' then
    update island_players set lands_total = lands_total + greatest(p_lands - lands_now, 0), lands_now = greatest(lands_now, p_lands),
      lands_max = greatest(lands_max, p_lands), last_seen = now() where tg_id = p_tg_id;
  elsif p_event = 'path' then
    update island_players set last_path = p_path, last_seen = now() where tg_id = p_tg_id;
  end if;
end $$;
revoke all on function public.island_track(text, bigint, text, integer, text) from public;
grant execute on function public.island_track(text, bigint, text, integer, text) to anon, service_role;

-- Отпечаток пароля кладётся отдельно, не из этого файла:
-- insert into island_config (name, value) values ('track_secret_sha256', '<sha256 от TRACK_SECRET>')
--   on conflict (name) do update set value = excluded.value;
