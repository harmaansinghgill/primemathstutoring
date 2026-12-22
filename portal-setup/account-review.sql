-- Part 12: keeping the privacy page's promise that student accounts are deleted 12 months after the last lesson.
-- On the 1st of each month, admins get a notification (and an email) for each student whose account is due:
-- no weekly lessons running, and no lesson (or account set-up) in the last 12 months. Deleting stays a person's
-- decision: Supabase, Authentication, Users, then delete that user. Their homework, work and messages go with it.
-- Payment records stay with Stripe, which keeps them for the 6 years HMRC asks for.

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind = any (array[
  'homework_set', 'due_7', 'due_3', 'due_1', 'overdue', 'missing', 'handed_in', 'marked', 'message',
  'intro_booked', 'lesson_check', 'payment', 'lesson_cancelled', 'account_review']));

create or replace function public.account_review() returns integer
language plpgsql security definer set search_path = public as $$
declare s record; a record; n integer := 0;
begin
  for s in
    select p.id, p.full_name, p.email,
      greatest(p.created_at, (select max(starts_at) from public.lesson_sessions ls where ls.student_id = p.id and ls.status in ('happened', 'late_cancel'))) as last_seen
    from public.profiles p
    where p.role = 'student'
      and not exists (select 1 from public.lessons l where l.student_id = p.id and l.status = 'active')
  loop
    continue when s.last_seen > now() - interval '12 months';
    for a in select id from public.profiles where role = 'admin' loop
      perform public.notify(a.id, 'account_review', coalesce(nullif(s.full_name, ''), s.email) || '''s account is due for deletion',
        'No lessons since ' || to_char(s.last_seen at time zone 'Europe/London', 'FMDD Mon YYYY') ||
        '. Our privacy page says accounts go 12 months after the last lesson. Delete it in Supabase (Authentication, Users: ' || s.email || '), or keep it if they''re coming back.',
        null, s.id, 'account_review:' || s.id || ':' || to_char(now(), 'YYYY-MM'));
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;
revoke all on function public.account_review() from public, anon, authenticated;

select cron.unschedule('pmt-account-review') where exists (select 1 from cron.job where jobname = 'pmt-account-review');
select cron.schedule('pmt-account-review', '17 9 1 * *', 'select public.account_review()');
