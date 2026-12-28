-- Prime Maths Tutoring student area, part 9: cancelling a lesson.
-- Run after payments.sql. A student (or their parent, signed in as them) or a tutor cancels one lesson.
-- We keep when we were told and why. The notice is starts_at minus cancelled_at.
-- The tutor then decides: not charged ('cancelled') or charged as a late cancellation ('late_cancel').
-- The portal suggests: 24 hours' notice or more, not charged; illness or an emergency, not charged;
-- the tutor couldn't make it, never charged; anything else under 24 hours (or no notice at all), charged.

alter table public.lesson_sessions
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references public.profiles (id) on delete set null,
  add column if not exists cancel_reason text,
  add column if not exists cancel_note text not null default '';
alter table public.lesson_sessions drop constraint if exists lesson_sessions_cancel_reason_check;
alter table public.lesson_sessions add constraint lesson_sessions_cancel_reason_check
  check (cancel_reason in ('ill', 'emergency', 'school', 'exams', 'holiday', 'forgot', 'tutor', 'other'));
alter table public.lesson_sessions drop constraint if exists lesson_sessions_status_check;
alter table public.lesson_sessions add constraint lesson_sessions_status_check
  check (status in ('to_check', 'happened', 'cancelled', 'late_cancel'));

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in
  ('homework_set', 'due_7', 'due_3', 'due_1', 'overdue', 'missing', 'handed_in', 'marked', 'message', 'intro_booked',
   'lesson_check', 'payment', 'lesson_cancelled'));

create or replace function public.cancel_reason_text(p text) returns text
language sql immutable set search_path = public as $$
  select case p when 'ill' then 'Ill' when 'emergency' then 'Family emergency' when 'school' then 'School event or trip'
    when 'exams' then 'Exams or revision' when 'holiday' then 'Holiday' when 'forgot' then 'Forgot, or didn''t turn up'
    when 'tutor' then 'Tutor couldn''t make it'
    else 'Something else' end;
$$;

create or replace function public.notice_text(p_mins integer) returns text
language sql immutable set search_path = public as $$
  select case
    when p_mins <= 0 then 'no notice (told us after it started)'
    when p_mins < 60 then p_mins || case when p_mins = 1 then ' minute''s' else ' minutes''' end || ' notice'
    when p_mins < 120 then '1 hour''s notice'
    when p_mins < 2880 then (p_mins / 60) || ' hours'' notice'
    else (p_mins / 1440) || ' days'' notice' end;
$$;

