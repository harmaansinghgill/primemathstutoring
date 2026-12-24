-- Prime Maths Tutoring, Part 19: free lessons owed, e.g. for recommending a friend.
-- Run after free-lessons.sql and lesson-cover.sql. Safe to run more than once.
--
-- A student's card has "Free lessons owed". The next lesson marked as happened uses one up: it shows as a free lesson
-- and is never charged. If that lesson is changed back, or turns out to be cancelled, they get it back.
-- A lesson that's already free ("First lesson is free") doesn't use one.

alter table public.profiles add column if not exists free_lessons integer not null default 0 check (free_lessons between 0 and 20);
alter table public.lesson_sessions add column if not exists free_credit boolean not null default false;

create or replace function public.lesson_session_free_credit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'happened' and old.status <> 'happened' and new.charge_status is null and new.charge_claimed_at is null then
    update public.profiles set free_lessons = free_lessons - 1 where id = new.student_id and free_lessons > 0;
    if found then
      new.charge_status := 'free';
      new.free_credit := true;
    end if;
  elsif old.free_credit and old.status = 'happened' and new.status <> 'happened' then
    update public.profiles set free_lessons = least(free_lessons + 1, 20) where id = new.student_id;
    new.charge_status := null;
    new.free_credit := false;
  end if;
  return new;
end;
$$;
revoke execute on function public.lesson_session_free_credit() from public, anon, authenticated;

-- Named so that it runs after lesson_session_free, which marks trial lessons free first (triggers run in name order).
drop trigger if exists lesson_session_free_credit on public.lesson_sessions;
create trigger lesson_session_free_credit before update on public.lesson_sessions
  for each row execute function public.lesson_session_free_credit();
