-- Prime Maths Tutoring student area, Part 10: folders for resources.
-- Run after schema.sql (Part 1). Safe to run more than once.
--
-- A resource's folder is a path, like 'A level/Year 12/Pure/Integration' ('' means the top level).
-- Folders aren't a separate table: a folder exists while something is in it, so students only ever
-- see folders that hold something shared with them, and a folder is renamed by renaming the path on
-- everything inside it. Who can see each file is unchanged (see "Students see resources..." in schema.sql).

alter table public.resources add column if not exists folder text not null default '';
alter table public.resources drop constraint if exists resources_folder_check;
alter table public.resources add constraint resources_folder_check check (
  char_length(folder) <= 200 and folder !~ '(^/|/$|//)'
);
create index if not exists resources_folder_idx on public.resources (folder);
