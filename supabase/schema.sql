-- =====================================================================
-- ClassPlay — database schema for a FREE Supabase project
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- It is safe to run once on a new project.
-- =====================================================================
--
-- Security model (why students cannot skip ahead or cheat):
--   * Question banks, answer keys, sessions, players and answers are
--     private to the teacher who owns them (Row Level Security).
--   * Students have NO direct table access. They can only call three
--     functions: join_session, submit_answer, my_status.
--   * The only thing students can read is the "live" row of a session:
--     the question the teacher has opened (WITHOUT its answer), the
--     phase (open / closed / revealed), timer and leaderboard (only if
--     the teacher chose to show it).
--   * submit_answer is checked and scored INSIDE the database. It refuses
--     answers when the session is paused, the question is closed, the
--     question is not the current one, or the timer has run out.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Revision Library --------------------------------------------
create table if not exists public.lessons (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title       text not null,
  grade       text not null default 'Grade 4',
  folder      text not null default 'Grammar',
  source_name text,
  source_path text,
  source_text text not null default '',
  settings    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.questions (
  id          uuid primary key default gen_random_uuid(),
  lesson_id   uuid not null references public.lessons(id) on delete cascade,
  owner       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type        text not null,
  prompt      text not null default '',
  data        jsonb not null default '{}'::jsonb,  -- options / tiles / pairs shown to students
  answer      jsonb not null default '{}'::jsonb,  -- grading key, never shown before reveal
  explanation text not null default '',
  topic       text not null default '',
  difficulty  text not null default 'medium',
  status      text not null default 'draft' check (status in ('draft','approved')),
  origin      text not null default 'generator',
  position    int  not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists questions_lesson_idx on public.questions(lesson_id, position);

-- ---------- Live sessions -------------------------------------------------
create table if not exists public.sessions (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  lesson_id   uuid references public.lessons(id) on delete set null,
  title       text not null default 'Revision session',
  code        text not null unique,
  settings    jsonb not null default '{}'::jsonb,
  questions   jsonb not null default '[]'::jsonb,  -- snapshot incl. answers (teacher only)
  report      jsonb,
  created_at  timestamptz not null default now(),
  ended_at    timestamptz
);

-- Public, answer-free state that every student device listens to.
create table if not exists public.live (
  session_id  uuid primary key references public.sessions(id) on delete cascade,
  code        text not null unique,
  state       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

create table if not exists public.session_keys (
  session_id  uuid not null references public.sessions(id) on delete cascade,
  q_index     int  not null,
  key         jsonb not null,
  points      int  not null default 100,
  primary key (session_id, q_index)
);

create table if not exists public.players (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.sessions(id) on delete cascade,
  name        text not null,
  name_key    text not null,
  token       uuid not null unique default gen_random_uuid(),
  team        text,
  score       int  not null default 0,
  removed     boolean not null default false,
  joined_at   timestamptz not null default now(),
  unique (session_id, name_key)
);

create table if not exists public.answers (
  id          bigint generated always as identity primary key,
  session_id  uuid not null references public.sessions(id) on delete cascade,
  player_id   uuid not null references public.players(id) on delete cascade,
  q_index     int  not null,
  answer      jsonb,
  correct     boolean not null default false,
  points      int  not null default 0,
  ms          int  not null default 0,
  created_at  timestamptz not null default now(),
  unique (player_id, q_index)
);
create index if not exists answers_session_idx on public.answers(session_id, q_index);

alter table public.players replica identity full;
alter table public.answers replica identity full;

-- ---------- Row Level Security -------------------------------------------
alter table public.lessons      enable row level security;
alter table public.questions    enable row level security;
alter table public.sessions     enable row level security;
alter table public.live         enable row level security;
alter table public.session_keys enable row level security;
alter table public.players      enable row level security;
alter table public.answers      enable row level security;

create policy lessons_owner   on public.lessons   for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
create policy questions_owner on public.questions for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
create policy sessions_owner  on public.sessions  for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

create policy keys_owner on public.session_keys for all to authenticated
  using (exists (select 1 from public.sessions s where s.id = session_id and s.owner = auth.uid()))
  with check (exists (select 1 from public.sessions s where s.id = session_id and s.owner = auth.uid()));

-- anyone may READ the answer-free live state (needed for real-time updates)
create policy live_read  on public.live for select to anon, authenticated using (true);
create policy live_write on public.live for all to authenticated
  using (exists (select 1 from public.sessions s where s.id = session_id and s.owner = auth.uid()))
  with check (exists (select 1 from public.sessions s where s.id = session_id and s.owner = auth.uid()));

create policy players_owner on public.players for all to authenticated
  using (exists (select 1 from public.sessions s where s.id = session_id and s.owner = auth.uid()))
  with check (exists (select 1 from public.sessions s where s.id = session_id and s.owner = auth.uid()));
create policy answers_owner on public.answers for all to authenticated
  using (exists (select 1 from public.sessions s where s.id = session_id and s.owner = auth.uid()))
  with check (exists (select 1 from public.sessions s where s.id = session_id and s.owner = auth.uid()));

grant usage on schema public to anon, authenticated;
grant select on public.live to anon, authenticated;
grant select, insert, update, delete on public.lessons, public.questions, public.sessions,
  public.live, public.session_keys, public.players, public.answers to authenticated;

-- ---------- Grading helpers (mirrored exactly in js/grading.js) -----------
create or replace function public.cp_norm(t text) returns text
language sql immutable as $$
  select btrim(regexp_replace(
           btrim(regexp_replace(translate(lower(coalesce(t,'')), '’‘“”', '''''""'), '\s+', ' ', 'g')),
           '[.!?,;:]+$', ''))
$$;

create or replace function public.cp_grade(k jsonb, a jsonb) returns boolean
language plpgsql immutable as $$
declare m text := k->>'mode';
begin
  if a is null or a->'value' is null or a->'value' = 'null'::jsonb then return false; end if;
  if m = 'choice' then
    return (a->>'value') = (k->>'value');
  elsif m = 'text' then
    return exists (select 1 from jsonb_array_elements_text(k->'accept') x
                   where public.cp_norm(x) = public.cp_norm(a->>'value'));
  elsif m = 'seq' then
    return (a->'value') = (k->'value');
  end if;
  return false;
end $$;

-- ---------- Teacher functions ---------------------------------------------
create or replace function public.create_session(p_lesson uuid, p_title text, p_questions jsonb,
                                                 p_settings jsonb, p_state jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_code text; v_id uuid; i int; alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  if p_lesson is not null and not exists (select 1 from lessons where id = p_lesson and owner = auth.uid()) then
    raise exception 'NOT_OWNER';
  end if;
  loop
    v_code := '';
    for i in 1..6 loop
      v_code := v_code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from sessions where code = v_code);
  end loop;
  insert into sessions(owner, lesson_id, title, code, settings, questions)
    values (auth.uid(), p_lesson, coalesce(p_title,'Revision session'), v_code, coalesce(p_settings,'{}'), p_questions)
    returning id into v_id;
  insert into session_keys(session_id, q_index, key, points)
    select v_id, (ord - 1)::int, q->'answer', coalesce((q->>'points')::int, 100)
    from jsonb_array_elements(p_questions) with ordinality as t(q, ord);
  insert into live(session_id, code, state)
    values (v_id, v_code, coalesce(p_state,'{}') || jsonb_build_object('serverNow', now(), 'rev', 1));
  return jsonb_build_object('session_id', v_id, 'code', v_code);
end $$;

-- Update the public state. Timer instants are stamped with SERVER time.
create or replace function public.live_set(p_session uuid, p_state jsonb, p_mark_open boolean default false,
                                           p_timer_seconds int default null, p_extend_seconds int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s jsonb := p_state; t jsonb; cur jsonb; dl timestamptz;
begin
  if not exists (select 1 from sessions where id = p_session and owner = auth.uid()) then
    raise exception 'NOT_OWNER';
  end if;
  select state into cur from live where session_id = p_session for update;
  t := coalesce(s->'timer', '{}'::jsonb);
  if p_mark_open then
    t := t || jsonb_build_object('openedAt', now());
  end if;
  if p_timer_seconds is not null then
    t := t || jsonb_build_object('deadline', now() + make_interval(secs => p_timer_seconds));
  end if;
  if p_extend_seconds is not null then
    dl := coalesce((t->>'deadline')::timestamptz, now());
    t := t || jsonb_build_object('deadline', greatest(dl, now()) + make_interval(secs => p_extend_seconds));
  end if;
  s := jsonb_set(s, '{timer}', t)
       || jsonb_build_object('serverNow', now(), 'rev', coalesce((cur->>'rev')::int, 0) + 1);
  update live set state = s, updated_at = now() where session_id = p_session;
  return s;
end $$;

create or replace function public.reset_question(p_session uuid, p_q int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from sessions where id = p_session and owner = auth.uid()) then
    raise exception 'NOT_OWNER';
  end if;
  update players p set score = greatest(0, p.score - a.points)
    from answers a where a.player_id = p.id and a.session_id = p_session and a.q_index = p_q;
  delete from answers where session_id = p_session and q_index = p_q;
end $$;

create or replace function public.reset_game(p_session uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from sessions where id = p_session and owner = auth.uid()) then
    raise exception 'NOT_OWNER';
  end if;
  delete from answers where session_id = p_session;
  update players set score = 0 where session_id = p_session;
end $$;

-- ---------- Student functions (no account needed) -------------------------
create or replace function public.join_session(p_code text, p_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l live; nm text; pid uuid; tok uuid; st jsonb;
begin
  select * into l from live where code = upper(btrim(coalesce(p_code,'')));
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  st := l.state;
  if st->>'status' = 'ended' then raise exception 'SESSION_ENDED'; end if;
  if coalesce((st->>'locked')::boolean, false) then raise exception 'SESSION_LOCKED'; end if;
  if coalesce(st->>'status','lobby') <> 'lobby' and not coalesce((st->>'allowLateJoin')::boolean, true) then
    raise exception 'LATE_JOIN_CLOSED';
  end if;
  nm := btrim(regexp_replace(coalesce(p_name,''), '\s+', ' ', 'g'));
  if length(nm) < 1 or length(nm) > 24 then raise exception 'BAD_NAME'; end if;
  if (select count(*) from players where session_id = l.session_id) >= 150 then
    raise exception 'SESSION_FULL';
  end if;
  begin
    insert into players(session_id, name, name_key) values (l.session_id, nm, lower(nm))
      returning id, token into pid, tok;
  exception when unique_violation then
    raise exception 'NAME_TAKEN';
  end;
  return jsonb_build_object('player_id', pid, 'token', tok, 'session_id', l.session_id, 'name', nm, 'code', l.code);
end $$;

create or replace function public.submit_answer(p_token uuid, p_q int, p_answer jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p players; st jsonb; k session_keys; ok boolean; pts int := 0;
        dl timestamptz; opened timestamptz; v_ms int; timed boolean;
begin
  select * into p from players where token = p_token;
  if not found or p.removed then raise exception 'NOT_IN_SESSION'; end if;
  select state into st from live where session_id = p.session_id;
  if st->>'status' <> 'running' or coalesce((st->>'paused')::boolean, false) then
    raise exception 'NOT_ACCEPTING';
  end if;
  if st->>'phase' <> 'open' or (st->>'qIndex')::int <> p_q then
    raise exception 'QUESTION_CLOSED';
  end if;
  timed  := coalesce((st->'timer'->>'enabled')::boolean, false);
  dl     := (st->'timer'->>'deadline')::timestamptz;
  opened := (st->'timer'->>'openedAt')::timestamptz;
  if timed and dl is not null and now() > dl + interval '2 seconds' then
    raise exception 'TIME_UP';
  end if;
  select * into k from session_keys where session_id = p.session_id and q_index = p_q;
  if not found then raise exception 'NO_KEY'; end if;
  ok := public.cp_grade(k.key, p_answer);
  v_ms := greatest(0, (extract(epoch from (now() - coalesce(opened, now()))) * 1000)::int);
  if ok then
    pts := k.points;
    if timed and dl is not null and opened is not null and dl > opened then
      pts := pts + greatest(0, least(50, round(50 * extract(epoch from (dl - now()))
                                                / extract(epoch from (dl - opened)))::int));
    end if;
  end if;
  begin
    insert into answers(session_id, player_id, q_index, answer, correct, points, ms)
      values (p.session_id, p.id, p_q, p_answer, ok, pts, v_ms);
  exception when unique_violation then
    raise exception 'ALREADY_ANSWERED';
  end;
  update players set score = score + pts where id = p.id;
  return jsonb_build_object('ok', true);
end $$;

-- What a student may know about themself right now.
create or replace function public.my_status(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p players; st jsonb; a answers; q int; revealed boolean; showScores boolean; r int; n int;
begin
  select * into p from players where token = p_token;
  if not found then return jsonb_build_object('found', false); end if;
  select state into st from live where session_id = p.session_id;
  q := coalesce((st->>'qIndex')::int, -1);
  revealed := st->>'phase' = 'revealed';
  showScores := coalesce((st->>'showScores')::boolean, true) or st->>'status' = 'ended';
  select * into a from answers where player_id = p.id and q_index = q;
  select count(*) + 1 into r from players where session_id = p.session_id and not removed and score > p.score;
  select count(*) into n from players where session_id = p.session_id and not removed;
  return jsonb_build_object(
    'found', true, 'removed', p.removed, 'name', p.name, 'team', p.team,
    'qIndex', q, 'answered', a.id is not null,
    'correct', case when revealed and a.id is not null then a.correct end,
    'points',  case when revealed and a.id is not null then a.points end,
    'score',   case when showScores then p.score end,
    'rank',    case when showScores then r end,
    'players', n);
end $$;

revoke execute on function public.create_session(uuid,text,jsonb,jsonb,jsonb) from public, anon;
revoke execute on function public.live_set(uuid,jsonb,boolean,int,int) from public, anon;
revoke execute on function public.reset_question(uuid,int) from public, anon;
revoke execute on function public.reset_game(uuid) from public, anon;
grant execute on function public.create_session(uuid,text,jsonb,jsonb,jsonb) to authenticated;
grant execute on function public.live_set(uuid,jsonb,boolean,int,int) to authenticated;
grant execute on function public.reset_question(uuid,int) to authenticated;
grant execute on function public.reset_game(uuid) to authenticated;
grant execute on function public.join_session(text,text) to anon, authenticated;
grant execute on function public.submit_answer(uuid,int,jsonb) to anon, authenticated;
grant execute on function public.my_status(uuid) to anon, authenticated;

-- ---------- Real-time: broadcast changes of these tables -------------------
alter publication supabase_realtime add table public.live, public.players, public.answers;

-- ---------- File storage for original uploaded worksheets ------------------
insert into storage.buckets (id, name, public) values ('lesson-files', 'lesson-files', false)
  on conflict (id) do nothing;
create policy "teacher files read"   on storage.objects for select to authenticated
  using (bucket_id = 'lesson-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "teacher files write"  on storage.objects for insert to authenticated
  with check (bucket_id = 'lesson-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "teacher files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'lesson-files' and (storage.foldername(name))[1] = auth.uid()::text);
