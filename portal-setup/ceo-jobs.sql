-- The admin's own jobs, typed into the CEO list on the front page of the portal. Only admins can see or change them.
create table if not exists public.ceo_jobs (
  id uuid primary key default gen_random_uuid(),
  body text not null check (char_length(btrim(body)) between 1 and 300),
  due_on date,
  done_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.ceo_jobs enable row level security;
drop policy if exists "Admins keep their own list of jobs" on public.ceo_jobs;
create policy "Admins keep their own list of jobs" on public.ceo_jobs for all using (public.is_admin()) with check (public.is_admin());
revoke all on public.ceo_jobs from anon, authenticated;
grant select, insert, update, delete on public.ceo_jobs to authenticated;
