-- Prime Maths Tutoring, Part 13: free lessons (e.g. a second free trial after the intro call).
-- Run after payments.sql and cancellations.sql.
--
-- A weekly lesson can have "free_until": every lesson up to and including that date is free.
-- Its line in the register says "Free lesson", and it's never charged, even as a late cancellation.
-- Tutors set it with "First lesson is free" when adding or changing a weekly lesson (Lessons tab).

alter table public.lessons add column if not exists free_until date;

alter table public.lesson_sessions drop constraint if exists lesson_sessions_charge_status_check;
alter table public.lesson_sessions add constraint lesson_sessions_charge_status_check
  check (charge_status in ('processing', 'paid', 'failed', 'refunded', 'free'));

-- Every lesson in the register on or before free_until is marked free (and stays free if it's changed later).
create or replace function public.lesson_session_free() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.charge_status is null and exists (
    select 1 from public.lessons l
    where l.id = new.lesson_id and l.free_until is not null
      and (new.starts_at at time zone 'Europe/London')::date <= l.free_until) then
    new.charge_status := 'free';
  end if;
  return new;
end;
$$;
revoke execute on function public.lesson_session_free() from public, anon, authenticated;

drop trigger if exists lesson_session_free on public.lesson_sessions;
create trigger lesson_session_free before insert or update on public.lesson_sessions
  for each row execute function public.lesson_session_free();
