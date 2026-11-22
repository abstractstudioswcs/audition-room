-- Batch 1: age question with a parent path for under-13s, contact info and
-- consent, private links performers use to follow the queue and change or
-- remove their check-in, and custom questions per production.

-- ---------- auditioners: age, contact, consent, answers ----------

alter table public.auditioners
  add column if not exists age_band text not null default 'adult' check (age_band in ('adult', 'teen', 'child')),
  add column if not exists email text not null default '' check (length(email) <= 200),
  add column if not exists phone text not null default '' check (length(phone) <= 40),
  add column if not exists guardian_name text not null default '' check (length(guardian_name) <= 120),
  add column if not exists guardian_email text not null default '' check (length(guardian_email) <= 200),
  add column if not exists guardian_phone text not null default '' check (length(guardian_phone) <= 40),
  add column if not exists consent_keep boolean not null default false,
  add column if not exists consent_contact boolean not null default false,
  -- Under-13s: 'waiting' until a parent finishes the check-in from the emailed link.
  add column if not exists parent_status text not null default 'none' check (parent_status in ('none', 'waiting', 'confirmed')),
  add column if not exists parent_confirmed_at timestamptz,
  add column if not exists answers jsonb not null default '{}'::jsonb,
  -- Set only for under-13s: the daily cleanup deletes the check-in after this.
  add column if not exists keep_until timestamptz;

-- A child waiting for a parent has no song or music yet.
alter table public.auditioners drop constraint if exists auditioners_song_check;
alter table public.auditioners add constraint auditioners_song_check check (length(song) <= 160);
alter table public.auditioners drop constraint if exists auditioners_music_type_check;
alter table public.auditioners add constraint auditioners_music_type_check
  check (music_type in ('sheet', 'track', 'link', 'phone', 'pending'));

create index if not exists auditioners_keep_until on public.auditioners (keep_until) where keep_until is not null;

-- ---------- custom questions ----------

-- [{ id, label, type: text|yesno|choice, options: [..], required }]
alter table public.productions
  add column if not exists questions jsonb not null default '[]'::jsonb;
alter table public.productions drop constraint if exists productions_questions_check;
alter table public.productions add constraint productions_questions_check
  check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) <= 20);

-- Keeps only answers to this production's questions, trimmed, with yes/no and
-- choice answers limited to their allowed values.
create or replace function public.clean_answers(qs jsonb, raw jsonb)
returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_object_agg(q ->> 'id', left(trim(raw ->> (q ->> 'id')), 500)), '{}'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(qs) = 'array' then qs else '[]'::jsonb end) q
  where jsonb_typeof(raw) = 'object'
    and coalesce(q ->> 'id', '') <> ''
    and coalesce(trim(raw ->> (q ->> 'id')), '') <> ''
    and (coalesce(q ->> 'type', 'text') <> 'yesno' or raw ->> (q ->> 'id') in ('yes', 'no'))
    and (coalesce(q ->> 'type', 'text') <> 'choice' or coalesce(q -> 'options', '[]'::jsonb) ? (raw ->> (q ->> 'id')));
$$;

-- ---------- private links ----------

