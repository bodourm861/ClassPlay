-- Classroom scenario against schema.sql, run as the real roles (teacher=authenticated, student=anon).
\set ON_ERROR_STOP 1
insert into auth.users values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');

create or replace function pg_temp.expect_error(sql text, needle text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if position(needle in sqlerrm) > 0 then raise notice 'PASS (refused: %)', needle; return; end if;
    raise exception 'FAIL expected % got %', needle, sqlerrm;
  end;
  raise exception 'FAIL expected error % but statement succeeded', needle;
end $$;
create or replace function pg_temp.check(cond boolean, label text) returns void language plpgsql as $$
begin if cond then raise notice 'PASS %', label; else raise exception 'FAIL %', label; end if; end $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- ===== Teacher A creates lesson + session =====
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into lessons(title, grade, folder) values ('Present Progressive', 'Grade 4', 'Grammar');
select pg_temp.check((select count(*) from lessons) = 1, 'teacher sees own lesson');
select create_session((select id from lessons limit 1), 'G4 revision',
  '[{"type":"mcq","prompt":"She ___ playing.","data":{"options":["is","are","am"]},"answer":{"mode":"choice","value":0}},
    {"type":"fill","prompt":"They are ___ (run).","answer":{"mode":"text","accept":["running"]}},
    {"type":"scramble","prompt":"Order","answer":{"mode":"seq","value":[2,0,1]}}]'::jsonb,
  '{}'::jsonb, '{"status":"lobby","phase":"waiting","qIndex":-1,"locked":false,"allowLateJoin":true,"showScores":true}'::jsonb) as created \gset
select (:'created'::jsonb->>'session_id') as sid, (:'created'::jsonb->>'code') as code \gset
select pg_temp.check(length(:'code') = 6, 'six-character join code');

-- ===== Teacher B cannot see or control it =====
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select pg_temp.check((select count(*) from sessions) = 0, 'other teacher cannot see session');
select pg_temp.check((select count(*) from session_keys) = 0, 'other teacher cannot see answer keys');
select pg_temp.expect_error(format('select live_set(%L, ''{"status":"running"}'')', :'sid'), 'NOT_OWNER');

-- ===== Students (anon, no account) =====
reset request.jwt.claim.sub;
set role anon;
select pg_temp.expect_error('select * from session_keys', 'permission denied');
select pg_temp.expect_error('select * from questions', 'permission denied');
select pg_temp.expect_error('select * from players', 'permission denied');
select pg_temp.check((select count(*) from live) = 1, 'student can read the answer-free live state');
select pg_temp.check((select state::text from live) not like '%accept%', 'live state contains no answers');
select join_session(lower(:'code'), '  Sara ') as j1 \gset
select join_session(:'code', 'Omar') as j2 \gset
select (:'j1'::jsonb->>'token') as t1, (:'j2'::jsonb->>'token') as t2 \gset
select pg_temp.check((:'j1'::jsonb->>'name') = 'Sara', 'name trimmed, code case-insensitive');
select pg_temp.expect_error(format('select join_session(%L, %L)', :'code', 'sara'), 'NAME_TAKEN');
select pg_temp.expect_error(format('select join_session(%L, %L)', 'ZZZZZZ', 'Ali'), 'SESSION_NOT_FOUND');
select pg_temp.expect_error(format('select join_session(%L, %L)', :'code', ''), 'BAD_NAME');
-- answering before the teacher opens anything
select pg_temp.expect_error(format('select submit_answer(%L, 0, ''{"value":0}'')', :'t1'), 'NOT_ACCEPTING');

-- ===== Teacher starts, opens Q1 with 20s timer =====
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select pg_temp.check((select count(*) from players where session_id = :'sid') = 2, 'teacher sees 2 students');
select live_set(:'sid', '{"status":"running","phase":"open","qIndex":0,"locked":false,"allowLateJoin":false,"showScores":true,"timer":{"enabled":true,"seconds":20}}', true, 20) is not null;
select pg_temp.check((select (state->>'rev')::int from live where session_id = :'sid') = 2, 'state revision increments');

reset request.jwt.claim.sub;
set role anon;
-- student tries to answer a FUTURE question
select pg_temp.expect_error(format('select submit_answer(%L, 1, ''{"value":"running"}'')', :'t1'), 'QUESTION_CLOSED');
select submit_answer(:'t1', 0, '{"value":0}');      -- Sara correct
select submit_answer(:'t2', 0, '{"value":2}');      -- Omar wrong
select pg_temp.expect_error(format('select submit_answer(%L, 0, ''{"value":0}'')', :'t2'), 'ALREADY_ANSWERED');
select pg_temp.expect_error(format('select join_session(%L, %L)', :'code', 'Late'), 'LATE_JOIN_CLOSED');
-- correctness hidden until reveal
select pg_temp.check((my_status(:'t1')->'correct') = 'null'::jsonb, 'correctness hidden before reveal');

