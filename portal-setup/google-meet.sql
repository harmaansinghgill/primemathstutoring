-- Prime Maths Tutoring student area, part 5: automatic Google Meet links.
-- Run after intro-bookings.sql. Needs the google-meet Edge Function (see README.md, "Google Meet").
--
-- How it works:
--   * An admin connects one Google account once (Tutor area, Lessons tab, "Connect Google").
--     Its calendar becomes the school's calendar: every intro call and weekly lesson is an event on it,
--     with its own Google Meet link, and the family, student and tutor are invited by Google.
--   * Weekly lessons live in public.lessons. Every tutor can see and add every student's lessons.
--   * Every two minutes the scheduler asks the google-meet function to create, change or end events
--     for anything new. The booking page also asks straight away, so families see their link at once.

-- The connected Google account. Only the Edge Function can read this (no policies at all).
create table public.google_connection (
  id int primary key default 1 check (id = 1),
  google_email text,
  refresh_token text not null,
  calendar_id text not null default 'primary',
  connected_by uuid references public.profiles (id) on delete set null,
  connected_at timestamptz not null default now(),
  last_error text
);
alter table public.google_connection enable row level security;
revoke all on public.google_connection from anon, authenticated;

-- One-time codes that tie Google's answer back to the admin who clicked "Connect Google".
create table public.google_oauth_states (
  state text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.google_oauth_states enable row level security;
revoke all on public.google_oauth_states from anon, authenticated;

-- Intro calls: the calendar event behind each one.
alter table public.intro_bookings
  add column calendar_event_id text,
  add column calendar_claimed_at timestamptz,
  add column meet_error text;

-- Weekly lessons ------------------------------------------------------------------------------------
create table public.lessons (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles (id) on delete cascade,
  tutor_id uuid not null references public.profiles (id) on delete restrict,
  subject text not null default '',
  weekday int not null check (weekday between 0 and 6),          -- 0 Sunday to 6 Saturday
  start_time time not null,                                       -- UK time
  minutes int not null default 60 check (minutes between 15 and 240),
  starts_on date not null default current_date,
  status text not null default 'active' check (status in ('active', 'ended')),
  ended_on date,
  meet_link text,
  calendar_event_id text,
  synced_at timestamptz,          -- null means Google needs updating
  sync_claimed_at timestamptz,
  sync_error text,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index lessons_student on public.lessons (student_id);
create index lessons_tutor on public.lessons (tutor_id);

-- Any change to when or who means Google needs updating. Only the function can change the Meet fields.
create or replace function public.lessons_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if auth.uid() is not null then
    -- Changes from the website: keep what only the Edge Function may set.
    if tg_op = 'INSERT' then
      new.meet_link := null; new.calendar_event_id := null; new.synced_at := null; new.sync_claimed_at := null; new.sync_error := null;
    else
      new.meet_link := old.meet_link; new.calendar_event_id := old.calendar_event_id;
      new.sync_claimed_at := old.sync_claimed_at; new.sync_error := old.sync_error;
      if (new.weekday, new.start_time, new.minutes, new.starts_on, new.tutor_id, new.student_id, new.status, new.ended_on, new.subject)
         is distinct from (old.weekday, old.start_time, old.minutes, old.starts_on, old.tutor_id, old.student_id, old.status, old.ended_on, old.subject) then
        new.synced_at := null;
      else
        new.synced_at := old.synced_at;
      end if;
    end if;
    if new.status = 'ended' and new.ended_on is null then new.ended_on := current_date; end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.lessons_touch() from public, anon, authenticated;
create trigger lessons_touch before insert or update on public.lessons
  for each row execute function public.lessons_touch();

alter table public.lessons enable row level security;
create policy "Students see their own lessons, staff see all" on public.lessons
  for select using (student_id = auth.uid() or public.is_staff());
create policy "Staff add lessons" on public.lessons
  for insert with check (public.is_staff());
create policy "Staff change lessons" on public.lessons
  for update using (public.is_staff()) with check (public.is_staff());
create policy "Admins remove lessons" on public.lessons
  for delete using (public.is_admin());

-- Staff can see whether Google is connected (never the token).
create or replace function public.google_meet_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_staff() then null else
    coalesce((select jsonb_build_object('connected', true, 'email', google_email, 'since', connected_at, 'error', last_error)
              from public.google_connection where id = 1), jsonb_build_object('connected', false)) end;
$$;
revoke execute on function public.google_meet_status() from public, anon;
grant execute on function public.google_meet_status() to authenticated;

-- Is there anything for Google to do? (Used by the scheduler, so it only calls the function when needed.)
create or replace function public.google_meet_pending() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.google_connection where id = 1 and last_error is null) and (
    exists (select 1 from public.intro_bookings
            where status = 'booked' and starts_at > now() and calendar_event_id is null
              and (calendar_claimed_at is null or calendar_claimed_at < now() - interval '5 minutes'))
    or exists (select 1 from public.intro_bookings
               where status = 'cancelled' and calendar_event_id is not null and starts_at > now() - interval '1 day')
    or exists (select 1 from public.lessons
               where synced_at is null and (sync_claimed_at is null or sync_claimed_at < now() - interval '5 minutes')));
$$;
revoke execute on function public.google_meet_pending() from public, anon, authenticated;

-- A password the scheduler shows the function, so nobody else can set it off.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'pmt_meet_secret',
  'Lets the scheduler call the google-meet function');

select cron.schedule('pmt-google-meet', '*/2 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'pmt_project_url') || '/functions/v1/google-meet',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-pmt-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'pmt_meet_secret')),
    body := '{"action":"sync"}'::jsonb,
    timeout_milliseconds := 30000)
  where public.google_meet_pending();
$$);

-- Old one-time codes are cleared daily.
select cron.schedule('pmt-google-states', '35 3 * * *', $$
  delete from public.google_oauth_states where created_at < now() - interval '1 day';
$$);

-- Live updates for the Lessons tab.
alter publication supabase_realtime add table public.lessons;