-- Only hashes are stored. 'edit' links can change or remove a check-in;
-- 'status' links only show the queue (given to a child's device).
create table if not exists public.checkin_tokens (
  token_hash text primary key,
  auditioner_id uuid not null references public.auditioners (id) on delete cascade,
  kind text not null check (kind in ('edit', 'status')),
  link_sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists checkin_tokens_auditioner on public.checkin_tokens (auditioner_id);
-- No policies: only the functions below and the server can read it.
alter table public.checkin_tokens enable row level security;
revoke all on public.checkin_tokens from anon, authenticated;

create or replace function public.token_hash(t text)
returns text language sql immutable set search_path = public as $$
  select encode(sha256(convert_to(coalesce(t, ''), 'UTF8')), 'hex');
$$;

create or replace function public.issue_token(aid uuid, k text)
returns text language plpgsql security definer set search_path = public as $$
declare t text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  insert into checkin_tokens (token_hash, auditioner_id, kind) values (token_hash(t), aid, k);
  return t;
end $$;

-- ---------- shared check-in rules ----------

create or replace function public.valid_email(e text)
returns boolean language sql immutable as $$
  select coalesce(e, '') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$';
$$;

-- Writes everything a performer (or parent) fills in onto one check-in.
-- Called only from the security-definer functions below.
create or replace function public.apply_checkin_entry(aid uuid, entry jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  a auditioners%rowtype;
  s sessions%rowtype;
  f jsonb;
  chars uuid[];
  qs jsonb;
  headshot text := coalesce(entry ->> 'headshot_path', '');
  tempo_text text := coalesce(entry ->> 'tempo', '');
  mail text := lower(left(coalesce(trim(entry ->> 'email'), ''), 200));
  g_name text := left(coalesce(trim(entry ->> 'guardian_name'), ''), 120);
  g_mail text := lower(left(coalesce(trim(entry ->> 'guardian_email'), ''), 200));
  g_phone text := left(coalesce(trim(entry ->> 'guardian_phone'), ''), 40);
begin
  select * into a from auditioners where id = aid;
  select * into s from sessions where id = a.session_id;

  if coalesce(trim(entry ->> 'song'), '') = '' then raise exception 'Add a song title'; end if;
  if coalesce(entry ->> 'music_type', '') not in ('sheet', 'track', 'link', 'phone') then
    raise exception 'Pick how you''re bringing your music';
  end if;
  if mail <> '' and not valid_email(mail) then raise exception 'Check the email address'; end if;
  if g_mail <> '' and not valid_email(g_mail) then raise exception 'Check the parent or guardian email'; end if;
  if a.age_band in ('teen', 'child') and (g_name = '' or (g_mail = '' and g_phone = '')) then
    raise exception 'Add a parent or guardian with an email or phone number';
  end if;

  for f in select * from jsonb_array_elements(coalesce(entry -> 'files', '[]'::jsonb)) loop
    if position(s.id::text || '/' in coalesce(f ->> 'path', '')) <> 1 then
      raise exception 'Upload doesn''t belong to this session';
    end if;
  end loop;
  if headshot <> '' and position(s.id::text || '/' in headshot) <> 1 then
    raise exception 'Upload doesn''t belong to this session';
  end if;

  select coalesce(array_agg(c.id), '{}') into chars
  from characters c
  where c.production_id = s.production_id
    and c.id::text in (select jsonb_array_elements_text(coalesce(entry -> 'character_ids', '[]'::jsonb)));
  select questions into qs from productions where id = s.production_id;

  update auditioners set
    song = left(trim(entry ->> 'song'), 160),
    show = left(coalesce(trim(entry ->> 'show'), ''), 160),
    music_type = entry ->> 'music_type',
    files = coalesce(entry -> 'files', '[]'::jsonb),
    track_link = left(coalesce(trim(entry ->> 'track_link'), ''), 500),
    cut_start = left(coalesce(trim(entry ->> 'cut_start'), ''), 40),
    cut_end = left(coalesce(trim(entry ->> 'cut_end'), ''), 40),
    song_key = left(coalesce(trim(entry ->> 'song_key'), ''), 40),
    first_note = left(coalesce(trim(entry ->> 'first_note'), ''), 12),
    -- Tempo is optional and never blocks a check-in: anything unusable is dropped.
    tempo = case when tempo_text ~ '^\d{2,3}$' and tempo_text::integer between 30 and 300 then tempo_text::integer end,
    note = left(coalesce(trim(entry ->> 'note'), ''), 500),
    character_ids = chars,
    headshot_path = headshot,
    conflicts = clean_conflicts(entry -> 'conflicts'),
    conflict_notes = left(coalesce(trim(entry ->> 'conflict_notes'), ''), 1000),
    no_conflicts = coalesce((entry ->> 'no_conflicts')::boolean, false),
    -- Under-13s: only the parent's contact details are kept.
    email = case when a.age_band = 'child' then '' else mail end,
    phone = case when a.age_band = 'child' then '' else left(coalesce(trim(entry ->> 'phone'), ''), 40) end,
    guardian_name = case when a.age_band = 'adult' then '' else g_name end,
    guardian_email = case when a.age_band = 'adult' then '' else g_mail end,
    guardian_phone = case when a.age_band = 'adult' then '' else g_phone end,
    consent_keep = coalesce((entry ->> 'consent_keep')::boolean, false),
    consent_contact = coalesce((entry ->> 'consent_contact')::boolean, false),
    answers = clean_answers(qs, entry -> 'answers')
  where id = aid;
end $$;

-- ---------- performer check-in (13 and older) ----------

drop function if exists public.check_in(text, jsonb);

create function public.check_in(code text, entry jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s sessions%rowtype;
  next_slot integer;
  existing integer;
  aid uuid;
  band text := coalesce(entry ->> 'age_band', 'adult');
  clean_name text := left(regexp_replace(trim(coalesce(entry ->> 'name', '')), '\s+', ' ', 'g'), 80);
begin
  -- Locking the session row makes check-ins for one session happen one at a time.
  select * into s from sessions where checkin_code = lower(trim(code)) for update;
  if not found then raise exception 'That check-in link isn''t valid'; end if;
  if not s.checkin_open then raise exception 'Check-in for this session is closed'; end if;
  if band = 'child' then raise exception 'Under 13 needs a parent to finish check-in'; end if;
  if band not in ('adult', 'teen') then raise exception 'Answer the age question'; end if;
  if clean_name = '' then raise exception 'Add your name'; end if;

  select slot into existing from auditioners
  where session_id = s.id and name_key(name) = name_key(clean_name)
  limit 1;
  if existing is not null then
    raise exception 'Already checked in as number %', existing;
  end if;

  select coalesce(max(slot), 0) + 1 into next_slot from auditioners where session_id = s.id;
  insert into auditioners (session_id, slot, name, song, music_type, age_band)
  values (s.id, next_slot, clean_name, '', 'pending', band)
  returning id into aid;
  perform apply_checkin_entry(aid, entry);

  return jsonb_build_object('slot', next_slot, 'token', issue_token(aid, 'edit'));
end $$;

-- ---------- under 13: a parent finishes check-in ----------

-- Called by the server, which emails the parent link. Returns both links;
-- the child's device only ever gets the status link.
create or replace function public.start_child_checkin(code text, first_name text, parent_email text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s sessions%rowtype;
  next_slot integer;
  existing integer;
  aid uuid;
  clean_name text := left(regexp_replace(trim(coalesce(first_name, '')), '\s+', ' ', 'g'), 40);
  mail text := lower(trim(coalesce(parent_email, '')));
begin
  select * into s from sessions where checkin_code = lower(trim(code)) for update;
  if not found then raise exception 'That check-in link isn''t valid'; end if;
  if not s.checkin_open then raise exception 'Check-in for this session is closed'; end if;
  if clean_name = '' then raise exception 'Add your first name'; end if;
  if not valid_email(mail) or length(mail) > 200 then raise exception 'Check the parent or guardian email'; end if;

  select slot into existing from auditioners
  where session_id = s.id and name_key(name) = name_key(clean_name)
  limit 1;
  if existing is not null then
    raise exception 'Already checked in as number %', existing;
  end if;

  select coalesce(max(slot), 0) + 1 into next_slot from auditioners where session_id = s.id;
  insert into auditioners (session_id, slot, name, song, music_type, age_band, guardian_email, parent_status, keep_until)
  values (s.id, next_slot, clean_name, '', 'pending', 'child', mail, 'waiting', now() + interval '7 days')
  returning id into aid;

  return jsonb_build_object(
    'slot', next_slot,
    'name', clean_name,
    'parent_token', issue_token(aid, 'edit'),
    'status_token', issue_token(aid, 'status'),
    'production', (select p.title from productions p where p.id = s.production_id),
    'theatre', (select t.name from productions p join theatres t on t.id = p.theatre_id where p.id = s.production_id)
  );
end $$;

-- ---------- what performers see at check-in ----------

create or replace function public.checkin_info(code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'session_id', se.id,
    'session', se.name,
    'code', se.checkin_code,
    'open', se.checkin_open,
    'production', p.title,
    'theatre', t.name,
    'rehearsal_info', p.rehearsal_info,
    'questions', p.questions,
    'characters', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.sort, c.created_at)
      from characters c where c.production_id = p.id
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'date', e.date, 'start_time', e.start_time, 'end_time', e.end_time,
        'kind', e.kind, 'title', e.title, 'notes', e.notes
      ) order by e.date, e.start_time)
      from rehearsal_events e where e.production_id = p.id
    ), '[]'::jsonb)
  )
  from sessions se
  join productions p on p.id = se.production_id
  join theatres t on t.id = p.theatre_id
  where se.checkin_code = lower(trim(code));
