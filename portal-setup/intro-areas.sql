-- Intro calls for maths and science: each tutor ticks which ones they take.
-- Run this once in the SQL editor, after intro-bookings.sql and before the matching portal.js goes live.
-- It's safe to run again. Everyone starts on maths only, so nothing changes until a tutor ticks Science.
--
-- The maths website doesn't need changing: with no p_area, intro_slots() still gives the maths times.
-- Both websites share one diary, so a tutor can't be booked for maths and science at the same time.

begin;

alter table public.tutor_settings add column if not exists intro_areas text[] not null default '{maths}';
alter table public.tutor_settings drop constraint if exists tutor_settings_intro_areas_check;
alter table public.tutor_settings add constraint tutor_settings_intro_areas_check
  check (intro_areas <@ array['maths', 'science']);

-- Dropped first, so there's only ever one version for the websites to call.
drop function if exists public.intro_slots(integer);
create or replace function public.intro_slots(p_days integer default 21, p_area text default 'maths')
returns table (starts_at timestamptz)
language sql stable security definer set search_path = public as $$
  select distinct s.starts_at
  from public.intro_slot_tutors((now() at time zone 'Europe/London')::date, p_days) s
  join public.tutor_settings ts on ts.tutor_id = s.tutor_id
  where p_area = any (ts.intro_areas)
  order by s.starts_at
$$;
revoke execute on function public.intro_slots(integer, text) from public;
grant execute on function public.intro_slots(integer, text) to anon, authenticated;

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
  -- The science website sends area = 'science'. Anything else is the maths website, whatever subject they pick,
  -- because those are the times it showed them.
  v_area text := case when p ->> 'area' = 'science' then 'science' else 'maths' end;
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
    raise exception 'You already have an intro call booked. Email hello@prime%tutoring.co.uk to change it.', v_area using errcode = 'P0001';
  end if;
  if (select count(*) from public.intro_bookings where created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Bookings are busy right now. Please try again in a few minutes.' using errcode = 'P0001';
  end if;

  -- A free tutor at that time: whoever has had the fewest intros in the last 30 days.
  select s.tutor_id into v_tutor
  from public.intro_slot_tutors((v_start at time zone 'Europe/London')::date, 1) s
  join public.tutor_settings ts on ts.tutor_id = s.tutor_id
  where s.starts_at = v_start and v_area = any (ts.intro_areas)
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

commit;

notify pgrst, 'reload schema';
