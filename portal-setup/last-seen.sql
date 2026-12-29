-- When each person was last using the portal, so an admin can see who has been on. Only the latest time is kept, not a history.
create table if not exists public.last_seen (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  seen_at timestamptz not null default now()
);
alter table public.last_seen enable row level security;
drop policy if exists "Admins see when people were last on" on public.last_seen;
create policy "Admins see when people were last on" on public.last_seen for select using (public.is_admin());
revoke all on public.last_seen from anon, authenticated;
grant select on public.last_seen to authenticated;

-- The portal calls this while it's open. It can only ever set the caller's own time, to now.
create or replace function public.i_am_here() returns void
language sql security definer set search_path = public as $$
  insert into public.last_seen (user_id, seen_at)
  select p.id, now() from public.profiles p where p.id = auth.uid()
  on conflict (user_id) do update set seen_at = now() where last_seen.seen_at < now() - interval '1 minute';
$$;
revoke execute on function public.i_am_here() from public, anon;
grant execute on function public.i_am_here() to authenticated;

-- Start from what the login system already knows
insert into public.last_seen (user_id, seen_at)
select u.id, greatest(u.last_sign_in_at, (select max(s.refreshed_at at time zone 'utc') from auth.sessions s where s.user_id = u.id))
from auth.users u join public.profiles p on p.id = u.id where u.last_sign_in_at is not null
on conflict (user_id) do nothing;
