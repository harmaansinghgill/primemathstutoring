-- Prime Maths Tutoring student area, part 4: booking free intro calls.
-- Run this after parts 1 and 2: SQL Editor, New query, paste everything, Run.
-- The clean-up job at the end needs the pg_cron extension (Database, Extensions), as in part 3.
--
-- What it adds:
--   * Each tutor has a weekly pattern of times they take intro calls (e.g. weekdays 5pm to 9pm),
--     plus one-off changes: a slot closed for a particular day, or an extra slot opened.
--   * The booking page shows every free 30 minute slot across all tutors, from 24 hours ahead to 3 weeks ahead.
--   * A family picks a slot. The call goes to a tutor who is free then (whoever has had fewest intros lately).
--   * The tutor gets a notification. Only tutors and admins can see bookings.
-- The public website can only call intro_slots() and book_intro(). It cannot read any table.

-- Tutor settings --------------------------------------------------------------------------------------

create table public.tutor_settings (
  tutor_id uuid primary key references public.profiles (id) on delete cascade,
  takes_intros boolean not null default true,
  intro_meet_link text not null default '',   -- used for intro calls until Google Meet links are made automatically
  updated_at timestamptz not null default now()
);

-- Weekly pattern: weekday uses Postgres numbering, 0 = Sunday ... 6 = Saturday. Times are UK time.
create table public.availability_rules (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references public.profiles (id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  check (end_time > start_time)
);
create index availability_rules_tutor_idx on public.availability_rules (tutor_id, weekday);

-- One-off changes to the pattern, one row per 30 minute slot. open = false closes a slot, open = true adds one.
create table public.availability_changes (
  tutor_id uuid not null references public.profiles (id) on delete cascade,
  starts_at timestamptz not null,
  open boolean not null,
  primary key (tutor_id, starts_at)
);

create table public.intro_bookings (
  id uuid primary key default gen_random_uuid(),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  tutor_id uuid references public.profiles (id) on delete set null,
  status text not null default 'booked' check (status in ('booked', 'done', 'cancelled', 'no_show')),
  student_name text not null,
  parent_name text not null default '',
  email text not null,
  phone text not null default '',
  year_group text not null default '',
  subject text not null default '',
  exam_board text not null default '',
  grades text not null default '',
  notes text not null default '',
  meet_link text not null default '',
  tutor_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- A tutor can never be double-booked.
create unique index intro_bookings_one_per_slot on public.intro_bookings (tutor_id, starts_at) where status = 'booked';
create index intro_bookings_time_idx on public.intro_bookings (starts_at);

alter table public.tutor_settings enable row level security;
alter table public.availability_rules enable row level security;
alter table public.availability_changes enable row level security;
alter table public.intro_bookings enable row level security;

create policy "Staff see tutor settings" on public.tutor_settings for select using (public.is_staff());
create policy "Tutors edit their own settings" on public.tutor_settings for all
  using (tutor_id = auth.uid() or public.is_admin()) with check ((tutor_id = auth.uid() and public.is_staff()) or public.is_admin());

create policy "Staff see availability" on public.availability_rules for select using (public.is_staff());
create policy "Tutors edit their own pattern" on public.availability_rules for all
  using (tutor_id = auth.uid() or public.is_admin()) with check ((tutor_id = auth.uid() and public.is_staff()) or public.is_admin());

create policy "Staff see changes" on public.availability_changes for select using (public.is_staff());
create policy "Tutors edit their own changes" on public.availability_changes for all
  using (tutor_id = auth.uid() or public.is_admin()) with check ((tutor_id = auth.uid() and public.is_staff()) or public.is_admin());

create policy "Staff see intro bookings" on public.intro_bookings for select using (public.is_staff());
create policy "Staff update intro bookings" on public.intro_bookings for update using (public.is_staff()) with check (public.is_staff());
-- No insert policy: bookings only arrive through book_intro().

-- New tutors and admins get suggested hours (weekday evenings and weekends), but don't take intro calls
-- until they've checked their hours and ticked "Take intro calls" in the Intro calls tab.
create or replace function public.default_availability(p_tutor uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.tutor_settings (tutor_id, takes_intros) values (p_tutor, false) on conflict do nothing;
  if not exists (select 1 from public.availability_rules where tutor_id = p_tutor) then
    insert into public.availability_rules (tutor_id, weekday, start_time, end_time)
    select p_tutor, d, time '17:00', time '21:00' from generate_series(1, 5) d
    union all
    select p_tutor, d, time '09:00', time '18:00' from unnest(array[0, 6]) d;
  end if;
end;
$$;
revoke execute on function public.default_availability(uuid) from public, anon, authenticated;

create or replace function public.on_role_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role in ('tutor', 'admin') and (tg_op = 'INSERT' or old.role is distinct from new.role) then
    perform public.default_availability(new.id);
  end if;
  return new;
end;
$$;
revoke execute on function public.on_role_change() from public, anon, authenticated;
create trigger profiles_default_availability after insert or update of role on public.profiles
  for each row execute function public.on_role_change();

select public.default_availability(id) from public.profiles where role in ('tutor', 'admin');

-- Every free slot for every tutor (internal: the website only sees the times, never who) -----------------

create or replace function public.intro_slot_tutors(p_from date, p_days integer)
returns table (tutor_id uuid, starts_at timestamptz)
language sql stable security definer set search_path = public as $$
  with days as (
    select (p_from + i)::date as day from generate_series(0, least(greatest(p_days, 1), 42) - 1) i
  ),
  tutors as (
    select p.id from public.profiles p join public.tutor_settings s on s.tutor_id = p.id
    where p.role in ('tutor', 'admin') and s.takes_intros
  ),
  pattern as (
    select r.tutor_id, ((d.day + r.start_time + k * interval '30 minutes') at time zone 'Europe/London') as starts_at
    from tutors t
    join public.availability_rules r on r.tutor_id = t.id
    join days d on extract(dow from d.day) = r.weekday
    cross join lateral generate_series(0, (extract(epoch from (r.end_time - r.start_time)) / 1800)::int - 1) k
  ),
  win as (
    select (p_from::timestamp at time zone 'Europe/London') as lo,
           ((p_from + least(greatest(p_days, 1), 42))::timestamp at time zone 'Europe/London') as hi
  ),
  candidates as (
    select pt.tutor_id, pt.starts_at from pattern pt
    where not exists (select 1 from public.availability_changes c
                      where c.tutor_id = pt.tutor_id and c.starts_at = pt.starts_at and not c.open)
    union
    select c.tutor_id, c.starts_at from public.availability_changes c, win
    where c.open and c.starts_at >= win.lo and c.starts_at < win.hi and c.tutor_id in (select id from tutors)
  )
  select c.tutor_id, c.starts_at from candidates c
  where c.starts_at >= now() + interval '24 hours'
    and not exists (select 1 from public.intro_bookings b
                    where b.tutor_id = c.tutor_id and b.status = 'booked'
                      and b.starts_at < c.starts_at + interval '30 minutes' and b.ends_at > c.starts_at)
    -- not on top of one of the tutor's weekly lessons (needs the lessons table from payments.sql / google-meet.sql)
    and not exists (select 1 from public.lessons l
                    cross join lateral (select (c.starts_at at time zone 'Europe/London')::date as d) x
                    cross join lateral (select ((x.d + l.start_time) at time zone 'Europe/London') as ls) y
                    where l.tutor_id = c.tutor_id
                      and (l.status = 'active' or l.ended_on is not null)
                      and extract(dow from x.d) = l.weekday
                      and x.d >= l.starts_on and (l.ended_on is null or x.d < l.ended_on)
                      and y.ls < c.starts_at + interval '30 minutes'
                      and y.ls + l.minutes * interval '1 minute' > c.starts_at)
$$;
revoke execute on function public.intro_slot_tutors(date, integer) from public, anon, authenticated;

-- What the booking page shows: the start times that at least one tutor has free.
create or replace function public.intro_slots(p_days integer default 21)
returns table (starts_at timestamptz)
language sql stable security definer set search_path = public as $$
  select distinct s.starts_at
  from public.intro_slot_tutors((now() at time zone 'Europe/London')::date, p_days) s
  order by s.starts_at
$$;
revoke execute on function public.intro_slots(integer) from public;
grant execute on function public.intro_slots(integer) to anon, authenticated;

-- Booking --------------------------------------------------------------------------------------------------

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in
  ('homework_set', 'due_7', 'due_3', 'due_1', 'overdue', 'missing', 'handed_in', 'marked', 'message', 'intro_booked'));

create or replace function public.book_intro(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_start timestamptz;
  v_email text := lower(trim(coalesce(p ->> 'email', '')));
  v_student text := trim(coalesce(p ->> 'student_name', ''));
  v_tutor uuid;
  v_tutor_name text;
  v_link text;
  v_id uuid;
  v_when text;
  f text;
begin
  begin
    v_start := (p ->> 'starts_at')::timestamptz;
  exception when others then
    raise exception 'Please choose a time.' using errcode = 'P0001';
  end;
  if v_start is null then raise exception 'Please choose a time.' using errcode = 'P0001'; end if;
  if v_student = '' then raise exception 'Please add the student''s first name.' using errcode = 'P0001'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Please check the email address.' using errcode = 'P0001'; end if;
  foreach f in array array['student_name', 'parent_name', 'email', 'phone', 'year_group', 'subject', 'exam_board', 'grades'] loop
    if length(coalesce(p ->> f, '')) > 200 then raise exception 'That is too long. Please shorten it.' using errcode = 'P0001'; end if;
  end loop;
  if length(coalesce(p ->> 'notes', '')) > 3000 then raise exception 'The notes are too long. Please shorten them.' using errcode = 'P0001'; end if;

  -- Simple limits against spam: two upcoming intros per email, and 30 new bookings an hour overall.
  if (select count(*) from public.intro_bookings
      where email = v_email and status = 'booked' and starts_at > now()) >= 2 then
    raise exception 'You already have an intro call booked. Email hello@primemathstutoring.co.uk to change it.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.intro_bookings where created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Bookings are busy right now. Please try again in a few minutes.' using errcode = 'P0001';
  end if;

  -- A free tutor at that time: whoever has had the fewest intros in the last 30 days.
  select s.tutor_id into v_tutor
  from public.intro_slot_tutors((v_start at time zone 'Europe/London')::date, 1) s
  where s.starts_at = v_start
  order by (select count(*) from public.intro_bookings b
            where b.tutor_id = s.tutor_id and b.created_at > now() - interval '30 days'), random()
  limit 1;
  if v_tutor is null then
    raise exception 'Sorry, that time has just been taken. Please pick another.' using errcode = 'P0002';
  end if;

  select coalesce(nullif(full_name, ''), 'your tutor') into v_tutor_name from public.profiles where id = v_tutor;
  select coalesce(intro_meet_link, '') into v_link from public.tutor_settings where tutor_id = v_tutor;

  begin
    insert into public.intro_bookings (starts_at, ends_at, tutor_id, student_name, parent_name, email, phone,
      year_group, subject, exam_board, grades, notes, meet_link)
    values (v_start, v_start + interval '30 minutes', v_tutor, v_student, trim(coalesce(p ->> 'parent_name', '')), v_email,
      trim(coalesce(p ->> 'phone', '')), coalesce(p ->> 'year_group', ''), coalesce(p ->> 'subject', ''),
      coalesce(p ->> 'exam_board', ''), coalesce(p ->> 'grades', ''), coalesce(p ->> 'notes', ''), coalesce(v_link, ''))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Sorry, that time has just been taken. Please pick another.' using errcode = 'P0002';
  end;

  v_when := trim(to_char(v_start at time zone 'Europe/London', 'Dy FMDD Mon, FMHH12:MI')) ||
            lower(to_char(v_start at time zone 'Europe/London', 'am'));
  perform public.notify(v_tutor, 'intro_booked', 'New intro call: ' || v_student || ', ' || v_when,
    concat_ws(' · ', nullif(coalesce(p ->> 'year_group', ''), ''), nullif(coalesce(p ->> 'subject', ''), ''),
              nullif(coalesce(p ->> 'exam_board', ''), '')),
    null, null, 'intro:' || v_id);

  return jsonb_build_object('id', v_id, 'starts_at', v_start, 'ends_at', v_start + interval '30 minutes',
                            'tutor', split_part(v_tutor_name, ' ', 1), 'meet_link', v_link);
end;
$$;
revoke execute on function public.book_intro(jsonb) from public;
grant execute on function public.book_intro(jsonb) to anon, authenticated;

-- Tutors see the tutor names for bookings (already covered by staff_names()).

-- Keeping only what we need (see /privacy): every night at 3:20am, delete intro bookings more than
-- 12 months old, and one-off slot changes that are over a week in the past.
select cron.schedule('pmt-delete-old-intros', '20 3 * * *', $$
  delete from public.intro_bookings where starts_at < now() - interval '12 months';
  delete from public.availability_changes where starts_at < now() - interval '7 days';
  delete from public.notifications where kind = 'intro_booked' and created_at < now() - interval '12 months';
$$);
