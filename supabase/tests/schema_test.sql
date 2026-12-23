-- Access-rule tests. Run with scripts/test-db.sh (plain Postgres + shim).
\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a'),  -- owner of theatre A
  ('00000000-0000-0000-0000-00000000000b'),  -- accompanist who joins A
  ('00000000-0000-0000-0000-00000000000c');  -- owner of unrelated theatre C

create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', what; end if;
  raise notice 'ok - %', what;
end $$;
create function pg_temp.fails(stmt text, what text) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then raise notice 'ok - % (%)', what, sqlerrm; return; end;
  raise exception 'FAIL: expected an error: %', what;
end $$;
create function pg_temp.slot(code text, entry jsonb) returns integer language sql as $$
  select (check_in(code, entry) ->> 'slot')::integer
$$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

create temp table ids (k text primary key, v text);
grant all on ids to anon, authenticated, service_role;

-- Owner A sets up a theatre, production, characters and a session.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into ids select 'theatre', create_theatre('LSPA');
insert into productions (theatre_id, title) select v::uuid, 'Spring Musical' from ids where k = 'theatre';
insert into ids select 'production', id from productions;
insert into characters (production_id, name, voice, high_note)
  select v::uuid, 'Andy', 'Tenor', 'G4' from ids where k = 'production';
insert into characters (production_id, name, voice, high_note)
  select v::uuid, 'Jane', 'Soprano', 'B5' from ids where k = 'production';
insert into ids select 'andy', id from characters where name = 'Andy';
insert into sessions (production_id, name) select v::uuid, 'Saturday' from ids where k = 'production';
insert into ids select 'session', id from sessions;
insert into ids select 'code', checkin_code from sessions;
insert into ids select 'team', team_code from theatres;
select pg_temp.ok((select role from theatre_members) = 'owner', 'creator becomes owner');

-- A performer with no account checks in.
reset role; set role anon; set request.jwt.claim.sub = '';
select pg_temp.ok((checkin_info((select v from ids where k = 'code')) ->> 'production') = 'Spring Musical', 'performer sees show title');
select pg_temp.ok(jsonb_array_length(checkin_info((select v from ids where k = 'code')) -> 'characters') = 2, 'performer sees character names');
select pg_temp.ok(checkin_info('not-a-code') is null, 'bad code shows nothing');
select pg_temp.ok(pg_temp.slot((select v from ids where k = 'code'), jsonb_build_object(
  'name', 'Maya', 'song', 'Corner of the Sky', 'music_type', 'sheet',
  'files', jsonb_build_array(jsonb_build_object('path', (select v from ids where k = 'session') || '/x1/cut.pdf', 'name', 'cut.pdf', 'type', 'application/pdf')),
  'first_note', 'Bb3', 'tempo', '112',
  'character_ids', jsonb_build_array((select v from ids where k = 'andy'), '11111111-1111-1111-1111-111111111111')
)) = 1, 'first check-in gets number 1');
select pg_temp.ok(pg_temp.slot((select v from ids where k = 'code'), '{"name":"Devon","song":"Santa Fe","music_type":"link","track_link":"https://example.com/t"}') = 2, 'second check-in gets number 2');
select pg_temp.fails($$select check_in((select v from ids where k = 'code'), '{"name":"X","song":"Y","music_type":"sheet","files":[{"path":"someone-else/f.pdf"}]}')$$, 'upload from another session is rejected');
select pg_temp.fails($$select check_in((select v from ids where k = 'code'), '{"name":"  maya ","song":"Again","music_type":"phone"}')$$, 'same name cannot check in twice');
select pg_temp.fails($$select check_in((select v from ids where k = 'code'), '{"name":"Z","song":"Y","music_type":"phone","headshot_path":"elsewhere/me.jpg"}')$$, 'headshot from another session is rejected');
select pg_temp.ok(pg_temp.slot((select v from ids where k = 'code'), jsonb_build_object('name', 'Priya   Nair', 'song', 'Astonishing', 'music_type', 'phone',
  'headshot_path', (select v from ids where k = 'session') || '/h1/me.jpg')) = 3, 'check-in with headshot gets the next number');
