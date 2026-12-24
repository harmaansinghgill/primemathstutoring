-- Prime Maths Tutoring student area, Part 18: more than one tutor for a student, and another tutor taking one lesson.
-- Run after payments.sql, cancellations.sql and free-lessons.sql. Safe to run more than once.
--
-- Sharing a student: they have a main tutor (tutor_id) and any number of others (also_tutors). All of them hear about
-- messages, homework and cancellations, any of them can teach any lesson, and whoever did says so afterwards.
--
-- Covering: a student with one tutor keeps them. For a single date, any tutor can take the lesson, the tutor whose lesson it
-- is can ask the others or pass it to someone, and an admin can do either for anyone. The time, the price and the
-- Meet link stay the same. The student is told who's teaching, and the lesson counts towards that tutor's hours.
-- Notifications use the kind 'lesson_cancelled', which the page and the emails treat as "a change to one lesson".

alter table public.profiles add column if not exists also_tutors uuid[] not null default '{}';

-- A student's tutors, the main one first.
create or replace function public.tutor_team(p_student uuid) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(t.id order by (t.id = s.tutor_id) desc nulls last, t.full_name), '{}')
  from public.profiles s join public.profiles t on (t.id = s.tutor_id or t.id = any (s.also_tutors)) and t.role in ('tutor', 'admin')
  where s.id = p_student;
$$;
revoke execute on function public.tutor_team(uuid) from public, anon, authenticated;

-- Who hears about a student's work: all their tutors, otherwise whoever set the homework, otherwise every admin.
create or replace function public.tutors_for(p_student uuid, p_homework uuid default null) returns uuid[]
language plpgsql stable security definer set search_path = public as $$
declare
  result uuid[] := public.tutor_team(p_student);
begin
  if cardinality(result) > 0 then return result; end if;
  if p_homework is not null then
    select array[h.created_by] into result
    from public.homework h join public.profiles t on t.id = h.created_by and t.role in ('tutor', 'admin')
    where h.id = p_homework;
    if result is not null then return result; end if;
  end if;
  select coalesce(array_agg(id), '{}') into result from public.profiles where role = 'admin';
  return result;
end;
$$;

create table if not exists public.lesson_covers (
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  lesson_date date not null,                                            -- UK date
  tutor_id uuid references public.profiles (id) on delete cascade,      -- who's taking it (null: nobody yet)
  asked boolean not null default false,                                 -- the others have been asked
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (lesson_id, lesson_date)
);
alter table public.lesson_covers enable row level security;
drop policy if exists "Students see cover for their own lessons, staff see all" on public.lesson_covers;
create policy "Students see cover for their own lessons, staff see all" on public.lesson_covers
  for select using (public.is_staff() or exists (select 1 from public.lessons l where l.id = lesson_id and l.student_id = auth.uid()));
revoke all on public.lesson_covers from anon, authenticated;
grant select on public.lesson_covers to authenticated;  -- changed only by the function below

