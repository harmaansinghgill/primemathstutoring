-- Prime Maths Tutoring student area, Part 16: every tutor hosts their own calls.
-- Run after meet-open.sql (Part 15). Safe to run more than once.
--
-- On free Google accounts only the account that owns a Google Meet call can let people in, and co-hosts aren't
-- available. So a tutor can connect their own Google account (Lessons tab, "Connect my Google"). Their weekly
-- lessons and intro calls are then made on their calendar, and they're the host.
--   * google_owner on a lesson or intro call says whose calendar it's on: a tutor, or null for the main account
--     (google_connection), which is used for everyone who hasn't connected their own.
--   * When a tutor connects, or a lesson changes tutor, the google-meet function makes a new event on the right
--     calendar and removes the old one. Never within an hour of a lesson, or during it.

-- Only the Edge Function can read this (no policies at all).
create table if not exists public.tutor_google (
  tutor_id uuid primary key references public.profiles (id) on delete cascade,
  google_email text,
  refresh_token text not null,
  can_open boolean not null default false,
  connected_at timestamptz not null default now(),
  last_error text,
  open_error text
);
alter table public.tutor_google enable row level security;
revoke all on public.tutor_google from anon, authenticated;

alter table public.google_oauth_states add column if not exists kind text not null default 'school';
alter table public.lessons add column if not exists google_owner uuid;
alter table public.intro_bookings add column if not exists google_owner uuid;

-- Whose calendar this tutor's calls belong on: their own if it's connected and working, otherwise the main one (null).
create or replace function public.google_owner_for(p_tutor uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select tutor_id from public.tutor_google where tutor_id = p_tutor and last_error is null;
$$;
-- Is this call on the wrong calendar? (A tutor whose connection has stopped working keeps the links they have.)
create or replace function public.google_wrong_host(p_owner uuid, p_tutor uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (public.google_owner_for(p_tutor) is not null and p_owner is distinct from p_tutor)
      or (p_owner is not null and p_owner <> p_tutor);
$$;
create or replace function public.google_can_open(p_owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_owner is null then exists (select 1 from public.google_connection where id = 1 and can_open)
    else exists (select 1 from public.tutor_google where tutor_id = p_owner and can_open and last_error is null) end;
$$;
-- Is a weekly lesson on now, or within the next hour? (UK time)
create or replace function public.lesson_soon(p_weekday int, p_start time, p_minutes int) returns boolean
language sql stable set search_path = public as $$
  select extract(dow from n) = p_weekday
     and n between n::date + p_start - interval '1 hour' and n::date + p_start + p_minutes * interval '1 minute'
  from (select now() at time zone 'Europe/London' as n) t;
$$;

create or replace function public.google_meet_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_staff() then null else
    coalesce((select jsonb_build_object('connected', true, 'email', google_email, 'since', connected_at, 'error', last_error,
                'can_open', can_open, 'open_error', open_error, 'by', connected_by,
                'waiting', (select count(*) from public.lessons where status = 'active' and meet_link <> '' and opened_at is null and google_owner is null)
                         + (select count(*) from public.intro_bookings where status = 'booked' and ends_at > now() and meet_link <> '' and calendar_event_id is not null and opened_at is null and google_owner is null))
              from public.google_connection where id = 1), jsonb_build_object('connected', false))
    || jsonb_build_object('hosts', coalesce((select jsonb_object_agg(tutor_id, jsonb_build_object('email', google_email, 'error', last_error,
                'can_open', can_open, 'open_error', open_error)) from public.tutor_google), '{}'::jsonb)) end;
$$;

create or replace function public.google_meet_pending() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.google_connection where id = 1 and last_error is null) and (
    exists (select 1 from public.intro_bookings
            where status = 'booked' and starts_at > now() and calendar_event_id is null
              and (calendar_claimed_at is null or calendar_claimed_at < now() - interval '5 minutes'))
    or exists (select 1 from public.intro_bookings
               where status = 'booked' and starts_at > now() and calendar_event_id is not null
                 and (calendar_tutor_id is distinct from tutor_id
                      or (public.google_wrong_host(google_owner, tutor_id) and starts_at > now() + interval '1 hour')))
    or exists (select 1 from public.intro_bookings
               where status = 'cancelled' and calendar_event_id is not null and starts_at > now() - interval '1 day')
    or exists (select 1 from public.lessons
               where (synced_at is null or (status = 'active' and public.google_wrong_host(google_owner, tutor_id)
                                            and not public.lesson_soon(weekday, start_time, minutes)))
                 and (sync_claimed_at is null or sync_claimed_at < now() - interval '5 minutes'))
    or exists (select 1 from public.lessons where status = 'active' and meet_link <> '' and opened_at is null
                 and (open_tried_at is null or open_tried_at < now() - interval '10 minutes') and public.google_can_open(google_owner))
    or exists (select 1 from public.intro_bookings where status = 'booked' and ends_at > now() and meet_link <> ''
                 and calendar_event_id is not null and opened_at is null
                 and (open_tried_at is null or open_tried_at < now() - interval '10 minutes') and public.google_can_open(google_owner)));
$$;
revoke execute on function public.google_owner_for(uuid), public.google_wrong_host(uuid, uuid), public.google_can_open(uuid),
  public.lesson_soon(int, time, int), public.google_meet_pending(), public.google_meet_status() from public, anon, authenticated;
grant execute on function public.google_meet_status() to authenticated;
