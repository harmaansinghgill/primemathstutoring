-- Part 21: lessons are charged about an hour after the tutor confirms them (it used to be from 10am the next day).
-- Run after cancellations.sql. Safe to run more than once.
--
-- An hour after the lesson was marked, or after the family set up payments if that's later, and never before the lesson
-- itself. The hour is there so a tutor can put a wrong answer right. The payments function checks the same things.

-- Is there anything for the payments function to do? (So the scheduler only calls it when needed.)
create or replace function public.payments_due() returns boolean
language sql stable security definer set search_path = public as $$
  select
    exists (select 1 from public.billing_accounts where pending_checkout_id is not null)
    or exists (select 1 from public.lesson_sessions where charge_status = 'processing')
    or exists (
      select 1 from public.lesson_sessions s join public.billing_accounts b on b.student_id = s.student_id and b.status = 'active'
        join public.profiles p on p.id = s.student_id and p.hourly_rate_pence > 0
      where s.status in ('happened', 'late_cancel') and s.charge_status is null
        and (s.charge_claimed_at is null or s.charge_claimed_at < now() - interval '1 hour')
        and s.starts_at <= now()
        and greatest(s.marked_at, b.set_up_at, s.created_at) <= now() - interval '1 hour');
$$;
revoke execute on function public.payments_due() from public, anon, authenticated;

-- Look every ten minutes instead of every twenty, so "about an hour" is true.
select cron.alter_job((select jobid from cron.job where jobname = 'pmt-payments'), schedule := '3-59/10 * * * *');

-- The message templates that said when lessons are paid for
update public.message_templates set body = replace(body,
  'Nothing is taken today. Each lesson is paid for the morning after it happens,',
  'Nothing is taken when you set it up. Each lesson is paid for about an hour after I confirm it went ahead,'), updated_at = now()
where slug = 'payments-setup' and body like '%the morning after it happens%';
update public.message_templates set hint = replace(hint,
  'Send it before the charge goes through at 10am the next day.',
  'Send it straight away: the charge goes through about an hour after you choose it, or at the lesson time if that''s later.'), updated_at = now()
where slug = 'cancel-late-charge' and hint like '%10am the next day%';