-- Cancel the lesson on p_date. Students: only their own, only before it starts, told = now.
-- Tutors: any lesson, and p_told_at says when the family told them (defaults to now).
create or replace function public.cancel_lesson(p_lesson uuid, p_date date, p_reason text, p_note text default '',
  p_told_at timestamptz default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  l public.lessons;
  s public.lesson_sessions;
  v_staff boolean := public.is_staff();
  v_start timestamptz;
  v_told timestamptz;
  v_id uuid;
  v_who text;
begin
  select * into l from public.lessons where id = p_lesson;
  if l.id is null then raise exception 'That lesson wasn''t found.' using errcode = 'P0001'; end if;
  if not v_staff and l.student_id is distinct from auth.uid() then raise exception 'You can only cancel your own lessons.' using errcode = 'P0001'; end if;
  if p_reason is null or p_reason not in ('ill', 'emergency', 'school', 'exams', 'holiday', 'forgot', 'tutor', 'other')
    or (p_reason = 'tutor' and not v_staff) then
    raise exception 'Please choose a reason.' using errcode = 'P0001'; end if;
  if extract(dow from p_date) <> l.weekday or p_date < l.starts_on or (l.status = 'ended' and (l.ended_on is null or p_date >= l.ended_on)) then
    raise exception 'There isn''t a lesson on that day.' using errcode = 'P0001'; end if;
  v_start := (p_date + l.start_time) at time zone 'Europe/London';
  v_told := case when v_staff then least(coalesce(p_told_at, now()), now()) else now() end;
  if not v_staff and v_start <= now() then
    raise exception 'This lesson has already started. Please message your tutor instead.' using errcode = 'P0001'; end if;
  if v_start > now() + interval '120 days' then raise exception 'That lesson is too far ahead to cancel yet.' using errcode = 'P0001'; end if;

  select * into s from public.lesson_sessions where lesson_id = l.id and starts_at = v_start for update;
  if s.id is not null and (s.charge_status in ('processing', 'paid') or (s.charge_claimed_at is not null and s.charge_status is null)) then
    raise exception 'This lesson has already been charged. An admin can refund it instead.' using errcode = 'P0001'; end if;
  if s.id is not null and not v_staff and s.status <> 'to_check' then
    raise exception 'Your tutor has already sorted this lesson out.' using errcode = 'P0001'; end if;

  insert into public.lesson_sessions (lesson_id, student_id, tutor_id, subject, starts_at, minutes, status,
      cancelled_at, cancelled_by, cancel_reason, cancel_note, marked_by, marked_at)
    values (l.id, l.student_id, l.tutor_id, l.subject, v_start, l.minutes, 'to_check',
      v_told, auth.uid(), p_reason, left(coalesce(p_note, ''), 500), null, null)
  on conflict (lesson_id, starts_at) do update set status = 'to_check', cancelled_at = excluded.cancelled_at,
      cancelled_by = excluded.cancelled_by, cancel_reason = excluded.cancel_reason, cancel_note = excluded.cancel_note,
      marked_by = null, marked_at = null, charge_status = null, charge_error = null
  returning id into v_id;

  v_who := coalesce((select nullif(split_part(full_name, ' ', 1), '') from public.profiles where id = l.student_id), 'Your student');
  if not v_staff then
    perform public.notify(l.tutor_id, 'lesson_cancelled', v_who || ' cancelled ' || public.lesson_when(v_start),
      public.cancel_reason_text(p_reason) || ', ' || public.notice_text((extract(epoch from (v_start - v_told)) / 60)::integer) ||
      '. Decide whether to charge in the Lessons tab.', null, l.student_id, 'cancel:' || v_id || ':' || extract(epoch from v_told)::bigint);
  elsif v_start > now() then
    perform public.notify(l.student_id, 'lesson_cancelled', 'Your lesson on ' || public.lesson_when(v_start) || ' is cancelled',
      'Any questions, just send your tutor a message.', null, l.student_id, 'cancel:' || v_id || ':' || extract(epoch from v_told)::bigint);
  end if;
  return v_id;
end;
$$;
revoke execute on function public.cancel_lesson(uuid, date, text, text, timestamptz) from public, anon;
grant execute on function public.cancel_lesson(uuid, date, text, text, timestamptz) to authenticated;

-- Undo a cancellation that hasn't been decided yet. A future lesson goes back to normal.
create or replace function public.undo_cancel(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s public.lesson_sessions;
begin
  select * into s from public.lesson_sessions where id = p_id for update;
  if s.id is null or s.cancelled_at is null then raise exception 'That cancellation wasn''t found.' using errcode = 'P0001'; end if;
  if not public.is_staff() and (s.student_id is distinct from auth.uid() or s.status <> 'to_check' or s.starts_at <= now()) then
    raise exception 'Please message your tutor about this lesson.' using errcode = 'P0001'; end if;
  if coalesce(s.charge_status, 'free') <> 'free' or s.charge_claimed_at is not null then
    raise exception 'This lesson has already been charged. An admin can refund it instead.' using errcode = 'P0001'; end if;
  if s.starts_at > now() then
    delete from public.lesson_sessions where id = p_id; -- the register adds it again after the lesson
  else
    update public.lesson_sessions set status = 'to_check', cancelled_at = null, cancelled_by = null, cancel_reason = null,
      cancel_note = '', marked_by = null, marked_at = null where id = p_id;
  end if;
end;
$$;
revoke execute on function public.undo_cancel(uuid) from public, anon;
grant execute on function public.undo_cancel(uuid) to authenticated;

-- The tutor's decision. 'late_cancel' is charged like a lesson that happened.
create or replace function public.mark_lesson(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.lesson_sessions;
begin
  if not public.is_staff() then raise exception 'Only tutors can do that.' using errcode = 'P0001'; end if;
  if p_status not in ('to_check', 'happened', 'cancelled', 'late_cancel') then raise exception 'Unknown choice.' using errcode = 'P0001'; end if;
  select * into s from public.lesson_sessions where id = p_id for update;
  if s.id is null then raise exception 'That lesson wasn''t found.' using errcode = 'P0001'; end if;
  if s.charge_status in ('processing', 'paid') or (s.charge_claimed_at is not null and s.charge_status is null) then
    raise exception 'This lesson has already been charged. An admin can refund it instead.' using errcode = 'P0001';
  end if;
  if p_status = 'late_cancel' and s.cancelled_at is null then
    raise exception 'Record the cancellation first, with when they told you and why.' using errcode = 'P0001'; end if;
  if p_status = 'happened' and s.starts_at > now() then
    raise exception 'This lesson hasn''t happened yet.' using errcode = 'P0001'; end if;
  update public.lesson_sessions
    set status = p_status, marked_by = auth.uid(), marked_at = now(),
        -- It happened after all: forget the cancellation.
        cancelled_at = case when p_status = 'happened' then null else cancelled_at end,
        cancelled_by = case when p_status = 'happened' then null else cancelled_by end,
        cancel_reason = case when p_status = 'happened' then null else cancel_reason end,
        cancel_note = case when p_status = 'happened' then '' else cancel_note end,
        charge_status = case when s.charge_status = 'failed' and p_status = 'cancelled' then null else charge_status end,
        charge_error = case when p_status = 'cancelled' then null else charge_error end
    where id = p_id;
end;
$$;

-- Late cancellations are charged too. (charge-timing.sql replaces this with an hour after it's confirmed.)
create or replace function public.payments_due() returns boolean
language sql stable security definer set search_path = public as $$
  select
    exists (select 1 from public.billing_accounts where pending_checkout_id is not null)
    or exists (select 1 from public.lesson_sessions where charge_status = 'processing')
    or (extract(hour from now() at time zone 'Europe/London') >= 10 and exists (
      select 1 from public.lesson_sessions s join public.billing_accounts b on b.student_id = s.student_id and b.status = 'active'
        join public.profiles p on p.id = s.student_id and p.hourly_rate_pence > 0
      where s.status in ('happened', 'late_cancel') and s.charge_status is null and s.charge_claimed_at is null
        and (s.starts_at at time zone 'Europe/London')::date < (now() at time zone 'Europe/London')::date));
$$;
revoke execute on function public.payments_due() from public, anon, authenticated;

-- ---- The late cancellation fee: Harmaan sets a default, and each charge can be changed --------------
-- The default is a percentage of the lesson price (100 = full price). When a tutor charges a late
-- cancellation, the amount box starts at that, and they can change it for that one lesson.
create table if not exists public.business_settings (
  id boolean primary key default true check (id),
  late_cancel_percent integer not null default 100 check (late_cancel_percent between 0 and 100),
  updated_at timestamptz not null default now()
);
insert into public.business_settings (id) values (true) on conflict do nothing;
alter table public.business_settings enable row level security;
drop policy if exists "Everyone signed in can read the business settings" on public.business_settings;
create policy "Everyone signed in can read the business settings" on public.business_settings for select to authenticated using (true);
revoke insert, update, delete on public.business_settings from anon, authenticated;
grant select on public.business_settings to authenticated;

create or replace function public.set_late_cancel_percent(p_percent integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only an admin can change this.' using errcode = 'P0001'; end if;
  if p_percent is null or p_percent < 0 or p_percent > 100 then raise exception 'Choose a percentage from 0 to 100.' using errcode = 'P0001'; end if;
  update public.business_settings set late_cancel_percent = p_percent, updated_at = now();
end;
$$;
revoke execute on function public.set_late_cancel_percent(integer) from public, anon;
grant execute on function public.set_late_cancel_percent(integer) to authenticated;

alter table public.lesson_sessions add column if not exists cancel_fee_pence integer check (cancel_fee_pence >= 0);

-- mark_lesson gains the fee. Charging £0 is the same as not charging.
drop function if exists public.mark_lesson(uuid, text);
create or replace function public.mark_lesson(p_id uuid, p_status text, p_fee_pence integer default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  s public.lesson_sessions;
  v_full integer;
  v_fee integer;
  v_status text := p_status;
begin
  if not public.is_staff() then raise exception 'Only tutors can do that.' using errcode = 'P0001'; end if;
  if p_status not in ('to_check', 'happened', 'cancelled', 'late_cancel') then raise exception 'Unknown choice.' using errcode = 'P0001'; end if;
  select * into s from public.lesson_sessions where id = p_id for update;
  if s.id is null then raise exception 'That lesson wasn''t found.' using errcode = 'P0001'; end if;
  if s.charge_status in ('processing', 'paid') or (s.charge_claimed_at is not null and s.charge_status is null) then
    raise exception 'This lesson has already been charged. An admin can refund it instead.' using errcode = 'P0001';
  end if;
  if p_status = 'late_cancel' and s.cancelled_at is null then
    raise exception 'Record the cancellation first, with when they told you and why.' using errcode = 'P0001'; end if;
  if p_status = 'happened' and s.starts_at > now() then
    raise exception 'This lesson hasn''t happened yet.' using errcode = 'P0001'; end if;

  if p_status = 'late_cancel' then
    v_full := round(coalesce((select hourly_rate_pence from public.profiles where id = s.student_id), 0) * s.minutes / 60.0);
    v_fee := coalesce(p_fee_pence, round(v_full * (select late_cancel_percent from public.business_settings) / 100.0));
    if v_fee < 0 then raise exception 'The fee can''t be negative.' using errcode = 'P0001'; end if;
    if v_full > 0 and v_fee > v_full then
      raise exception 'The fee can''t be more than the lesson price (£%).', to_char(v_full / 100.0, 'FM999990.00') using errcode = 'P0001'; end if;
    if v_fee = 0 then v_status := 'cancelled'; v_fee := null; end if;
  end if;

  update public.lesson_sessions
    set status = v_status, marked_by = auth.uid(), marked_at = now(),
        cancel_fee_pence = case when v_status = 'late_cancel' then v_fee else null end,
        cancelled_at = case when v_status = 'happened' then null else cancelled_at end,
        cancelled_by = case when v_status = 'happened' then null else cancelled_by end,
        cancel_reason = case when v_status = 'happened' then null else cancel_reason end,
        cancel_note = case when v_status = 'happened' then '' else cancel_note end,
        charge_status = case when s.charge_status = 'failed' and v_status = 'cancelled' then null else charge_status end,
        charge_error = case when v_status = 'cancelled' then null else charge_error end
    where id = p_id;
end;
$$;
revoke execute on function public.mark_lesson(uuid, text, integer) from public, anon;
grant execute on function public.mark_lesson(uuid, text, integer) to authenticated;
