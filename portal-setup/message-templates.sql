-- Prime Maths Tutoring student area, Part 17: message templates.
-- Run after schema.sql (Part 1). Safe to run more than once.
--
-- Ready-written messages for families and tutors, in the tutors' Templates tab. Tutors can read and send the
-- ones marked as ready; only admins can change them, or see the ones that aren't ready. Nothing is ever sent
-- from here: the tab opens WhatsApp or email with the message filled in, and the tutor presses send.
-- The wording isn't in this file, as this repository is public. It's loaded separately, then edited in the tab.

create table if not exists public.message_templates (
  id uuid primary key default gen_random_uuid(),
  slug text unique,                         -- set on the ones we loaded, so loading again never doubles them up
  section text not null check (char_length(section) between 1 and 60),
  title text not null check (char_length(title) between 1 and 120),
  audience text not null default 'parent' check (audience in ('parent', 'student', 'tutor')),
  hint text not null default '' check (char_length(hint) <= 500),      -- when to use it
  subject text not null default '' check (char_length(subject) <= 200), -- for email
  body text not null check (char_length(body) between 1 and 5000),
  position int not null default 1000,
  ready boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.message_templates enable row level security;

drop policy if exists "Tutors see ready templates, admins see all" on public.message_templates;
create policy "Tutors see ready templates, admins see all" on public.message_templates
  for select using (public.is_admin() or (public.is_staff() and ready));
drop policy if exists "Admins manage templates" on public.message_templates;
create policy "Admins manage templates" on public.message_templates
  for all using (public.is_admin()) with check (public.is_admin());

revoke all on public.message_templates from anon, authenticated;
grant select, insert, update, delete on public.message_templates to authenticated;