$$;

-- ---------- a performer's private page ----------

-- Place in line, and (for edit links) their own check-in so they can change it.
create or replace function public.my_checkin(token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  t checkin_tokens%rowtype;
  a auditioners%rowtype;
  s sessions%rowtype;
  cur auditioners%rowtype;
  ahead integer;
begin
  select * into t from checkin_tokens where token_hash = token_hash(token);
  if not found then return null; end if;
  select * into a from auditioners where id = t.auditioner_id;
  select * into s from sessions where id = a.session_id;
  select * into cur from auditioners where id = s.current_auditioner_id and status <> 'done';

  -- Same order the accompanist calls: by number, skipping whoever is singing,
  -- anyone done, and children still waiting for a parent.
  select count(*) into ahead from auditioners x
  where x.session_id = s.id and x.status <> 'done' and x.slot < a.slot
    and x.id is distinct from cur.id and x.parent_status <> 'waiting';

  return jsonb_build_object(
    'can_edit', t.kind = 'edit',
    'slot', a.slot,
    'name', a.name,
    'age_band', a.age_band,
    'status', case when a.id = cur.id then 'singing' when a.status = 'done' then 'done' else 'waiting' end,
    'parent_status', a.parent_status,
    'now_slot', cur.slot,
    'ahead', ahead,
    'info', checkin_info(s.checkin_code),
    'entry', case when t.kind = 'edit' then to_jsonb(a) - 'keep_until' - 'session_id' end
  );
end $$;

-- Change a check-in from an edit link. Also how a parent finishes an under-13
-- check-in. Returns the file paths before and after so the server can delete
-- files that were replaced.
create or replace function public.update_my_checkin(token text, entry jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t checkin_tokens%rowtype;
  a auditioners%rowtype;
  b auditioners%rowtype;
  first_confirm boolean := false;
begin
  select * into t from checkin_tokens where token_hash = token_hash(token) and kind = 'edit';
  if not found then raise exception 'That link isn''t valid anymore'; end if;
  select * into a from auditioners where id = t.auditioner_id for update;

  perform apply_checkin_entry(a.id, entry);

  if a.age_band = 'child' then
    first_confirm := a.parent_status = 'waiting';
    update auditioners set
      parent_status = 'confirmed',
      parent_confirmed_at = coalesce(parent_confirmed_at, now()),
      -- Under-13 check-ins are kept for 90 days, or a year if the parent asks to keep them on file.
      keep_until = now() + case when consent_keep then interval '365 days' else interval '90 days' end
    where id = a.id;
  end if;

  select * into b from auditioners where id = a.id;
  return jsonb_build_object(
    'first_confirm', first_confirm,
    'slot', b.slot,
    'name', b.name,
    'age_band', b.age_band,
    'guardian_email', b.guardian_email,
    'old_paths', (select coalesce(jsonb_agg(f ->> 'path'), '[]'::jsonb) from jsonb_array_elements(a.files) f) || to_jsonb(array_remove(array[a.headshot_path], '')),
    'new_paths', (select coalesce(jsonb_agg(f ->> 'path'), '[]'::jsonb) from jsonb_array_elements(b.files) f) || to_jsonb(array_remove(array[b.headshot_path], ''))
  );
end $$;

-- Remove a check-in from an edit link. Returns file paths for the server to delete.
create or replace function public.remove_my_checkin(token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t checkin_tokens%rowtype;
  a auditioners%rowtype;
begin
  select * into t from checkin_tokens where token_hash = token_hash(token) and kind = 'edit';
  if not found then raise exception 'That link isn''t valid anymore'; end if;
  select * into a from auditioners where id = t.auditioner_id;
  delete from auditioners where id = a.id;
  return (select coalesce(jsonb_agg(f ->> 'path'), '[]'::jsonb) from jsonb_array_elements(a.files) f)
    || to_jsonb(array_remove(array[a.headshot_path], ''));
end $$;

-- ---------- who can call what ----------

-- Supabase grants every new function to anon and authenticated by default,
-- so internal functions are revoked by name.
revoke all on function public.issue_token(uuid, text) from public, anon, authenticated;
revoke all on function public.apply_checkin_entry(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.start_child_checkin(text, text, text) from public, anon, authenticated;
revoke all on function public.update_my_checkin(text, jsonb) from public, anon, authenticated;
revoke all on function public.remove_my_checkin(text) from public, anon, authenticated;
revoke all on function public.check_in(text, jsonb) from public;
revoke all on function public.checkin_info(text) from public;
revoke all on function public.my_checkin(text) from public;

grant execute on function public.check_in(text, jsonb) to anon, authenticated;
grant execute on function public.checkin_info(text) to anon, authenticated;
grant execute on function public.my_checkin(text) to anon, authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.start_child_checkin(text, text, text) to service_role;
    grant execute on function public.update_my_checkin(text, jsonb) to service_role;
    grant execute on function public.remove_my_checkin(text) to service_role;
    grant all on public.checkin_tokens to service_role;
  end if;
end $$;
