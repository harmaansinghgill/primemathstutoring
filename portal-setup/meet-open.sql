-- Prime Maths Tutoring student area, Part 15: Meet links that let people straight in.
-- Run after google-meet.sql (Part 5) and intro-handover.sql (Part 7). Safe to run more than once.
--
-- Google makes people knock unless they're signed in to the exact address that was invited, and only the account
-- that owns the meeting can let them in. So a tutor on another address could be stuck outside with their student.
-- The google-meet function now sets every lesson and intro call to "Open": anyone with the link goes straight in.
-- That needs one extra permission from Google (Meet settings), which can_open records.

alter table public.google_connection
  add column if not exists can_open boolean not null default false,   -- Google gave the Meet settings permission
  add column if not exists open_error text;                           -- why the last meeting couldn't be opened
alter table public.lessons
  add column if not exists opened_at timestamptz,                     -- null means the link still needs opening
  add column if not exists open_tried_at timestamptz;
alter table public.intro_bookings
  add column if not exists opened_at timestamptz,
  add column if not exists open_tried_at timestamptz;

create or replace function public.google_meet_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_staff() then null else
    coalesce((select jsonb_build_object('connected', true, 'email', google_email, 'since', connected_at, 'error', last_error,
                'can_open', can_open, 'open_error', open_error,
                'waiting', (select count(*) from public.lessons where status = 'active' and meet_link <> '' and opened_at is null)
                         + (select count(*) from public.intro_bookings where status = 'booked' and ends_at > now() and meet_link <> '' and calendar_event_id is not null and opened_at is null))
              from public.google_connection where id = 1), jsonb_build_object('connected', false)) end;
$$;
revoke execute on function public.google_meet_status() from public, anon;
grant execute on function public.google_meet_status() to authenticated;

create or replace function public.google_meet_pending() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.google_connection where id = 1 and last_error is null) and (
    exists (select 1 from public.intro_bookings
            where status = 'booked' and starts_at > now() and calendar_event_id is null
              and (calendar_claimed_at is null or calendar_claimed_at < now() - interval '5 minutes'))
    or exists (select 1 from public.intro_bookings
               where status = 'booked' and starts_at > now() and calendar_event_id is not null
                 and calendar_tutor_id is distinct from tutor_id)
    or exists (select 1 from public.intro_bookings
               where status = 'cancelled' and calendar_event_id is not null and starts_at > now() - interval '1 day')
    or exists (select 1 from public.lessons
               where synced_at is null and (sync_claimed_at is null or sync_claimed_at < now() - interval '5 minutes'))
    or (exists (select 1 from public.google_connection where id = 1 and can_open) and (
         exists (select 1 from public.lessons where status = 'active' and meet_link <> '' and opened_at is null
                   and (open_tried_at is null or open_tried_at < now() - interval '10 minutes'))
         or exists (select 1 from public.intro_bookings where status = 'booked' and ends_at > now() and meet_link <> ''
                      and calendar_event_id is not null and opened_at is null
                      and (open_tried_at is null or open_tried_at < now() - interval '10 minutes')))));
$$;
revoke execute on function public.google_meet_pending() from public, anon, authenticated;
