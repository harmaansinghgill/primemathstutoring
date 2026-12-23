-- Prime Maths Tutoring student area, Part 14: the tutor library.
-- Run after schema.sql (Part 1) and resource-folders.sql (Part 10). Safe to run more than once.
--
-- Slides, homework and lesson plans that only tutors and admins can see. It's a separate table from
-- resources, so nothing in it reaches a student until a tutor shares it:
--   * Sharing adds a row to resources for one student, pointing at the library file. No copy is made, so a
--     corrected file reaches everyone it was shared with. Unsharing removes that row, never the file.
--   * Lesson plans can't be shared at all. The database refuses, whatever the website does.
--   * A lesson has to be ticked as checked by an admin before other tutors can share it.
-- Files live in the same private bucket, at library/<library id>/<file>.

create table if not exists public.library (
  id uuid primary key default gen_random_uuid(),
  folder text not null default '',          -- a path; each lesson has its own, e.g. 'A Level/A Level Maths/P2 Surds'
  kind text not null default 'other' check (kind in ('slides', 'homework', 'plan', 'guide', 'other')),
  title text not null,
  section text not null default '',         -- a heading inside the course, e.g. 'Year 12'
  position int not null default 0,          -- teaching order
  file_path text,
  file_name text,
  checked boolean not null default false,   -- ready for students (admins only)
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint library_folder_check check (char_length(folder) <= 200 and folder !~ '(^/|/$|//)')
);
create index if not exists library_folder_idx on public.library (folder);
alter table public.library enable row level security;

drop policy if exists "Staff see the library" on public.library;
create policy "Staff see the library" on public.library for select using (public.is_staff());
drop policy if exists "Staff add to the library" on public.library;
create policy "Staff add to the library" on public.library for insert with check (public.is_staff() and created_by = auth.uid());
drop policy if exists "Admins edit the library, tutors their own files" on public.library;
create policy "Admins edit the library, tutors their own files" on public.library
  for update using (public.is_admin() or (public.is_staff() and created_by = auth.uid()))
  with check (public.is_admin() or (public.is_staff() and created_by = auth.uid()));
drop policy if exists "Admins remove from the library, tutors their own files" on public.library;
create policy "Admins remove from the library, tutors their own files" on public.library
  for delete using (public.is_admin() or (public.is_staff() and created_by = auth.uid()));

revoke all on public.library from anon;
grant select, insert, update, delete on public.library to authenticated;

-- Only an admin ticks a lesson as checked (or someone in the Supabase dashboard, where nobody is logged in).
create or replace function public.protect_library() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then new.checked := false;
    elsif new.checked is distinct from old.checked then raise exception 'Only an admin can mark a lesson as checked';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists protect_library on public.library;
create trigger protect_library before insert or update on public.library
  for each row execute function public.protect_library();

-- Sharing ------------------------------------------------------------------------------------------
alter table public.resources add column if not exists library_id uuid references public.library (id) on delete cascade;
create unique index if not exists resources_library_once on public.resources (library_id, student_id) where library_id is not null;

create or replace function public.share_from_library() returns trigger
language plpgsql security definer set search_path = public as $$
declare f public.library;
begin
  if new.library_id is null then
    if new.file_path like 'library/%' then raise exception 'Share library files from the tutor library'; end if;
    return new;
  end if;
  select * into f from public.library where id = new.library_id;
  if f.id is null then raise exception 'That file is no longer in the library'; end if;
  if f.kind in ('plan', 'guide') then raise exception 'Lesson plans and tutor guides are for tutors only'; end if;
  if new.student_id is null then raise exception 'Choose a student to share this with'; end if;
  if (tg_op = 'INSERT' or new.library_id is distinct from old.library_id)
     and not f.checked and auth.uid() is not null and not public.is_admin()
     and f.created_by is distinct from auth.uid() then
    raise exception 'This lesson has not been checked yet, so it can''t be shared';
  end if;
  new.file_path := f.file_path;
  new.file_name := f.file_name;
  return new;
end;
$$;
drop trigger if exists share_from_library on public.resources;
create trigger share_from_library before insert or update on public.resources
  for each row execute function public.share_from_library();

revoke execute on function public.protect_library(), public.share_from_library() from public, anon, authenticated;

-- Files --------------------------------------------------------------------------------------------
-- A student opens a library file only while it's shared with them (the rules on resources decide which rows they see).
drop policy if exists "Students open library files shared with them" on storage.objects;
create policy "Students open library files shared with them" on storage.objects
  for select using (
    bucket_id = 'portal' and (storage.foldername(name))[1] = 'library'
    and exists (select 1 from public.resources r where r.library_id::text = (storage.foldername(objects.name))[2])
  );
-- "Staff manage all portal files" lets any tutor delete any file. For the library, only admins, or whoever added it.
drop policy if exists "Library files: admins or the owner replace" on storage.objects;
create policy "Library files: admins or the owner replace" on storage.objects as restrictive
  for update using (bucket_id <> 'portal' or (storage.foldername(name))[1] is distinct from 'library' or public.is_admin() or owner_id = auth.uid()::text);
drop policy if exists "Library files: admins or the owner delete" on storage.objects;
create policy "Library files: admins or the owner delete" on storage.objects as restrictive
  for delete using (bucket_id <> 'portal' or (storage.foldername(name))[1] is distinct from 'library' or public.is_admin() or owner_id = auth.uid()::text);