-- ===== Teacher closes, reveals =====
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select live_set(:'sid', (select state || '{"phase":"closed"}' from live where session_id = :'sid')) is not null;
reset request.jwt.claim.sub;
set role anon;
select pg_temp.expect_error(format('select submit_answer(%L, 0, ''{"value":0}'')', 'ffffffff-ffff-ffff-ffff-ffffffffffff'), 'NOT_IN_SESSION');
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select live_set(:'sid', (select state || '{"phase":"revealed"}' from live where session_id = :'sid')) is not null;
reset request.jwt.claim.sub;
set role anon;
select pg_temp.check((my_status(:'t1')->>'correct')::boolean = true, 'Sara sees correct after reveal');
select pg_temp.check((my_status(:'t2')->>'correct')::boolean = false, 'Omar sees incorrect after reveal');
select pg_temp.check((my_status(:'t1')->>'score')::int between 100 and 150, 'Sara score 100 + speed bonus');
select pg_temp.check((my_status(:'t2')->>'score')::int = 0, 'Omar score 0');
select pg_temp.check((my_status(:'t1')->>'rank')::int = 1, 'Sara rank 1');

-- ===== Q2 (text answer, no timer), pause blocks answers =====
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select live_set(:'sid', (select state || '{"phase":"open","qIndex":1,"paused":true,"timer":{"enabled":false}}' from live where session_id = :'sid'), true) is not null;
reset request.jwt.claim.sub;
set role anon;
select pg_temp.expect_error(format('select submit_answer(%L, 1, ''{"value":"running"}'')', :'t2'), 'NOT_ACCEPTING');
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select live_set(:'sid', (select state || '{"paused":false}' from live where session_id = :'sid')) is not null;
reset request.jwt.claim.sub;
set role anon;
select submit_answer(:'t2', 1, '{"value":"  Running. "}');   -- normalised: correct
select submit_answer(:'t1', 1, '{"value":"runing"}');        -- wrong spelling
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select pg_temp.check((select correct from answers a join players p on p.id = a.player_id where p.name='Omar' and q_index=1), 'text answer normalised & graded correct');
select pg_temp.check((select score from players where name='Omar') = 100, 'no speed bonus when timer off');

-- ===== Restart question 2 removes its points =====
select reset_question(:'sid', 1);
select pg_temp.check((select score from players where name='Omar') = 0, 'restart question removes its points');
select pg_temp.check((select count(*) from answers where q_index = 1) = 0, 'restart question clears answers');

-- ===== Remove a student =====
update players set removed = true where name = 'Omar';
reset request.jwt.claim.sub;
set role anon;
select pg_temp.check((my_status(:'t2')->>'removed')::boolean, 'removed student is told');
select pg_temp.expect_error(format('select submit_answer(%L, 1, ''{"value":"running"}'')', :'t2'), 'NOT_IN_SESSION');

-- ===== Q3 sequence answer, timer expiry =====
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select live_set(:'sid', (select state || '{"phase":"open","qIndex":2,"timer":{"enabled":true}}' from live where session_id = :'sid'), true, 1) is not null;
-- extend by 30s, then check deadline moved
select pg_temp.check(
  (select (live_set(:'sid', (select state from live where session_id = :'sid'), false, null, 30)->'timer'->>'deadline')::timestamptz > now() + interval '25 seconds'),
  'extend time moves server deadline');
reset request.jwt.claim.sub;
set role anon;
select submit_answer(:'t1', 2, '{"value":[2,0,1]}');
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select pg_temp.check((select correct from answers where q_index = 2), 'sequence answer graded');
select live_set(:'sid', (select state || '{"phase":"open","qIndex":2}' from live where session_id = :'sid'), true, 0) is not null;
select pg_sleep(2.3);
select reset_question(:'sid', 2);
reset request.jwt.claim.sub;
set role anon;
select pg_temp.expect_error(format('select submit_answer(%L, 2, ''{"value":[2,0,1]}'')', :'t1'), 'TIME_UP');

-- ===== End session, reset game =====
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select live_set(:'sid', (select state || '{"status":"ended"}' from live where session_id = :'sid')) is not null;
reset request.jwt.claim.sub;
set role anon;
select pg_temp.expect_error(format('select join_session(%L, %L)', :'code', 'Newbie'), 'SESSION_ENDED');
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select reset_game(:'sid');
select pg_temp.check((select sum(score) from players) = 0 and (select count(*) from answers) = 0, 'restart game clears scores');
select pg_temp.check(cp_norm('  It’s   RAINING!! ') = 'it''s raining', 'normaliser');
\echo ALL SQL TESTS FINISHED
