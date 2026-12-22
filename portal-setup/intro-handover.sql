-- Part 7: tutors share out the intro calls between them.
-- Every booking still goes to a free tutor automatically, so nothing is ever left with nobody. Then:
--   * any tutor can take a call ("I'll take this one"), and it moves to them;
--   * the tutor it's with can ask the others to cover it ("Can't make it"), which tells every other tutor.
-- When a call moves, the google-meet function moves the Google Calendar invitation to the new tutor.

alter table public.intro_bookings
  add column if not exists needs_cover boolean not null default false,
  add column if not exists calendar_tutor_id uuid references public.profiles (id) on delete set null;

-- The invitations made so far were made for the tutor they're with now.
update public.intro_bookings set calendar_tutor_id = tutor_id
where calendar_event_id is not null and calendar_tutor_id is null;

create or replace function public.intro_when(p_at timestamptz) returns text
language sql immutable set search_path = public as $$
  select trim(to_char(p_at at time zone 'Europe/London', 'Dy FMDD Mon, FMHH12:MI')) ||
         lower(to_char(p_at at time zone 'Europe/London', 'am'));
$$;

-- Take an intro call yourself.
create or replace function public.take_intro(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  b public.intro_bookings;
  v_me uuid := auth.uid();
  v_name text;
begin
  if not public.is_staff() then raise exception 'Only tutors can do that.' using errcode = 'P0001'; end if;
  select * into b from public.intro_bookings where id = p_id for update;
  if b.id is null or b.status <> 'booked' or b.ends_at <= now() then
    raise exception 'That call has already happened or been cancelled.' using errcode = 'P0001';
  end if;
  if b.tutor_id = v_me then
    update public.intro_bookings set needs_cover = false, updated_at = now() where id = p_id;
    return;
  end if;
  begin
    update public.intro_bookings set tutor_id = v_me, needs_cover = false, updated_at = now() where id = p_id;
  exception when unique_violation then
    raise exception 'You already have an intro call at that time.' using errcode = 'P0001';
  end;
  select coalesce(nullif(split_part(full_name, ' ', 1), ''), 'Another tutor') into v_name from public.profiles where id = v_me;
  perform public.notify(b.tutor_id, 'intro_booked',
    v_name || ' has taken ' || b.student_name || '''s intro call, ' || public.intro_when(b.starts_at),
    'It''s off your list now.', null, null, 'intro-taken:' || p_id || ':' || v_me);
end;
$$;

-- Ask the other tutors to take a call (or stop asking).
create or replace function public.ask_cover_intro(p_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  b public.intro_bookings;
  v_name text;
  t record;
begin
  if not public.is_staff() then raise exception 'Only tutors can do that.' using errcode = 'P0001'; end if;
  select * into b from public.intro_bookings where id = p_id for update;
  if b.id is null or b.status <> 'booked' or b.ends_at <= now() then
    raise exception 'That call has already happened or been cancelled.' using errcode = 'P0001';
  end if;
  if b.tutor_id is distinct from auth.uid() and not public.is_admin() then
    raise exception 'Only the tutor it''s with can ask for cover.' using errcode = 'P0001';
  end if;
  update public.intro_bookings set needs_cover = p_on, updated_at = now() where id = p_id;
  if p_on and not b.needs_cover then
    select coalesce(nullif(split_part(full_name, ' ', 1), ''), 'A tutor') into v_name from public.profiles where id = b.tutor_id;
    for t in select id from public.profiles where role in ('tutor', 'admin') and id is distinct from b.tutor_id loop
      perform public.notify(t.id, 'intro_booked',
        'Can you take ' || b.student_name || '''s intro call, ' || public.intro_when(b.starts_at) || '?',
        v_name || ' can''t make it. Open Intro calls and press "I''ll take this one".',
        null, null, 'intro-cover:' || p_id || ':' || t.id || ':' || extract(epoch from now())::bigint);
    end loop;
  end if;
end;
$$;

revoke execute on function public.take_intro(uuid) from public, anon;
revoke execute on function public.ask_cover_intro(uuid, boolean) from public, anon;
grant execute on function public.take_intro(uuid) to authenticated;
grant execute on function public.ask_cover_intro(uuid, boolean) to authenticated;

-- The scheduler also calls the google-meet function when a call has moved to another tutor.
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
               where synced_at is null and (sync_claimed_at is null or sync_claimed_at < now() - interval '5 minutes')));
$$;
revoke execute on function public.google_meet_pending() from public, anon, authenticated;
