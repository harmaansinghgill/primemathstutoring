-- Part 8: paying for lessons (Stripe). See README.md, "Payments".
--
-- How it works:
--   * Each student has a price per hour (Students tab).
--   * After every weekly lesson ends, a line appears in the lesson register and the tutor is asked
--     "Did it happen?". Only lessons marked as happened are charged.
--   * Families set up Direct Debit (or a card or Apple Pay) on Stripe's own page, from the Payments tab.
--     No card or bank details ever touch this website.
--   * About an hour after it's marked as happened, each lesson is charged automatically (see charge-timing.sql).
--   * The `payments` Edge Function talks to Stripe; the database only keeps what Stripe tells it.

-- Price per hour, in pence (2500 = £25). Only staff can change profiles.
alter table public.profiles add column if not exists hourly_rate_pence integer
  check (hourly_rate_pence is null or hourly_rate_pence between 0 and 100000);

-- How each student pays (one row each, written only by the payments function).
create table if not exists public.billing_accounts (
  student_id uuid primary key references public.profiles (id) on delete cascade,
  stripe_customer_id text not null,
  status text not null default 'none' check (status in ('none', 'pending', 'active', 'inactive')),
  method_type text,                    -- bacs_debit or card
  method_label text not null default '', -- e.g. "Direct Debit, account ending 2345"
  payment_method_id text,
  mandate_id text,
  pending_checkout_id text,
  set_up_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.billing_accounts enable row level security;
create policy "Students see their own payment set-up, staff see all" on public.billing_accounts
  for select using (student_id = auth.uid() or public.is_staff());
grant select on public.billing_accounts to authenticated;
revoke all on public.billing_accounts from anon;

-- The lesson register: one row per lesson that has taken place (or should have).
create table if not exists public.lesson_sessions (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  tutor_id uuid references public.profiles (id) on delete set null,
  subject text not null default '',
  starts_at timestamptz not null,
  minutes integer not null,
  status text not null default 'to_check' check (status in ('to_check', 'happened', 'cancelled')),
  marked_by uuid references public.profiles (id) on delete set null,
  marked_at timestamptz,
  amount_pence integer,
  charge_status text check (charge_status in ('processing', 'paid', 'failed', 'refunded')),
  payment_intent_id text,
  charge_claimed_at timestamptz,
  charged_at timestamptz,
  charge_error text,
  created_at timestamptz not null default now(),
  unique (lesson_id, starts_at)
);
create index if not exists lesson_sessions_student_idx on public.lesson_sessions (student_id, starts_at desc);
alter table public.lesson_sessions enable row level security;
create policy "Students see their own lessons, staff see all" on public.lesson_sessions
  for select using (student_id = auth.uid() or public.is_staff());
grant select on public.lesson_sessions to authenticated;
revoke all on public.lesson_sessions from anon;

-- New notification kinds: "did this lesson happen?" and payment problems.
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in
  ('homework_set', 'due_7', 'due_3', 'due_1', 'overdue', 'missing', 'handed_in', 'marked', 'message', 'intro_booked',
   'lesson_check', 'payment'));

create or replace function public.lesson_when(p_at timestamptz) returns text
language sql immutable set search_path = public as $$
  select trim(to_char(p_at at time zone 'Europe/London', 'Dy FMDD Mon, FMHH12:MI')) ||
         lower(to_char(p_at at time zone 'Europe/London', 'am'));
$$;

-- Add finished lessons from the last week to the register, and ask their tutor if they happened.
create or replace function public.make_lesson_sessions() returns integer
language plpgsql security definer set search_path = public as $$
declare
  r record;
  n integer := 0;
  v_today date := (now() at time zone 'Europe/London')::date;
