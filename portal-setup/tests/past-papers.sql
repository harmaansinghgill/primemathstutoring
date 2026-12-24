-- Tests for past-papers.sql. Run with past-papers.sh, which makes a throwaway database: never on the live one.
-- Everyone here is made up: 1 is an admin, 2 a tutor, 3 and 4 students.
insert into auth.users select ('00000000-0000-0000-0000-00000000000' || n)::uuid, n || '@example.com', '{}' from generate_series(1, 4) n;
update public.profiles set role = 'admin' where email = '1@example.com';
update public.profiles set role = 'tutor' where email = '2@example.com';

-- Runs one query as a person (0: not logged in) and compares the first value with what's wanted
create function pg_temp.t(label text, person int, q text, want text) returns void language plpgsql as $$
declare got text;
begin
  perform set_config('app.uid', case when person = 0 then '' else '00000000-0000-0000-0000-00000000000' || person end, true);
  if person = 0 then set local role anon; else set local role authenticated; end if;
  begin execute q into got; exception when others then got := 'ERR ' || sqlerrm; end;
  reset role;
  raise notice '% | % | %', case when coalesce(got, 'nothing') like want then 'PASS' else 'FAIL' end, label, coalesce(got, 'nothing');
end $$;

\set S3 '''00000000-0000-0000-0000-000000000003'''
\set S4 '''00000000-0000-0000-0000-000000000004'''
select pg_temp.t('student adds their exam', 3, $q$insert into exam_plans (student_id, course, sitting) values (auth.uid(), 'a-level-edexcel', '2027-06') returning sitting$q$, '2027-06');
select pg_temp.t('not twice', 3, $q$insert into exam_plans (student_id, course, sitting) values (auth.uid(), 'a-level-edexcel', '2028-06') returning sitting$q$, 'ERR dupl%');
select pg_temp.t('changes the year', 3, $q$insert into exam_plans (student_id, course, sitting) values (auth.uid(), 'a-level-edexcel', '2028-06') on conflict (student_id, course) do update set sitting = excluded.sitting returning sitting$q$, '2028-06');
select pg_temp.t('no made-up sitting', 3, $q$insert into exam_plans (student_id, course, sitting) values (auth.uid(), 'as-aqa', '2027-01') returning sitting$q$, 'ERR %check%');
select pg_temp.t('no odd course name', 3, $q$insert into exam_plans (student_id, course, sitting) values (auth.uid(), '<b>', '2027-06') returning sitting$q$, 'ERR %check%');
select pg_temp.t('not for someone else', 3, $q$insert into exam_plans (student_id, course, sitting) values ('00000000-0000-0000-0000-000000000004', 'as-aqa', '2027-06') returning sitting$q$, 'ERR %row-level security%');

select pg_temp.t('ticks a paper with a score', 3, $q$insert into paper_scores (student_id, course, paper, done_on, score, out_of) values (auth.uid(), 'a-level-edexcel', 'jun24-1', '2026-12-20', 72, 100) returning score::text$q$, '72');
select pg_temp.t('notes who did it', 3, $q$select right(updated_by::text, 1) from paper_scores$q$, '3');
select pg_temp.t('ticks one without a score', 3, $q$insert into paper_scores (student_id, course, paper, done_on, out_of) values (auth.uid(), 'a-level-edexcel', 'jun24-3s', '2026-12-20', 50) returning coalesce(score::text, 'none')$q$, 'none');
select pg_temp.t('changes the score', 3, $q$insert into paper_scores (student_id, course, paper, done_on, score, out_of) values (auth.uid(), 'a-level-edexcel', 'jun24-1', '2026-12-20', 75, 100) on conflict (student_id, course, paper) do update set score = excluded.score returning score::text$q$, '75');
select pg_temp.t('no score over the total', 3, $q$update paper_scores set score = 101 where paper = 'jun24-1' returning score::text$q$, 'ERR %check%');
select pg_temp.t('no score below 0', 3, $q$update paper_scores set score = -1 where paper = 'jun24-1' returning score::text$q$, 'ERR %check%');
select pg_temp.t('no date to come', 3, $q$update paper_scores set done_on = current_date + 2 where paper = 'jun24-1' returning score::text$q$, 'ERR That date%');
select pg_temp.t('today is fine', 3, $q$update paper_scores set done_on = (now() at time zone 'Europe/London')::date where paper = 'jun24-1' returning score::text$q$, '75');
select pg_temp.t('no odd paper name', 3, $q$insert into paper_scores (student_id, course, paper, done_on, out_of) values (auth.uid(), 'a-level-edexcel', 'June 2024', '2026-12-20', 50) returning paper$q$, 'ERR %check%');
select pg_temp.t('not for someone else', 3, $q$insert into paper_scores (student_id, course, paper, done_on, out_of) values ('00000000-0000-0000-0000-000000000004', 'a-level-edexcel', 'jun24-1', '2026-12-20', 100) returning paper$q$, 'ERR %row-level security%');
select pg_temp.t('cannot give a score away', 3, $q$update paper_scores set student_id = '00000000-0000-0000-0000-000000000004' returning paper$q$, 'ERR %row-level security%');

select pg_temp.t('another student sees no papers', 4, 'select count(*)::text from paper_scores', '0');
select pg_temp.t('another student sees no exams', 4, 'select count(*)::text from exam_plans', '0');
select pg_temp.t('another student changes nothing', 4, 'with x as (update paper_scores set score = 1 returning 1) select count(*)::text from x', '0');
select pg_temp.t('another student deletes nothing', 4, 'with x as (delete from paper_scores returning 1) select count(*)::text from x', '0');
select pg_temp.t('not logged in: no papers', 0, 'select count(*)::text from paper_scores', 'ERR permission denied%');
select pg_temp.t('not logged in: no exams', 0, 'select count(*)::text from exam_plans', 'ERR permission denied%');

select pg_temp.t('tutor sees them', 2, 'select count(*)::text from paper_scores', '2');
select pg_temp.t('tutor sets an exam for a student', 2, $q$insert into exam_plans (student_id, course, sitting) values ('00000000-0000-0000-0000-000000000004', 'gcse-aqa-higher', '2027-06') returning course$q$, 'gcse-aqa-higher');
select pg_temp.t('tutor adds a paper for a student', 2, $q$insert into paper_scores (student_id, course, paper, done_on, score, out_of) values ('00000000-0000-0000-0000-000000000004', 'gcse-aqa-higher', 'nov25-3', '2026-12-20', 61, 80) returning right(updated_by::text, 1)$q$, '2');
select pg_temp.t('that student sees it', 4, 'select string_agg(paper, $$,$$) from paper_scores', 'nov25-3');
select pg_temp.t('student unticks a paper', 3, $q$with x as (delete from paper_scores where paper = 'jun24-3s' returning 1) select count(*)::text from x$q$, '1');
select pg_temp.t('taking the exam off keeps the scores', 3, $q$with x as (delete from exam_plans returning 1) select count(*)::text from x$q$, '1');
select pg_temp.t('scores still there', 3, 'select count(*)::text from paper_scores', '1');
delete from auth.users where email = '3@example.com';
select pg_temp.t('deleting the account deletes the scores', 1, 'select count(*)::text from paper_scores', '1');