select pg_temp.fails($$select check_in((select v from ids where k = 'code'), '{"name":"PRIYA NAIR","song":"Y","music_type":"phone"}')$$, 'name match ignores case and spacing');
select pg_temp.ok(pg_temp.slot((select v from ids where k = 'code'), '{"name":"Sam Ellis","song":"Santa Fe","music_type":"phone","tempo":"fast","first_note":"not sure",
  "conflicts":[{"date":"2026-11-03","start":"18:00","end":"21:00","note":"Work"},{"date":"2026-11-07"},{"date":"tomorrow"},{"date":"2026-02-30"},{"date":"2026-11-10","start":"25:00","note":"x"}],
  "conflict_notes":"Out of town Thanksgiving week"}') = 4, 'messy tempo, note and conflicts never block a check-in');
select pg_temp.ok(pg_temp.slot((select v from ids where k = 'code'), '{"name":"Lena Ortiz","song":"Defying Gravity","music_type":"phone","no_conflicts":true}') = 5, 'performer can say they have no conflicts');
select pg_temp.ok((checkin_info((select v from ids where k = 'code')) ? 'rehearsal_info'), 'performer sees the rehearsal schedule field');
select pg_temp.fails($$select check_in('not-a-code', '{"name":"X","song":"Y","music_type":"phone"}')$$, 'bad code cannot check in');
select pg_temp.ok((select count(*) from auditioners) = 0, 'performer cannot read the auditioner list');
select pg_temp.ok((select count(*) from characters) = 0, 'performer cannot read character details');
select pg_temp.fails($$insert into auditioners (session_id, slot, name, song, music_type) values (gen_random_uuid(), 9, 'x', 'y', 'phone')$$, 'performer cannot write tables directly');

-- Owner sees the check-ins; unknown characters were dropped.
reset role; set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.ok((select count(*) from auditioners) = 5, 'owner sees every check-in');
select pg_temp.ok((select tempo is null and first_note = 'not sure' from auditioners where slot = 4), 'unusable tempo is dropped, free-text note is kept');
select pg_temp.ok((select jsonb_array_length(conflicts) from auditioners where slot = 4) = 3, 'only real dates are kept as conflicts');
select pg_temp.ok((select conflicts -> 2 ->> 'start' from auditioners where slot = 4) = '', 'an impossible time becomes all day');
select pg_temp.ok((select no_conflicts from auditioners where slot = 5), 'no-conflicts answer is saved');
update productions set rehearsal_info = 'Mon to Thu, 6 to 9 pm';
select pg_temp.ok((select rehearsal_info from productions) <> '', 'team can post the rehearsal schedule');
insert into rehearsal_events (production_id, date, start_time, end_time, kind, title)
  select id, '2026-11-02', '18:00', '21:00', 'rehearsal', 'Read-through' from productions;
insert into rehearsal_events (production_id, date, kind) select id, '2026-12-12', 'performance' from productions;
select pg_temp.fails($$insert into rehearsal_events (production_id, date, start_time) select id, '2026-11-03', '6pm' from productions$$, 'badly written times are refused');
select pg_temp.fails($$insert into rehearsal_events (production_id, date, kind) select id, '2026-11-03', 'party' from productions$$, 'unknown event kinds are refused');
delete from auditioners where slot in (4, 5);
select pg_temp.ok((select name from auditioners where slot = 3) = 'Priya Nair', 'extra spaces in names are tidied');
select pg_temp.ok((select headshot_path <> '' from auditioners where slot = 3), 'headshot is saved');
select pg_temp.ok((select cardinality(character_ids) from auditioners where slot = 1) = 1, 'unknown character ids are dropped');

reset role; set role anon; set request.jwt.claim.sub = '';
select pg_temp.ok(jsonb_array_length(checkin_info((select v from ids where k = 'code')) -> 'events') = 2, 'performer sees the rehearsal calendar');
select pg_temp.ok((checkin_info((select v from ids where k = 'code')) -> 'events' -> 0 ->> 'title') = 'Read-through', 'calendar comes in date order');
select pg_temp.ok((select count(*) from rehearsal_events) = 0, 'performer cannot read the events table directly');
select pg_temp.fails($$insert into rehearsal_events (production_id, date) values (gen_random_uuid(), '2026-11-01')$$, 'performer cannot add events');
reset role; set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';

-- Closing check-in blocks performers.
update sessions set checkin_open = false;
reset role; set role anon; set request.jwt.claim.sub = '';
select pg_temp.fails($$select check_in((select v from ids where k = 'code'), '{"name":"Late","song":"Y","music_type":"phone"}')$$, 'closed session refuses check-in');
reset role; set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update sessions set checkin_open = true;

-- Accompanist B sees nothing until joining with the team code.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.ok((select count(*) from auditioners) = 0, 'outsider sees no check-ins');
select pg_temp.ok((select count(*) from theatres) = 0, 'outsider sees no theatres');
select pg_temp.fails($$select join_theatre('WRONG123')$$, 'wrong team code is refused');
select join_theatre((select v from ids where k = 'team'));
select pg_temp.ok((select count(*) from auditioners) = 3, 'team member sees check-ins after joining');
insert into scores (auditioner_id, low_note, high_note) select id, 'G3', 'E5' from auditioners where slot = 1;
insert into scores (auditioner_id, acting_rating, acting_notes) select id, 4, 'Great read' from auditioners where slot = 1
  on conflict (auditioner_id) do update set acting_rating = excluded.acting_rating, acting_notes = excluded.acting_notes;
select pg_temp.ok((select low_note = 'G3' and acting_rating = 4 from scores), 'acting notes save without wiping vocal notes');
delete from auditioners where slot = 2;
select pg_temp.ok((select count(*) from auditioners) = 2, 'team member can remove a stray check-in');
update sessions set current_auditioner_id = (select id from auditioners where slot = 1);
select pg_temp.ok((select current_auditioner_id is not null from sessions), 'team member can run the queue');
update theatres set name = 'Hijacked';
select pg_temp.ok((select name from theatres) = 'LSPA', 'staff cannot rename the theatre');

-- Owner C in another theatre cannot see or touch theatre A.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into ids select 'theatreC', create_theatre('Elsewhere Players');
insert into productions (theatre_id, title) select v::uuid, 'Other Show' from ids where k = 'theatreC';
insert into characters (production_id, name) select id, 'Lead' from productions where title = 'Other Show';
select pg_temp.ok((select count(*) from auditioners) = 0, 'other theatre sees no check-ins');
select pg_temp.ok((select count(*) from productions) = 1, 'other theatre sees only its own production');
select pg_temp.ok((select count(*) from rehearsal_events) = 0, 'other theatre sees none of this calendar');
select pg_temp.fails($$insert into castings (character_id, auditioner_id)
  select c.id, (select id from auditioners limit 1) from characters c$$, 'cannot cast another theatre''s auditioner');
select pg_temp.fails($$insert into productions (theatre_id, title) select v::uuid, 'Sneaky' from ids where k = 'theatre'$$, 'cannot add productions to another theatre');

-- Storage: staff of A can read A's files; C cannot.
reset role;
insert into storage.objects (bucket_id, name) select 'music', v || '/x1/cut.pdf' from ids where k = 'session';
insert into storage.objects (bucket_id, name) values ('music', 'junk-path/file.pdf');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.ok((select count(*) from storage.objects) = 1, 'team member reads own session files only');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.ok((select count(*) from storage.objects) = 0, 'other theatre reads no files');

-- Casting within theatre A works.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into castings (character_id, auditioner_id)
  select (select v::uuid from ids where k = 'andy'), id from auditioners where slot = 1;
select pg_temp.ok((select count(*) from castings) = 1, 'owner can place a singer on a character');
update castings set status = 'callback';
select pg_temp.ok((select status from castings) = 'callback', 'a singer can be marked for callback');
select pg_temp.fails($$update castings set status = 'maybe'$$, 'unknown casting status is refused');

-- ---------- ages, private links, contact, custom questions ----------
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into sessions (production_id, name) select v::uuid, 'Sunday' from ids where k = 'production';
insert into ids select 'code2', checkin_code from sessions where name = 'Sunday';
update productions set questions = '[{"id":"q1","label":"Will you accept any role?","type":"yesno"},
  {"id":"q2","label":"Shirt size","type":"choice","options":["S","M","L"]},{"id":"q3","label":"Dance experience","type":"text"}]';
