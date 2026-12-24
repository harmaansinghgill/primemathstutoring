-- Prime Maths Tutoring student area, Part 20: the past paper tracker.
-- Run after schema.sql (Part 1). Safe to run more than once.
--
-- A student picks the exam they're taking, ticks off each past paper they've done, and adds their score.
-- They see what's left and how many days until each exam. Their tutors see the same, and can change it for them.
-- The list of papers and the exam dates are in papers.js, not here: this only keeps what each student has done.
-- Students only ever see and change their own.

-- Which exams a student is taking, and when ('2027-06' is summer 2027, '2027-11' is November 2027).
create table if not exists public.exam_plans (
  student_id uuid not null references public.profiles (id) on delete cascade,
  course text not null check (course ~ '^[a-z0-9-]{2,40}$'),
  sitting text not null check (sitting ~ '^20[2-9][0-9]-(06|11)$'),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (student_id, course)
);

-- One row for each paper done. The score can be left out. Scores stay if the exam is taken off the list, in case it goes back on.
create table if not exists public.paper_scores (
  student_id uuid not null references public.profiles (id) on delete cascade,
  course text not null check (course ~ '^[a-z0-9-]{2,40}$'),
  paper text not null check (paper ~ '^[a-z0-9]{3,12}-[0-9a-z]{1,4}$'),  -- 'jun24-1'
  done_on date not null,
  score smallint check (score >= 0),
  out_of smallint not null check (out_of between 1 and 300),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (student_id, course, paper),
  check (score is null or score <= out_of)
);

-- Notes who made each change, and stops a paper being done on a date that hasn't happened yet.
create or replace function public.stamp_papers() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_by := auth.uid();
  new.updated_at := now();
  if tg_table_name = 'paper_scores' then
    if new.done_on > (now() at time zone 'Europe/London')::date then
      raise exception 'That date hasn''t happened yet.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.stamp_papers() from public, anon, authenticated;
drop trigger if exists stamp_papers on public.exam_plans;
create trigger stamp_papers before insert or update on public.exam_plans for each row execute function public.stamp_papers();
drop trigger if exists stamp_papers on public.paper_scores;
create trigger stamp_papers before insert or update on public.paper_scores for each row execute function public.stamp_papers();

alter table public.exam_plans enable row level security;
alter table public.paper_scores enable row level security;
drop policy if exists "Students keep their own exams, staff all" on public.exam_plans;
create policy "Students keep their own exams, staff all" on public.exam_plans
  for all using (student_id = auth.uid() or public.is_staff()) with check (student_id = auth.uid() or public.is_staff());
drop policy if exists "Students keep their own papers, staff all" on public.paper_scores;
create policy "Students keep their own papers, staff all" on public.paper_scores
  for all using (student_id = auth.uid() or public.is_staff()) with check (student_id = auth.uid() or public.is_staff());
revoke all on public.exam_plans, public.paper_scores from anon, authenticated;
grant select, insert, update, delete on public.exam_plans, public.paper_scores to authenticated;