-- p_tutor: who takes it (the usual tutor puts it back to normal). p_ask: ask the other tutors, or stop asking.
create or replace function public.cover_lesson(p_lesson uuid, p_date date, p_tutor uuid default null, p_ask boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare
  l public.lessons;
  c public.lesson_covers;
  v_me uuid := auth.uid();
  v_now uuid;          -- who has it at the moment (null: shared, and nobody has said they're taking it)
  v_team uuid[];       -- everyone whose lesson it is
  v_shared boolean;
  v_start timestamptz;
  v_key text;
  v_student text;
  t record;
begin
  if not public.is_staff() then raise exception 'Only tutors can do that.' using errcode = 'P0001'; end if;
  select * into l from public.lessons where id = p_lesson for update;
  if l.id is null or l.status <> 'active' or p_date is null or extract(dow from p_date) <> l.weekday or p_date < l.starts_on then
    raise exception 'There isn''t a lesson on that day.' using errcode = 'P0001'; end if;
  v_start := (p_date + l.start_time) at time zone 'Europe/London';
  if v_start + make_interval(mins => l.minutes) <= now() then raise exception 'That lesson has already happened.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.lesson_sessions s where s.lesson_id = l.id and s.starts_at = v_start and s.cancelled_at is not null) then
    raise exception 'That lesson has been cancelled.' using errcode = 'P0001'; end if;
  select * into c from public.lesson_covers where lesson_id = l.id and lesson_date = p_date;
  v_team := public.tutor_team(l.student_id);
  v_shared := cardinality(v_team) > 1;
  v_now := coalesce(c.tutor_id, case when v_shared then null else l.tutor_id end);
  v_team := array_remove(v_team || l.tutor_id || v_now, null);
  v_key := 'cover:' || l.id || ':' || p_date || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint || ':';
  select coalesce(nullif(split_part(full_name, ' ', 1), ''), 'your student') into v_student from public.profiles where id = l.student_id;

  if p_tutor is null then
    if not (v_me = any (v_team)) and not public.is_admin() then
      raise exception 'Only the tutor whose lesson it is can ask for cover.' using errcode = 'P0001'; end if;
    insert into public.lesson_covers (lesson_id, lesson_date, tutor_id, asked, updated_by) values (l.id, p_date, c.tutor_id, p_ask, v_me)
      on conflict (lesson_id, lesson_date) do update set asked = p_ask, updated_by = v_me, updated_at = now();
    if p_ask and not coalesce(c.asked, false) then
      for t in select id from public.profiles where role in ('tutor', 'admin') and id <> v_me and id is distinct from v_now loop
        perform public.notify(t.id, 'lesson_cancelled', 'Can you teach ' || v_student || ' on ' || public.lesson_when(v_start) || '?',
          'Their tutor can''t make it. Open Lessons and press "I''ll teach this one".', null, l.student_id, v_key || t.id);
      end loop;
    end if;
    return;
  end if;

  if not exists (select 1 from public.profiles where id = p_tutor and role in ('tutor', 'admin')) then
    raise exception 'Choose a tutor.' using errcode = 'P0001'; end if;
  if p_tutor <> v_me and not (v_me = any (v_team)) and not public.is_admin() then
    raise exception 'Only the tutor whose lesson it is can pass it to someone else.' using errcode = 'P0001'; end if;
  if p_tutor = l.tutor_id and not v_shared then
    delete from public.lesson_covers where lesson_id = l.id and lesson_date = p_date;
  else
    insert into public.lesson_covers (lesson_id, lesson_date, tutor_id, asked, updated_by) values (l.id, p_date, p_tutor, false, v_me)
      on conflict (lesson_id, lesson_date) do update set tutor_id = p_tutor, asked = false, updated_by = v_me, updated_at = now();
  end if;
  -- The register may already have a line for it (say it was cancelled and then put back)
  update public.lesson_sessions set tutor_id = p_tutor where lesson_id = l.id and starts_at = v_start and status = 'to_check';
  if p_tutor is not distinct from v_now then return; end if;

  perform public.notify(l.student_id, 'lesson_cancelled',
    coalesce((select nullif(split_part(full_name, ' ', 1), '') from public.profiles where id = p_tutor), 'Another tutor') || ' is teaching your lesson on ' || public.lesson_when(v_start),
    case when v_shared then 'Same time, same link.' when p_tutor = l.tutor_id then 'Back to your usual tutor. Same time, same link.' else 'Just for this one. Same time, same link.' end, null, l.student_id, v_key || 'student');
  for t in select id from public.profiles where id = any (v_team || p_tutor) and id <> v_me loop
    perform public.notify(t.id, 'lesson_cancelled',
      case when t.id = p_tutor then 'You''re teaching ' || v_student || ' on ' || public.lesson_when(v_start)
        else coalesce((select nullif(split_part(full_name, ' ', 1), '') from public.profiles where id = p_tutor), 'Another tutor') || ' is teaching ' || v_student || ' on ' || public.lesson_when(v_start) end,
      case when t.id = p_tutor then 'Join from the Lessons tab. Their notes are in Students, and their work is in Homework.' else 'Just this one lesson.' end,
      null, l.student_id, v_key || t.id);
  end loop;
end;
$$;
revoke execute on function public.cover_lesson(uuid, date, uuid, boolean) from public, anon;
grant execute on function public.cover_lesson(uuid, date, uuid, boolean) to authenticated;

-- A new line in the register goes to whoever taught it, so they're asked if it happened and it counts as their hours.
create or replace function public.lesson_session_cover() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.tutor_id := coalesce((select c.tutor_id from public.lesson_covers c
    where c.lesson_id = new.lesson_id and c.lesson_date = (new.starts_at at time zone 'Europe/London')::date), new.tutor_id);
  return new;
end;
$$;
revoke execute on function public.lesson_session_cover() from public, anon, authenticated;
drop trigger if exists lesson_session_cover on public.lesson_sessions;
create trigger lesson_session_cover before insert on public.lesson_sessions
  for each row execute function public.lesson_session_cover();

-- If a lesson is cancelled, tell the student's other tutors and whoever was covering. (When the student
-- cancels, cancel_lesson has already told its own tutor.)
-- Once a shared lesson is over, ask the other tutors too, as any of them may have taught it.
create or replace function public.lesson_session_team() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_usual uuid := (select tutor_id from public.lessons where id = new.lesson_id);
  v_name text := coalesce((select nullif(split_part(full_name, ' ', 1), '') from public.profiles where id = new.student_id), 'Your student');
  v_team uuid[] := public.tutor_team(new.student_id);
  t uuid;
begin
  if new.cancelled_at is not null and new.starts_at > now() and (tg_op = 'INSERT' or old.cancelled_at is null) then
    for t in select distinct x from unnest(v_team || new.tutor_id || v_usual) x where x is not null and x is distinct from auth.uid()
      and (x is distinct from v_usual or auth.uid() is distinct from new.student_id) loop
      perform public.notify(t, 'lesson_cancelled', v_name || '''s lesson on ' || public.lesson_when(new.starts_at) || ' is cancelled',
        'So you''re free then.', null, new.student_id, 'cancel-team:' || new.id || ':' || t || ':' || extract(epoch from new.cancelled_at)::bigint);
    end loop;
  elsif tg_op = 'INSERT' and new.cancelled_at is null and new.status = 'to_check' and cardinality(v_team) > 1
    and not exists (select 1 from public.lesson_covers c where c.lesson_id = new.lesson_id and c.tutor_id is not null
      and c.lesson_date = (new.starts_at at time zone 'Europe/London')::date) then
    for t in select x from unnest(v_team) x where x is distinct from new.tutor_id loop
      perform public.notify(t, 'lesson_check', 'Did ' || v_name || '''s lesson happen? ' || public.lesson_when(new.starts_at),
        'If you taught it, mark it in the Lessons tab, so it counts as your hours.', null, new.student_id, 'lesson-check:' || new.id || ':' || t);
    end loop;
  end if;
  return null;
end;
$$;
revoke execute on function public.lesson_session_team() from public, anon, authenticated;
drop trigger if exists lesson_session_team on public.lesson_sessions;
create trigger lesson_session_team after insert or update of cancelled_at on public.lesson_sessions
  for each row execute function public.lesson_session_team();

-- "I taught it" / "Jeet taught it": marks the lesson as happened, and as that tutor's.
create or replace function public.lesson_taught(p_id uuid, p_tutor uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s public.lesson_sessions;
begin
  if not public.is_staff() then raise exception 'Only tutors can do that.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.profiles where id = p_tutor and role in ('tutor', 'admin')) then
    raise exception 'Choose a tutor.' using errcode = 'P0001'; end if;
  select * into s from public.lesson_sessions where id = p_id for update;
  if s.id is null then raise exception 'That lesson wasn''t found.' using errcode = 'P0001'; end if;
  if s.status <> 'to_check' then raise exception 'That lesson has already been marked. Refresh the page to see it.' using errcode = 'P0001'; end if;
  perform public.mark_lesson(p_id, 'happened');
  update public.lesson_sessions set tutor_id = p_tutor where id = p_id;
end;
$$;
revoke execute on function public.lesson_taught(uuid, uuid) from public, anon;
grant execute on function public.lesson_taught(uuid, uuid) to authenticated;
