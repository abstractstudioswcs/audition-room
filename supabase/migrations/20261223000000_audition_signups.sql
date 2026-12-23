-- Sign up ahead: one link per production where performers pick the audition
-- days they're coming (and a time slot, if the theatre uses them) and the parts
-- they're interested in. On the day, their private link checks them in.

-- ---------- audition days ----------

alter table public.sessions
  add column if not exists date date,
  add column if not exists start_time text not null default '' check (start_time = '' or start_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  add column if not exists end_time text not null default '' check (end_time = '' or end_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  add column if not exists location text not null default '' check (length(location) <= 200);

-- Optional time slots within an audition day.
create table if not exists public.audition_slots (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  start_time text not null check (start_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  end_time text not null default '' check (end_time = '' or end_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  created_at timestamptz not null default now(),
  unique (session_id, start_time)
);
alter table public.audition_slots enable row level security;
drop policy if exists audition_slots_all on public.audition_slots;
create policy audition_slots_all on public.audition_slots for all to authenticated
  using (is_member(session_theatre(session_id))) with check (is_member(session_theatre(session_id)));

-- ---------- the sign-up link ----------

alter table public.productions
  add column if not exists signup_code text unique default lower(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  add column if not exists signup_open boolean not null default false,
  add column if not exists signup_note text not null default '' check (length(signup_note) <= 1000);

-- ---------- sign-ups ----------

create table if not exists public.signups (
  id uuid primary key default gen_random_uuid(),
  production_id uuid not null references public.productions (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  age_band text not null default 'adult' check (age_band in ('adult', 'teen', 'child')),
  email text not null default '' check (length(email) <= 200),
  phone text not null default '' check (length(phone) <= 40),
  guardian_name text not null default '' check (length(guardian_name) <= 120),
  guardian_email text not null default '' check (length(guardian_email) <= 200),
  guardian_phone text not null default '' check (length(guardian_phone) <= 40),
  consent_keep boolean not null default false,
  consent_contact boolean not null default false,
  parent_status text not null default 'none' check (parent_status in ('none', 'waiting', 'confirmed')),
  parent_confirmed_at timestamptz,
  character_ids uuid[] not null default '{}',
  answers jsonb not null default '{}'::jsonb,
  conflicts jsonb not null default '[]'::jsonb,
  conflict_notes text not null default '' check (length(conflict_notes) <= 1000),
  no_conflicts boolean not null default false,
  note text not null default '' check (length(note) <= 500),
  keep_until timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists signups_production on public.signups (production_id);

-- The days each person plans to come. auditioner_id is set when they check in that day.
create table if not exists public.signup_days (
  signup_id uuid not null references public.signups (id) on delete cascade,
  session_id uuid not null references public.sessions (id) on delete cascade,
  slot_id uuid references public.audition_slots (id) on delete set null,
  auditioner_id uuid references public.auditioners (id) on delete set null,
  reminded_at timestamptz,
  primary key (signup_id, session_id)
);
create index if not exists signup_days_session on public.signup_days (session_id);

create table if not exists public.signup_tokens (
  token_hash text primary key,
  signup_id uuid not null references public.signups (id) on delete cascade,
  kind text not null check (kind in ('edit', 'status')),
  link_sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists signup_tokens_signup on public.signup_tokens (signup_id);
alter table public.signup_tokens enable row level security;
revoke all on public.signup_tokens from anon, authenticated;

create or replace function public.signup_theatre(s uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select p.theatre_id from signups su join productions p on p.id = su.production_id where su.id = s;
$$;

alter table public.signups enable row level security;
drop policy if exists signups_team on public.signups;
create policy signups_team on public.signups for all to authenticated
  using (is_member(production_theatre(production_id))) with check (is_member(production_theatre(production_id)));
alter table public.signup_days enable row level security;
drop policy if exists signup_days_team on public.signup_days;
create policy signup_days_team on public.signup_days for all to authenticated
  using (is_member(signup_theatre(signup_id))) with check (is_member(signup_theatre(signup_id)));

do $$ begin
  alter publication supabase_realtime add table public.signups;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.signup_days;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.audition_slots;
exception when duplicate_object then null; end $$;

create or replace function public.issue_signup_token(sid uuid, k text)
returns text language plpgsql security definer set search_path = public as $$
declare t text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  insert into signup_tokens (token_hash, signup_id, kind) values (token_hash(t), sid, k);
  return t;
end $$;

-- ---------- what the sign-up page shows ----------

create or replace function public.audition_days(pid uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', se.id, 'name', se.name, 'date', se.date, 'start_time', se.start_time, 'end_time', se.end_time,
    'location', se.location, 'checkin_open', se.checkin_open,
    'slots', coalesce((
      select jsonb_agg(jsonb_build_object('id', sl.id, 'start_time', sl.start_time, 'end_time', sl.end_time) order by sl.start_time)
      from audition_slots sl where sl.session_id = se.id
    ), '[]'::jsonb)
  ) order by se.date nulls last, se.start_time, se.created_at), '[]'::jsonb)
  from sessions se where se.production_id = pid;
$$;

create or replace function public.signup_info(code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'production_id', p.id,
    'code', p.signup_code,
    'open', p.signup_open,
    'production', p.title,
    'theatre', t.name,
    'note', p.signup_note,
    'rehearsal_info', p.rehearsal_info,
    'questions', p.questions,
    'days', audition_days(p.id),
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
  from productions p join theatres t on t.id = p.theatre_id
  where p.signup_code = lower(trim(code));
$$;

-- ---------- shared sign-up rules ----------

create or replace function public.apply_signup_entry(sid uuid, entry jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  su signups%rowtype;
  d jsonb;
  chars uuid[];
  qs jsonb;
  picked uuid[] := '{}';
  sess uuid;
  slot uuid;
  mail text := lower(left(coalesce(trim(entry ->> 'email'), ''), 200));
  g_name text := left(coalesce(trim(entry ->> 'guardian_name'), ''), 120);
  g_mail text := lower(left(coalesce(trim(entry ->> 'guardian_email'), ''), 200));
  g_phone text := left(coalesce(trim(entry ->> 'guardian_phone'), ''), 40);
begin
  select * into su from signups where id = sid;

  if mail <> '' and not valid_email(mail) then raise exception 'Check the email address'; end if;
  if g_mail <> '' and not valid_email(g_mail) then raise exception 'Check the parent or guardian email'; end if;
  if su.age_band in ('teen', 'child') and (g_name = '' or (g_mail = '' and g_phone = '')) then
    raise exception 'Add a parent or guardian with an email or phone number';
  end if;
  if jsonb_typeof(entry -> 'days') <> 'array' or jsonb_array_length(entry -> 'days') = 0 then
    raise exception 'Pick at least one audition day';
  end if;

  for d in select * from jsonb_array_elements(entry -> 'days') loop
    sess := nullif(d ->> 'session_id', '')::uuid;
    slot := nullif(d ->> 'slot_id', '')::uuid;
    if not exists (select 1 from sessions where id = sess and production_id = su.production_id) then
      raise exception 'That audition day isn''t part of this show';
    end if;
    if slot is not null and not exists (select 1 from audition_slots where id = slot and session_id = sess) then
      raise exception 'That time slot isn''t part of this day';
    end if;
    picked := picked || sess;
    insert into signup_days (signup_id, session_id, slot_id) values (sid, sess, slot)
    on conflict (signup_id, session_id) do update set slot_id = excluded.slot_id;
  end loop;
  -- Days they've un-ticked go away, unless they already checked in that day.
  delete from signup_days where signup_id = sid and auditioner_id is null and not (session_id = any (picked));

  select coalesce(array_agg(c.id), '{}') into chars
  from characters c
  where c.production_id = su.production_id
    and c.id::text in (select jsonb_array_elements_text(coalesce(entry -> 'character_ids', '[]'::jsonb)));
  select questions into qs from productions where id = su.production_id;

  update signups set
    email = case when su.age_band = 'child' then '' else mail end,
    phone = case when su.age_band = 'child' then '' else left(coalesce(trim(entry ->> 'phone'), ''), 40) end,
    guardian_name = case when su.age_band = 'adult' then '' else g_name end,
    guardian_email = case when su.age_band = 'adult' then '' else g_mail end,
    guardian_phone = case when su.age_band = 'adult' then '' else g_phone end,
    consent_keep = coalesce((entry ->> 'consent_keep')::boolean, false),
    consent_contact = coalesce((entry ->> 'consent_contact')::boolean, false),
    character_ids = chars,
    answers = clean_answers(qs, entry -> 'answers'),
    conflicts = clean_conflicts(entry -> 'conflicts'),
    conflict_notes = left(coalesce(trim(entry ->> 'conflict_notes'), ''), 1000),
    no_conflicts = coalesce((entry ->> 'no_conflicts')::boolean, false),
    note = left(coalesce(trim(entry ->> 'note'), ''), 500)
  where id = sid;
end $$;

-- ---------- sign up (13 and older) ----------

create or replace function public.sign_up(code text, entry jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p productions%rowtype;
  sid uuid;
  band text := coalesce(entry ->> 'age_band', 'adult');
  clean_name text := left(regexp_replace(trim(coalesce(entry ->> 'name', '')), '\s+', ' ', 'g'), 80);
begin
  select * into p from productions where signup_code = lower(trim(code)) for update;
  if not found then raise exception 'That sign-up link isn''t valid'; end if;
  if not p.signup_open then raise exception 'Sign-up for these auditions is closed'; end if;
  if band = 'child' then raise exception 'Under 13 needs a parent to finish signing up'; end if;
  if band not in ('adult', 'teen') then raise exception 'Answer the age question'; end if;
  if clean_name = '' then raise exception 'Add your name'; end if;
  if exists (select 1 from signups where production_id = p.id and name_key(name) = name_key(clean_name)) then
    raise exception 'Already signed up';
  end if;

  insert into signups (production_id, name, age_band) values (p.id, clean_name, band) returning id into sid;
  perform apply_signup_entry(sid, entry);
  return jsonb_build_object('token', issue_signup_token(sid, 'edit'));
end $$;

-- Under 13, step one. Called by the server, which emails the parent.
create or replace function public.start_child_signup(code text, first_name text, parent_email text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p productions%rowtype;
  sid uuid;
  clean_name text := left(regexp_replace(trim(coalesce(first_name, '')), '\s+', ' ', 'g'), 40);
  mail text := lower(trim(coalesce(parent_email, '')));
begin
  select * into p from productions where signup_code = lower(trim(code)) for update;
  if not found then raise exception 'That sign-up link isn''t valid'; end if;
  if not p.signup_open then raise exception 'Sign-up for these auditions is closed'; end if;
  if clean_name = '' then raise exception 'Add your first name'; end if;
  if not valid_email(mail) or length(mail) > 200 then raise exception 'Check the parent or guardian email'; end if;
  if exists (select 1 from signups where production_id = p.id and name_key(name) = name_key(clean_name)) then
    raise exception 'Already signed up';
  end if;

  insert into signups (production_id, name, age_band, guardian_email, parent_status, keep_until)
  values (p.id, clean_name, 'child', mail, 'waiting', now() + interval '7 days')
  returning id into sid;

  return jsonb_build_object(
    'name', clean_name,
    'parent_token', issue_signup_token(sid, 'edit'),
    'status_token', issue_signup_token(sid, 'status'),
    'production', p.title,
    'theatre', (select t.name from theatres t where t.id = p.theatre_id)
  );
end $$;

-- ---------- a performer's sign-up page ----------

create or replace function public.my_signup(token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  t signup_tokens%rowtype;
  su signups%rowtype;
begin
  select * into t from signup_tokens where token_hash = token_hash(token);
  if not found then return null; end if;
  select * into su from signups where id = t.signup_id;
  return jsonb_build_object(
    'can_edit', t.kind = 'edit',
    'name', su.name,
    'age_band', su.age_band,
    'parent_status', su.parent_status,
    'info', signup_info((select signup_code from productions where id = su.production_id)),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object(
        'session_id', sd.session_id,
        'slot_id', sd.slot_id,
        'checked_in_slot', a.slot,
        -- The check-in code is only shared while that day's check-in is open.
        'checkin_code', case when se.checkin_open and a.id is null then se.checkin_code end
      ))
      from signup_days sd
      join sessions se on se.id = sd.session_id
      left join auditioners a on a.id = sd.auditioner_id
      where sd.signup_id = su.id
    ), '[]'::jsonb),
    'entry', case when t.kind = 'edit' then to_jsonb(su) - 'keep_until' - 'production_id' end
  );
end $$;

create or replace function public.update_my_signup(token text, entry jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t signup_tokens%rowtype;
  su signups%rowtype;
  first_confirm boolean := false;
begin
  select * into t from signup_tokens where token_hash = token_hash(token) and kind = 'edit';
  if not found then raise exception 'That link isn''t valid anymore'; end if;
  select * into su from signups where id = t.signup_id for update;
  perform apply_signup_entry(su.id, entry);
  if su.age_band = 'child' then
    first_confirm := su.parent_status = 'waiting';
    update signups set
      parent_status = 'confirmed',
      parent_confirmed_at = coalesce(parent_confirmed_at, now()),
      keep_until = now() + case when consent_keep then interval '365 days' else interval '90 days' end
    where id = su.id;
  end if;
  select * into su from signups where id = su.id;
  return jsonb_build_object('first_confirm', first_confirm, 'name', su.name, 'guardian_email', su.guardian_email,
    'production', (select title from productions where id = su.production_id));
end $$;

create or replace function public.remove_my_signup(token text)
returns boolean language plpgsql security definer set search_path = public as $$
declare t signup_tokens%rowtype;
begin
  select * into t from signup_tokens where token_hash = token_hash(token) and kind = 'edit';
  if not found then raise exception 'That link isn''t valid anymore'; end if;
  delete from signups where id = t.signup_id;
  return true;
end $$;

-- ---------- check in from a sign-up ----------

-- check_in() now accepts entry.signup_token: the day is linked to the sign-up,
-- and an under-13 whose parent finished signing up can check in from the
-- parent's link without waiting again.
create or replace function public.check_in(code text, entry jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s sessions%rowtype;
  su signups%rowtype;
  next_slot integer;
  existing integer;
  aid uuid;
  band text := coalesce(entry ->> 'age_band', 'adult');
  clean_name text := left(regexp_replace(trim(coalesce(entry ->> 'name', '')), '\s+', ' ', 'g'), 80);
begin
  select * into s from sessions where checkin_code = lower(trim(code)) for update;
  if not found then raise exception 'That check-in link isn''t valid'; end if;
  if not s.checkin_open then raise exception 'Check-in for this session is closed'; end if;

  if coalesce(entry ->> 'signup_token', '') <> '' then
    select su2.* into su from signup_tokens st join signups su2 on su2.id = st.signup_id
    where st.token_hash = token_hash(entry ->> 'signup_token') and st.kind = 'edit' and su2.production_id = s.production_id;
    if not found then raise exception 'That sign-up link isn''t valid for this audition'; end if;
    band := su.age_band;
    clean_name := su.name;
  end if;

  if band = 'child' and (su.id is null or su.parent_status <> 'confirmed') then
    raise exception 'Under 13 needs a parent to finish check-in';
  end if;
  if band not in ('adult', 'teen', 'child') then raise exception 'Answer the age question'; end if;
  if clean_name = '' then raise exception 'Add your name'; end if;

  select slot into existing from auditioners
  where session_id = s.id and name_key(name) = name_key(clean_name)
  limit 1;
  if existing is not null then
    raise exception 'Already checked in as number %', existing;
  end if;

  select coalesce(max(slot), 0) + 1 into next_slot from auditioners where session_id = s.id;
  insert into auditioners (session_id, slot, name, song, music_type, age_band, parent_status, parent_confirmed_at, keep_until)
  values (
    s.id, next_slot, clean_name, '', 'pending', band,
    case when band = 'child' then 'confirmed' else 'none' end,
    case when band = 'child' then now() end,
    case when band = 'child' then now() + case when su.consent_keep then interval '365 days' else interval '90 days' end end
  )
  returning id into aid;
  perform apply_checkin_entry(aid, entry);

  if su.id is not null then
    insert into signup_days (signup_id, session_id, auditioner_id) values (su.id, s.id, aid)
    on conflict (signup_id, session_id) do update set auditioner_id = excluded.auditioner_id;
  end if;

  return jsonb_build_object('slot', next_slot, 'token', issue_token(aid, 'edit'));
end $$;

-- ---------- reminders ----------

-- Day-before reminders, taken once each. Returns a fresh private link per person.
create or replace function public.take_signup_reminders(for_date date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare reminders jsonb := '[]'::jsonb; r record;
begin
  for r in
    select su.id as signup_id, su.name, su.age_band,
      case when su.age_band = 'adult' then su.email else coalesce(nullif(su.guardian_email, ''), su.email) end as to_email,
      p.title as production, t.name as theatre,
      jsonb_agg(jsonb_build_object('name', se.name, 'start_time', se.start_time, 'end_time', se.end_time, 'location', se.location,
        'slot_start', sl.start_time, 'slot_end', sl.end_time)) as days
    from signup_days sd
    join signups su on su.id = sd.signup_id
    join sessions se on se.id = sd.session_id
    join productions p on p.id = su.production_id
    join theatres t on t.id = p.theatre_id
    left join audition_slots sl on sl.id = sd.slot_id
    where se.date = for_date and sd.reminded_at is null and sd.auditioner_id is null and su.parent_status <> 'waiting'
    group by su.id, p.title, t.name
  loop
    update signup_days sd set reminded_at = now()
    from sessions se where se.id = sd.session_id and sd.signup_id = r.signup_id and se.date = for_date;
    if coalesce(r.to_email, '') <> '' then
      reminders := reminders || jsonb_build_object('to', r.to_email, 'name', r.name, 'age_band', r.age_band, 'production', r.production,
        'theatre', r.theatre, 'days', r.days, 'token', issue_signup_token(r.signup_id, 'edit'));
    end if;
  end loop;
  return reminders;
end $$;

-- ---------- who can call what ----------

revoke all on function public.issue_signup_token(uuid, text) from public, anon, authenticated;
revoke all on function public.apply_signup_entry(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.start_child_signup(text, text, text) from public, anon, authenticated;
revoke all on function public.update_my_signup(text, jsonb) from public, anon, authenticated;
revoke all on function public.remove_my_signup(text) from public, anon, authenticated;
revoke all on function public.take_signup_reminders(date) from public, anon, authenticated;
revoke all on function public.sign_up(text, jsonb) from public;
revoke all on function public.signup_info(text) from public;
revoke all on function public.my_signup(text) from public;
revoke all on function public.check_in(text, jsonb) from public;
grant execute on function public.sign_up(text, jsonb) to anon, authenticated;
grant execute on function public.signup_info(text) to anon, authenticated;
grant execute on function public.my_signup(text) to anon, authenticated;
grant execute on function public.check_in(text, jsonb) to anon, authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.start_child_signup(text, text, text) to service_role;
    grant execute on function public.update_my_signup(text, jsonb) to service_role;
    grant execute on function public.remove_my_signup(text) to service_role;
    grant execute on function public.take_signup_reminders(date) to service_role;
    grant all on public.signup_tokens to service_role;
  end if;
end $$;
