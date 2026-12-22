-- Prime Maths Tutoring student area, part 6: fewer no-shows at intro calls.
-- Run after intro-bookings.sql, email-schedule.sql and google-meet.sql.
--
-- Two kinds of reminder:
--   1. WhatsApp, sent by the tutor. Each upcoming call in the Intro calls tab has buttons that open WhatsApp
--      with a ready-written message to the family's phone. The tutor just presses send. We note when each
--      one was opened so everyone can see it has been done.
--   2. Emails to the family, sent automatically through Resend once it's connected (README, step 8):
--      a confirmation straight after booking, a reminder the day before, and one about an hour before.

alter table public.intro_bookings
  add column if not exists wa_confirm_at timestamptz,
  add column if not exists wa_reminder_at timestamptz,
  add column if not exists email_confirm_at timestamptz,
  add column if not exists email_day_at timestamptz,
  add column if not exists email_hour_at timestamptz;

-- The windows each email is sent in. An email outside its window is never sent late, so nothing goes out
-- stale if Resend is connected long after a booking.
create or replace function public.intro_emails_due() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.intro_bookings b
    where b.status = 'booked' and b.starts_at > now()
      and (
        (b.email_confirm_at is null and b.created_at > now() - interval '2 days'
          and (b.meet_link <> '' or b.created_at < now() - interval '3 minutes'))
        or (b.email_day_at is null and b.starts_at <= now() + interval '26 hours' and b.starts_at > now() + interval '3 hours'
          and b.created_at < now() - interval '3 hours')
        or (b.email_hour_at is null and b.starts_at <= now() + interval '75 minutes' and b.starts_at > now() + interval '10 minutes')
      )
  );
$$;
revoke execute on function public.intro_emails_due() from public, anon, authenticated;

-- The email schedule now also runs when an intro email is due.
select cron.unschedule('pmt-send-emails');
select cron.schedule('pmt-send-emails', '*/2 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'pmt_project_url') || '/functions/v1/send-emails',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-pmt-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'pmt_email_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000)
  where exists (select 1 from public.notifications where email_status is null and created_at < now() - interval '1 minute')
     or public.intro_emails_due();
$$);