select pg_temp.fails($$update productions set questions = '{"a":1}'$$, 'questions must be a list');

reset role; set role anon; set request.jwt.claim.sub = '';
select pg_temp.ok(jsonb_array_length(checkin_info((select v from ids where k = 'code2')) -> 'questions') = 3, 'performer sees custom questions');
insert into ids select 'adult', check_in((select v from ids where k = 'code2'), '{"age_band":"adult","name":"Jordan","song":"Being Alive",
  "music_type":"phone","email":" Jordan@Example.com ","consent_contact":true,
  "answers":{"q1":"yes","q2":"XL","q3":"Tap, 4 years","zz":"junk"}}') ->> 'token';
select pg_temp.ok(length((select v from ids where k = 'adult')) = 64, 'performer gets a private link');
select pg_temp.ok((my_checkin((select v from ids where k = 'adult')) ->> 'slot')::int = 1, 'private link shows their number');
select pg_temp.ok((my_checkin((select v from ids where k = 'adult')) ->> 'can_edit')::boolean, 'edit link can change the check-in');
select pg_temp.ok(my_checkin((select v from ids where k = 'adult')) -> 'entry' -> 'answers' = '{"q1":"yes","q3":"Tap, 4 years"}',
  'answers kept only for real questions and allowed choices');