begin
  for r in
    insert into public.lesson_sessions (lesson_id, student_id, tutor_id, subject, starts_at, minutes)
    select l.id, l.student_id, l.tutor_id, l.subject, (d::date + l.start_time) at time zone 'Europe/London', l.minutes
    from public.lessons l
    cross join generate_series(v_today - 7, v_today, interval '1 day') d
    where extract(dow from d) = l.weekday
      and d::date >= l.starts_on
      and (l.status = 'active' or (l.status = 'ended' and l.ended_on is not null and d::date < l.ended_on))
      and ((d::date + l.start_time) at time zone 'Europe/London') + make_interval(mins => l.minutes) <= now()
    on conflict (lesson_id, starts_at) do nothing
    returning id, student_id, tutor_id, starts_at
  loop
    n := n + 1;
    perform public.notify(r.tutor_id, 'lesson_check',
      'Did ' || coalesce((select nullif(split_part(full_name, ' ', 1), '') from public.profiles where id = r.student_id), 'your student') ||
      '''s lesson happen? ' || public.lesson_when(r.starts_at),
      'Mark it in the Lessons tab. Only lessons marked as happened are charged.', null, r.student_id, 'lesson-check:' || r.id);
  end loop;
  return n;
end;
$$;
revoke execute on function public.make_lesson_sessions() from public, anon, authenticated;

-- A tutor marks a lesson as happened or cancelled. Once charged, it can only be refunded.
create or replace function public.mark_lesson(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.lesson_sessions;
begin
  if not public.is_staff() then raise exception 'Only tutors can do that.' using errcode = 'P0001'; end if;
  if p_status not in ('to_check', 'happened', 'cancelled') then raise exception 'Unknown choice.' using errcode = 'P0001'; end if;
  select * into s from public.lesson_sessions where id = p_id for update;
  if s.id is null then raise exception 'That lesson wasn''t found.' using errcode = 'P0001'; end if;
  if s.charge_status in ('processing', 'paid') or (s.charge_claimed_at is not null and s.charge_status is null) then
    raise exception 'This lesson has already been charged. An admin can refund it instead.' using errcode = 'P0001';
  end if;
  update public.lesson_sessions
    set status = p_status, marked_by = auth.uid(), marked_at = now(),
        charge_status = case when s.charge_status = 'failed' and p_status = 'cancelled' then null else charge_status end,
        charge_error = case when p_status = 'cancelled' then null else charge_error end
    where id = p_id;
end;
$$;
revoke execute on function public.mark_lesson(uuid, text) from public, anon;
grant execute on function public.mark_lesson(uuid, text) to authenticated;

-- Is there anything for the payments function to do? (So the scheduler only calls it when needed.)
create or replace function public.payments_due() returns boolean
language sql stable security definer set search_path = public as $$
  select
    exists (select 1 from public.billing_accounts where pending_checkout_id is not null)
    or exists (select 1 from public.lesson_sessions where charge_status = 'processing')
    or (extract(hour from now() at time zone 'Europe/London') >= 10 and exists (
      select 1 from public.lesson_sessions s join public.billing_accounts b on b.student_id = s.student_id and b.status = 'active'
        join public.profiles p on p.id = s.student_id and p.hourly_rate_pence > 0
      where s.status = 'happened' and s.charge_status is null and s.charge_claimed_at is null
        and (s.starts_at at time zone 'Europe/London')::date < (now() at time zone 'Europe/London')::date));
$$;
revoke execute on function public.payments_due() from public, anon, authenticated;

-- The scheduler's password for the payments function.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'pmt_pay_secret',
  'Lets the scheduler call the payments function')
where not exists (select 1 from vault.secrets where name = 'pmt_pay_secret');

-- Every 10 minutes: add finished lessons to the register. Every 20 minutes: anything for Stripe.
select cron.schedule('pmt-lesson-register', '*/10 * * * *', $$ select public.make_lesson_sessions(); $$);
select cron.schedule('pmt-payments', '3,23,43 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'pmt_project_url') || '/functions/v1/payments',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-pmt-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'pmt_pay_secret')),
    body := '{"action":"run"}'::jsonb,
    timeout_milliseconds := 60000)
  where public.payments_due();
$$);

-- Added later (migration payments_livemode): which Stripe mode the family's details were saved in.
alter table public.billing_accounts add column if not exists livemode boolean not null default false;
comment on column public.billing_accounts.livemode is 'true when set up with the live Stripe key, false for the sandbox';
