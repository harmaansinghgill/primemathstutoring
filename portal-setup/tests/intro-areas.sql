-- Run by intro-areas.sh
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','a@example.com'),('00000000-0000-0000-0000-00000000000b','b@example.com');
insert into public.profiles(id,full_name,role) values ('00000000-0000-0000-0000-00000000000a','Mia Maths','tutor'),('00000000-0000-0000-0000-00000000000b','Bo Both','tutor')
  on conflict (id) do update set full_name=excluded.full_name, role=excluded.role;
update public.tutor_settings set takes_intros=true;
delete from public.availability_rules;
insert into public.availability_rules(tutor_id,weekday,start_time,end_time) select '00000000-0000-0000-0000-00000000000a',d,'17:00','19:00' from generate_series(0,6) d;
insert into public.availability_rules(tutor_id,weekday,start_time,end_time) select '00000000-0000-0000-0000-00000000000b',d,'18:00','20:00' from generate_series(0,6) d;
create function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$ begin raise notice '%: %', case when c then 'PASS' else 'FAIL' end, n; end $$;
create function pg_temp.slot(h time) returns timestamptz language sql as $$ select (((now() at time zone 'Europe/London')::date + 3) + h) at time zone 'Europe/London' $$;
create function pg_temp.book(h time, a text, e text, s text default 'x') returns text language plpgsql as $$ declare r jsonb; begin
  r := public.book_intro(jsonb_strip_nulls(jsonb_build_object('starts_at',pg_temp.slot(h),'student_name','Sam','email',e,'subject',s,'area',a))); return r->>'tutor'; exception when others then return sqlerrm; end $$;
select pg_temp.ok('everyone starts on maths only', (select bool_and(intro_areas='{maths}') from public.tutor_settings));
select pg_temp.ok('no science times until someone ticks it', (select count(*) from public.intro_slots(21,'science'))=0);
select pg_temp.ok('no science booking either', pg_temp.book('18:00','science','n@example.com') like 'Sorry%');
update public.tutor_settings set intro_areas='{maths,science}' where tutor_id='00000000-0000-0000-0000-00000000000b';
set role anon;
select pg_temp.ok('the live maths site still works as it is', exists(select 1 from public.intro_slots(p_days=>21) where starts_at=pg_temp.slot('17:00')));
select pg_temp.ok('science shows Bo at 6pm', exists(select 1 from public.intro_slots(p_days=>21,p_area=>'science') where starts_at=pg_temp.slot('18:00')));
select pg_temp.ok('science hides 5pm, when only the maths tutor is free', not exists(select 1 from public.intro_slots(21,'science') where starts_at=pg_temp.slot('17:00')));
select pg_temp.ok('science booking at 5pm refused', pg_temp.book('17:00','science','a1@example.com') like 'Sorry%');
select pg_temp.ok('science booking goes to Bo', pg_temp.book('18:00','science','a2@example.com','GCSE Physics')='Bo');
select pg_temp.ok('a second science booking then is refused', pg_temp.book('18:00','science','a3@example.com') like 'Sorry%');
select pg_temp.ok('maths then goes to Mia, so Bo is not double booked', pg_temp.book('18:00',null,'a4@example.com','GCSE Maths')='Mia');
select pg_temp.ok('that time is now gone from maths', not exists(select 1 from public.intro_slots() where starts_at=pg_temp.slot('18:00')));
select pg_temp.ok('Science picked on the maths site still books', pg_temp.book('17:00',null,'a5@example.com','Science')='Mia');
select pg_temp.book('19:00','science','a2@example.com');
select pg_temp.ok('the limit message gives the science email', pg_temp.book('19:30','science','a2@example.com') like '%hello@primesciencetutoring.co.uk%');
reset role;
do $$ begin update public.tutor_settings set intro_areas='{art}'; perform pg_temp.ok('made-up areas refused',false); exception when check_violation then perform pg_temp.ok('made-up areas refused',true); end $$;
