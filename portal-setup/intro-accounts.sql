-- Prime Maths Tutoring student area, Part 11: setting up a student's account from their intro booking.
-- Run after intro-bookings.sql (Part 4). Safe to run more than once.
--
-- A tutor presses "Set up their account" on an intro call. The student-account Edge Function makes the
-- login, fills in the student's card from the booking and links the two here, so the card can show
-- "Account set up", a preview of their student area, a new password, or delete it if they don't go ahead.
alter table public.intro_bookings add column if not exists student_id uuid references public.profiles (id) on delete set null;
create index if not exists intro_bookings_student_idx on public.intro_bookings (student_id);