select pg_temp.ok(my_checkin((select v from ids where k = 'adult')) -> 'entry' ->> 'email' = 'jordan@example.com', 'email is tidied');
select pg_temp.ok(my_checkin('not-a-token') is null, 'made-up link shows nothing');
select pg_temp.fails($$select check_in((select v from ids where k = 'code2'), '{"age_band":"adult","name":"Bad","song":"Y","music_type":"phone","email":"nope"}')$$,
  'bad email is refused');
select pg_temp.fails($$select check_in((select v from ids where k = 'code2'), '{"age_band":"teen","name":"Teen","song":"Y","music_type":"phone"}')$$,
  '13 to 17 needs a parent or guardian');
insert into ids select 'teen', check_in((select v from ids where k = 'code2'), '{"age_band":"teen","name":"Teen","song":"Y","music_type":"phone",
  "guardian_name":"Pat","guardian_phone":"706-555-0100"}') ->> 'token';
select pg_temp.fails($$select check_in((select v from ids where k = 'code2'), '{"age_band":"child","name":"Kid","song":"Y","music_type":"phone"}')$$,
  'under 13 cannot use the regular check-in');
select pg_temp.fails($$select start_child_checkin((select v from ids where k = 'code2'), 'Kid', 'p@example.com')$$,
  'performers cannot start an under-13 check-in without the server');
select pg_temp.fails($$select update_my_checkin((select v from ids where k = 'adult'), '{}')$$, 'performers change check-ins only through the server');
select pg_temp.fails($$select remove_my_checkin((select v from ids where k = 'adult'))$$, 'performers remove check-ins only through the server');
select pg_temp.fails($$select apply_checkin_entry(gen_random_uuid(), '{}')$$, 'internal check-in function is private');
select pg_temp.fails($$select issue_token(gen_random_uuid(), 'edit')$$, 'performers cannot mint links');
select pg_temp.fails($$select count(*) from checkin_tokens$$, 'performers cannot read links');

-- The server starts an under-13 check-in and emails the parent.
reset role; set role service_role;
insert into ids select 'child', start_child_checkin((select v from ids where k = 'code2'), ' Ava ', 'Parent@Example.com')::text;
select pg_temp.ok(((select v from ids where k = 'child')::jsonb ->> 'slot')::int = 3, 'child gets the next number');
select pg_temp.fails($$select start_child_checkin((select v from ids where k = 'code2'), 'Ben', 'not-an-email')$$, 'parent email must look real');
select pg_temp.fails($$select start_child_checkin((select v from ids where k = 'code2'), 'ava', 'p@example.com')$$, 'child cannot check in twice');
insert into ids select 'child_status', (v::jsonb ->> 'status_token') from ids where k = 'child';
insert into ids select 'child_parent', (v::jsonb ->> 'parent_token') from ids where k = 'child';

reset role; set role anon;
select pg_temp.ok(my_checkin((select v from ids where k = 'child_status')) ->> 'parent_status' = 'waiting', 'child device shows waiting for parent');
select pg_temp.ok(not (my_checkin((select v from ids where k = 'child_status')) ->> 'can_edit')::boolean
  and my_checkin((select v from ids where k = 'child_status')) -> 'entry' = 'null', 'child device link cannot see or change details');
insert into ids select 'riley', check_in((select v from ids where k = 'code2'), '{"name":"Riley","song":"Y","music_type":"phone"}') ->> 'token';
select pg_temp.ok((my_checkin((select v from ids where k = 'riley')) ->> 'ahead')::int = 2, 'queue position skips a child still waiting for a parent');

reset role; set role service_role;
select pg_temp.fails($$select update_my_checkin((select v from ids where k = 'child_status'), '{"song":"Y","music_type":"phone"}')$$,
  'status link cannot change a check-in');
select pg_temp.fails($$select update_my_checkin((select v from ids where k = 'child_parent'), '{"song":"Tomorrow","music_type":"phone"}')$$,
  'parent must give their name');
select pg_temp.ok((update_my_checkin((select v from ids where k = 'child_parent'), '{"song":"Tomorrow","music_type":"phone",
  "guardian_name":"Kim","guardian_email":"parent@example.com","email":"kid@example.com","phone":"555"}') ->> 'first_confirm')::boolean,
  'parent finishes the check-in');
select pg_temp.ok(not (update_my_checkin((select v from ids where k = 'child_parent'), '{"song":"Tomorrow","music_type":"phone",
  "guardian_name":"Kim","guardian_email":"parent@example.com"}') ->> 'first_confirm')::boolean, 'later edits are not a first confirmation');
reset role;
select pg_temp.ok((select email = '' and phone = '' and parent_status = 'confirmed' and keep_until between now() + interval '89 days' and now() + interval '91 days'
  from auditioners where name = 'Ava'), 'only parent contact is kept for a child, with a 90-day limit');
set role anon;
select pg_temp.ok((my_checkin((select v from ids where k = 'riley')) ->> 'ahead')::int = 3, 'child joins the queue once the parent finishes');

reset role; set role service_role;
select pg_temp.fails($$select update_my_checkin((select v from ids where k = 'adult'), '{"song":"Y","music_type":"sheet","files":[{"path":"elsewhere/x.pdf"}]}')$$,
  'edit cannot point at another session''s files');
select pg_temp.ok(jsonb_typeof(remove_my_checkin((select v from ids where k = 'teen'))) = 'array', 'performer can remove their check-in');
reset role; set role anon;
select pg_temp.ok(my_checkin((select v from ids where k = 'teen')) is null, 'removed check-in link stops working');

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.ok((select email from auditioners where name = 'Jordan') = 'jordan@example.com', 'team sees contact details');
select pg_temp.fails($$select count(*) from checkin_tokens$$, 'team cannot read private links');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.ok((select count(*) from auditioners where name = 'Jordan') = 0, 'other theatre sees no contact details');

-- ---------- sign up ahead ----------
reset role; set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update sessions set date = current_date + 1, start_time = '18:00', end_time = '21:00', location = 'Main stage' where name = 'Sunday';
insert into audition_slots (session_id, start_time, end_time) select id, '18:00', '18:30' from sessions where name = 'Sunday';
insert into ids select 'slot', id from audition_slots;
insert into ids select 'sunday', id from sessions where name = 'Sunday';
insert into ids select 'scode', signup_code from productions where id = (select v::uuid from ids where k = 'production');
select pg_temp.ok(length((select v from ids where k = 'scode')) = 10, 'every production gets a sign-up link');

reset role; set role anon; set request.jwt.claim.sub = '';
select pg_temp.fails($$select sign_up((select v from ids where k = 'scode'), '{"name":"Early","days":[]}')$$, 'sign-up is closed until the team opens it');
reset role; set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update productions set signup_open = true where id = (select v::uuid from ids where k = 'production');
select pg_temp.fails($$insert into audition_slots (session_id, start_time) values ((select v::uuid from ids where k = 'sunday'), '9am')$$, 'slot times must be HH:MM');

reset role; set role anon; set request.jwt.claim.sub = '';
select pg_temp.ok((select jsonb_array_length(signup_info((select v from ids where k = 'scode')) -> 'days')) >= 2, 'sign-up page lists the audition days');
select pg_temp.ok((select jsonb_array_length(d -> 'slots') from jsonb_array_elements(signup_info((select v from ids where k = 'scode')) -> 'days') d where d ->> 'name' = 'Sunday') = 1,
  'sign-up page lists time slots');
select pg_temp.fails($$select sign_up((select v from ids where k = 'scode'), '{"name":"Nodays","days":[]}')$$, 'must pick a day');
select pg_temp.fails($$select sign_up((select v from ids where k = 'scode'), json_build_object('name','Wrong','days',json_build_array(json_build_object('session_id',gen_random_uuid())))::jsonb)$$,
  'cannot pick a day from another show');
insert into ids select 'su_adult', sign_up((select v from ids where k = 'scode'), jsonb_build_object('name', 'Casey Lane', 'email', 'casey@example.com',
  'answers', '{"q1":"yes"}'::jsonb,
  'days', jsonb_build_array(jsonb_build_object('session_id', (select v from ids where k = 'sunday'), 'slot_id', (select v from ids where k = 'slot'))))) ->> 'token';
select pg_temp.ok(length((select v from ids where k = 'su_adult')) = 64, 'sign-up gives a private link');
select pg_temp.fails($$select sign_up((select v from ids where k = 'scode'), jsonb_build_object('name', 'casey  lane', 'days', jsonb_build_array(jsonb_build_object('session_id', (select v from ids where k = 'sunday')))))$$,
  'one sign-up per person');
select pg_temp.ok(jsonb_array_length(my_signup((select v from ids where k = 'su_adult')) -> 'days') = 1, 'sign-up page shows their days');
select pg_temp.ok((my_signup((select v from ids where k = 'su_adult')) -> 'days' -> 0 ->> 'checkin_code') = (select v from ids where k = 'code2'),
  'check-in button appears while that day''s check-in is open');
select pg_temp.fails($$select update_my_signup((select v from ids where k = 'su_adult'), '{}')$$, 'performers change sign-ups only through the server');
select pg_temp.fails($$select count(*) from signup_tokens$$, 'performers cannot read sign-up links');
select pg_temp.fails($$select start_child_signup((select v from ids where k = 'scode'), 'Kid', 'p@example.com')$$, 'under-13 sign-up only through the server');

-- Checking in from the sign-up links the day.
select pg_temp.ok((check_in((select v from ids where k = 'code2'), jsonb_build_object('signup_token', (select v from ids where k = 'su_adult'),
  'name', 'Somebody Else', 'song', 'Maybe This Time', 'music_type', 'phone', 'email', 'casey@example.com')) ->> 'slot')::int > 0, 'signed-up performer checks in');
select pg_temp.ok((my_signup((select v from ids where k = 'su_adult')) -> 'days' -> 0 ->> 'checked_in_slot') is not null, 'sign-up shows their number after checking in');
reset role;
select pg_temp.ok(exists (select 1 from auditioners where name = 'Casey Lane'), 'check-in uses the signed-up name');

-- Under 13: parent finishes the sign-up, then can check the child in.
set role service_role;
insert into ids select 'su_child', start_child_signup((select v from ids where k = 'scode'), 'Milo', 'mom@example.com')::text;
insert into ids select 'su_child_parent', v::jsonb ->> 'parent_token' from ids where k = 'su_child';
reset role; set role anon;
select pg_temp.fails($$select check_in((select v from ids where k = 'code2'), jsonb_build_object('signup_token', (select v from ids where k = 'su_child_parent'), 'song', 'Y', 'music_type', 'phone',
  'guardian_name', 'Mom', 'guardian_email', 'mom@example.com'))$$, 'child cannot check in before the parent finishes signing up');
reset role; set role service_role;
select pg_temp.ok((update_my_signup((select v from ids where k = 'su_child_parent'), jsonb_build_object('guardian_name', 'Mom', 'guardian_email', 'mom@example.com',
  'days', jsonb_build_array(jsonb_build_object('session_id', (select v from ids where k = 'sunday'))))) ->> 'first_confirm')::boolean, 'parent finishes the sign-up');
select pg_temp.ok(jsonb_array_length(take_signup_reminders(current_date + 1)) = 1, 'reminder goes to the parent, not to someone already checked in');
select pg_temp.ok(jsonb_array_length(take_signup_reminders(current_date + 1)) = 0, 'each reminder is sent once');
reset role; set role anon;
select pg_temp.ok((check_in((select v from ids where k = 'code2'), jsonb_build_object('signup_token', (select v from ids where k = 'su_child_parent'), 'song', 'Tomorrow', 'music_type', 'phone',
  'guardian_name', 'Mom', 'guardian_email', 'mom@example.com')) ->> 'slot')::int > 0, 'parent checks the child in from the sign-up link');
reset role;
select pg_temp.ok((select parent_status = 'confirmed' and keep_until is not null from auditioners where name = 'Milo'), 'child check-in is confirmed with a keep date');

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.ok((select count(*) from signups) = 2, 'team sees sign-ups');
select pg_temp.ok((select count(*) from signup_days) >= 2, 'team sees who is coming each day');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.ok((select count(*) from signups) = 0, 'other theatre sees no sign-ups');
reset role; set role service_role;
select pg_temp.ok((remove_my_signup((select v from ids where k = 'su_adult'))), 'performer can remove their sign-up');
reset role; set role anon;
select pg_temp.ok(my_signup((select v from ids where k = 'su_adult')) is null, 'removed sign-up link stops working');

\echo 'all schema tests passed'
