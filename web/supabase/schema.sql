-- Project Echo: database schema for Supabase (Postgres).
-- Run this once in Supabase Dashboard > SQL Editor > New query > Run.
-- Safe to re-run: it drops and recreates the Echo tables (data is lost on re-run).
--
-- Design rules:
--   * Every row has created_at / created_by, and mutable rows also have updated_at / updated_by.
--   * Every insert/update/delete on team data is written to change_log (who, when, before, after).
--     The History tab shows these as commits and can revert them.
--   * Row Level Security: you can only see rows of teams you are a member of.

-- ---------- clean slate ----------
drop table if exists public.alerts cascade;
drop table if exists public.chat_messages cascade;
drop table if exists public.message_topics cascade;
drop table if exists public.topics cascade;
drop table if exists public.messages cascade;
drop table if exists public.sources cascade;
drop table if exists public.connectors cascade;
drop table if exists public.team_members cascade;
drop table if exists public.teams cascade;
drop table if exists public.org_members cascade;
drop table if exists public.organizations cascade;
drop table if exists public.profiles cascade;
drop table if exists public.change_log cascade;

-- ---------- profiles ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- auto-create a profile when someone signs up
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, email)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)),
          new.email)
  on conflict (id) do nothing;
  return new;
end $$;

-- people who signed up before this schema was run
insert into public.profiles (id, display_name, email)
select id, coalesce(raw_user_meta_data->>'display_name', split_part(email, '@', 1)), email from auth.users
on conflict (id) do nothing;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- organisations (top level: org > teams > members) ----------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  org_code text not null unique default upper(substr(md5(random()::text), 1, 8)),
  email_domain text unique,          -- optional: anyone signing in with @this-domain joins automatically
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

create table public.org_members (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  joined_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

create or replace function public.is_org_member(o uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.org_members where org_id = o and user_id = auth.uid());
$$;

create or replace function public.add_org_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.org_members (org_id, user_id, role) values (new.id, new.created_by, 'owner');
  return new;
end $$;
create trigger orgs_add_owner after insert on public.organizations
  for each row execute function public.add_org_owner();

-- join an organisation with its 8-character code
create or replace function public.join_org(code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select id into o from public.organizations where org_code = upper(trim(code));
  if o is null then raise exception 'No organisation with that code'; end if;
  insert into public.org_members (org_id, user_id) values (o, auth.uid()) on conflict do nothing;
  return o;
end $$;

-- organisation sign-in by email domain: joins every org whose email_domain matches the user's email
create or replace function public.claim_orgs_by_domain()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into public.org_members (org_id, user_id)
  select o.id, p.id from public.organizations o
  join public.profiles p on p.id = auth.uid()
  where o.email_domain is not null and lower(split_part(p.email, '@', 2)) = lower(o.email_domain)
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- teams ----------
create table public.teams (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete cascade,
  name text not null,
  join_code text not null unique default upper(substr(md5(random()::text), 1, 6)),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

create table public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','member')),
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

-- helper used by every RLS policy
create or replace function public.is_team_member(t uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_members where team_id = t and user_id = auth.uid());
$$;

-- creator becomes owner automatically
create or replace function public.add_team_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform set_config('echo.label', format('Created team %s', new.name), true);
  insert into public.team_members (team_id, user_id, role) values (new.id, new.created_by, 'owner');
  return new;
end $$;

create trigger teams_add_owner after insert on public.teams
  for each row execute function public.add_team_owner();

-- join a team with its 6-letter code
create or replace function public.join_team(code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select id into t from public.teams where join_code = upper(trim(code));
  if t is null then raise exception 'No team with that code'; end if;
  perform set_config('echo.label', 'Joined the team', true);
  insert into public.team_members (team_id, user_id) values (t, auth.uid())
  on conflict do nothing;
  return t;
end $$;

-- org members can join any team of their org without a code
create or replace function public.join_org_team(p_team uuid)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.teams t where t.id = p_team and public.is_org_member(t.org_id)) then
    raise exception 'Team not in your organisation';
  end if;
  perform set_config('echo.label', 'Joined the team', true);
  insert into public.team_members (team_id, user_id) values (p_team, auth.uid()) on conflict do nothing;
  return p_team;
end $$;

-- ---------- connectors (one row per member per platform) ----------
-- config holds the member's fields for that platform (e.g. sender tag rules, API key).
-- GUESS / hackathon shortcut: keys are stored as plain JSON protected only by RLS
-- (only the owner can read their row). Use Supabase Vault before real use.
create table public.connectors (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  platform text not null,
  config jsonb not null default '{}'::jsonb,
  status text not null default 'saved',
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  unique (team_id, user_id, platform)
);

-- ---------- sources (one uploaded file / one import run) ----------
create table public.sources (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  kind text not null,                          -- whatsapp, gmail, github, slack, google_drive, document, echo, ...
  name text not null,
  meta jsonb not null default '{}'::jsonb,
  message_count int not null default 0,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

-- ---------- messages (normalised unit of memory) ----------
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  source_id uuid not null references public.sources(id) on delete cascade,
  sender text not null,
  sender_tag text not null default 'Other',   -- Client / Dev / Other (rule-based)
  sent_at timestamptz,                         -- original timestamp from the source
  subject text,                                -- email subject, null for chats
  body text not null,
  external_id text,                            -- gmail message id etc., for de-duplication
  url text,                                    -- link to the original item
  is_decision boolean not null default false,  -- rule-based decision detector ("we decided", "final", ...)
  decision_rule text,                          -- which rule fired
  pinned boolean not null default false,       -- pinned in the decision log
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  search tsvector generated always as (to_tsvector('simple', coalesce(subject,'') || ' ' || body)) stored
);
create index messages_team_time on public.messages (team_id, sent_at);
create index messages_search on public.messages using gin (search);
create unique index messages_external on public.messages (team_id, external_id) where external_id is not null;

-- ---------- topics (rule-based keyword clusters) ----------
create table public.topics (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  name text not null,
  keywords text[] not null default '{}',
  summary text,
  summary_updated_at timestamptz,
  message_count int not null default 0,
  conflict jsonb,                              -- rule-based conflict flag: {slot, values:[{value,sender,sent_at,message_id}]}
  first_seen timestamptz,
  last_seen timestamptz,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  unique (team_id, name)
);

create table public.message_topics (
  message_id uuid not null references public.messages(id) on delete cascade,
  topic_id uuid not null references public.topics(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  matched_keywords text[] not null default '{}',
  created_at timestamptz not null default now(),
  primary key (message_id, topic_id)
);

-- ---------- Ask Echo chat history ----------
create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id),
  role text not null check (role in ('user','assistant')),
  content text not null,
  meta jsonb not null default '{}'::jsonb,   -- citations, mode (summary/search/answer)
  created_at timestamptz not null default now()
);

-- ---------- Echo Alerts: new content that repeats something discussed earlier ----------
create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,          -- the new message
  matched_message_id uuid not null references public.messages(id) on delete cascade,  -- the older one
  score real not null,
  shared_terms text[] not null default '{}',
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create index alerts_team on public.alerts (team_id, created_at desc);

-- ---------- change log (audit trail + git-style revert) ----------
-- Every statement batch from one request shares a txid ("commit"). Reverting a commit
-- undoes all its rows and is itself logged, so a revert can be reverted.
create table public.change_log (
  id bigserial primary key,
  team_id uuid,
  table_name text not null,
  row_id text,
  action text not null,           -- INSERT / UPDATE / DELETE
  txid bigint not null default txid_current(),
  label text,                     -- optional human label for the commit (set by RPCs)
  actor uuid default auth.uid(),
  at timestamptz not null default now(),
  before jsonb,
  after jsonb
);
create index change_log_team_time on public.change_log (team_id, at desc);
create index change_log_tx on public.change_log (txid);

create or replace function public.log_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare r jsonb; o jsonb;
begin
  r := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  o := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  -- never copy secrets into the log
  if tg_table_name = 'connectors' then
    r := case when r is null then null else r - 'config' end;
    o := case when o is null then null else o - 'config' end;
  end if;
  -- skip derived-only topic refreshes (counts, summary) to keep the history readable
  if tg_table_name = 'topics' and tg_op = 'UPDATE' and
     (r - array['message_count','first_seen','last_seen','summary','summary_updated_at','conflict','updated_at','updated_by'])
     = (o - array['message_count','first_seen','last_seen','summary','summary_updated_at','conflict','updated_at','updated_by']) then
    return new;
  end if;
  insert into public.change_log (team_id, table_name, row_id, action, before, after, label)
  values (coalesce((r->>'team_id')::uuid, (o->>'team_id')::uuid,
                   case when tg_table_name = 'teams' then coalesce((r->>'id')::uuid, (o->>'id')::uuid) end),
          tg_table_name,
          coalesce(r->>'id', o->>'id', r->>'message_id', o->>'message_id'),
          tg_op, o, r, nullif(current_setting('echo.label', true), ''));
  return coalesce(new, old);
end $$;

-- keep updated_at / updated_by fresh
create or replace function public.touch_updated()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['teams','team_members','connectors','sources','messages','topics'] loop
    execute format('create trigger %I_log after insert or update or delete on public.%I
                    for each row execute function public.log_change()', t, t);
  end loop;
  foreach t in array array['teams','connectors','topics'] loop
    execute format('create trigger %I_touch before update on public.%I
                    for each row execute function public.touch_updated()', t, t);
  end loop;
end $$;

-- ---------- Row Level Security ----------
alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.org_members enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.connectors enable row level security;
alter table public.sources enable row level security;
alter table public.messages enable row level security;
alter table public.topics enable row level security;
alter table public.message_topics enable row level security;
alter table public.chat_messages enable row level security;
alter table public.change_log enable row level security;
alter table public.alerts enable row level security;

-- profiles: everyone signed in can read names (to show teammates), edit only your own
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_write on public.profiles for update to authenticated using (id = auth.uid());

-- organisations
create policy orgs_read on public.organizations for select to authenticated
  using (public.is_org_member(id) or created_by = auth.uid());
create policy orgs_insert on public.organizations for insert to authenticated with check (created_by = auth.uid());
create policy orgs_update on public.organizations for update to authenticated
  using (exists (select 1 from public.org_members m where m.org_id = id and m.user_id = auth.uid() and m.role in ('owner','admin')));
create policy org_members_read on public.org_members for select to authenticated using (public.is_org_member(org_id));
create policy org_members_leave on public.org_members for delete to authenticated using (user_id = auth.uid());

-- teams: members see their teams; org members see every team in the org (to join it)
create policy teams_read on public.teams for select to authenticated
  using (public.is_team_member(id) or created_by = auth.uid() or (org_id is not null and public.is_org_member(org_id)));
create policy teams_insert on public.teams for insert to authenticated
  with check (created_by = auth.uid() and (org_id is null or public.is_org_member(org_id)));
create policy teams_update on public.teams for update to authenticated using (public.is_team_member(id));

-- members: see your teams' members; leave a team yourself
create policy members_read on public.team_members for select to authenticated using (public.is_team_member(team_id));
create policy members_leave on public.team_members for delete to authenticated using (user_id = auth.uid());

-- connectors: private to each member (their keys), but teammates can see that a connector exists via the view below
create policy connectors_own on public.connectors for all to authenticated
  using (user_id = auth.uid() and public.is_team_member(team_id))
  with check (user_id = auth.uid() and public.is_team_member(team_id));

-- shared team data: any member can read and add
create policy sources_rw on public.sources for all to authenticated
  using (public.is_team_member(team_id)) with check (public.is_team_member(team_id));
create policy messages_rw on public.messages for all to authenticated
  using (public.is_team_member(team_id)) with check (public.is_team_member(team_id));
create policy topics_rw on public.topics for all to authenticated
  using (public.is_team_member(team_id)) with check (public.is_team_member(team_id));
create policy message_topics_rw on public.message_topics for all to authenticated
  using (public.is_team_member(team_id)) with check (public.is_team_member(team_id));
create policy chat_rw on public.chat_messages for all to authenticated
  using (public.is_team_member(team_id)) with check (public.is_team_member(team_id) and user_id = auth.uid());
create policy alerts_rw on public.alerts for all to authenticated
  using (public.is_team_member(team_id)) with check (public.is_team_member(team_id));
create policy change_log_read on public.change_log for select to authenticated using (public.is_team_member(team_id));

-- teammates' connector status without secrets
create or replace view public.team_connector_status with (security_invoker = false) as
  select c.team_id, c.user_id, p.display_name, c.platform, c.status, c.last_synced_at, c.updated_at
  from public.connectors c join public.profiles p on p.id = c.user_id
  where public.is_team_member(c.team_id);
grant select on public.team_connector_status to authenticated;

-- ---------- RPC: import one source + its messages in ONE transaction (= one commit) ----------
create or replace function public.ingest_source(p_team uuid, p_kind text, p_name text, p_meta jsonb, p_messages jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare sid uuid;
begin
  perform set_config('echo.label', format('Imported %s messages from %s', jsonb_array_length(p_messages), p_name), true);
  insert into sources (team_id, kind, name, meta, message_count)
  values (p_team, p_kind, p_name, coalesce(p_meta, '{}'), jsonb_array_length(p_messages))
  returning id into sid;
  insert into messages (team_id, source_id, sender, sender_tag, sent_at, subject, body, external_id, url, is_decision, decision_rule)
  select p_team, sid, m->>'sender', coalesce(m->>'sender_tag','Other'), (m->>'sent_at')::timestamptz,
         m->>'subject', m->>'body', m->>'external_id', m->>'url',
         coalesce((m->>'is_decision')::boolean, false), m->>'decision_rule'
  from jsonb_array_elements(p_messages) m
  on conflict (team_id, external_id) where external_id is not null do nothing;
  update sources set message_count = (select count(*) from messages where source_id = sid) where id = sid;
  return sid;
end $$;

-- label helper so a plain update from the app can carry a readable commit message
create or replace function public.set_change_label(p_label text)
returns void language sql as $$ select set_config('echo.label', p_label, true)::text; $$;

-- bulk role change for one sender (one commit)
create or replace function public.set_sender_tag(p_team uuid, p_sender text, p_tag text)
returns int language plpgsql security invoker set search_path = public as $$
declare n int;
begin
  if p_tag not in ('Client','Dev','Other') then raise exception 'Bad tag'; end if;
  perform set_config('echo.label', format('Marked %s as %s', p_sender, p_tag), true);
  update messages set sender_tag = p_tag where team_id = p_team and sender = p_sender and sender_tag <> p_tag;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- RPC: git-style revert of one commit ----------
-- Undoes every logged row of a txid: INSERT -> delete, UPDATE -> restore old values, DELETE -> re-insert.
-- Only sources, messages and topics are revertible. Runs as the caller, so RLS still applies.
create or replace function public.revert_commit(p_txid bigint)
returns int language plpgsql security invoker set search_path = public as $$
declare c record; n int := 0; lbl text; tm uuid; cols text;
begin
  select team_id, coalesce(label, case action when 'INSERT' then 'Added ' when 'UPDATE' then 'Edited ' else 'Deleted ' end || table_name) into tm, lbl
    from change_log where txid = p_txid order by id limit 1;
  if tm is null or not is_team_member(tm) then raise exception 'Nothing to revert'; end if;
  perform set_config('echo.label', 'Revert: ' || lbl, true);

  -- 1) undo inserts, children first
  for c in select * from change_log where txid = p_txid and action = 'INSERT'
           and table_name in ('messages','topics','sources')
           order by case table_name when 'messages' then 1 when 'topics' then 2 else 3 end, id desc loop
    execute format('delete from public.%I where id = $1', c.table_name) using (c.row_id)::uuid;
    n := n + 1;
  end loop;
  -- 2) re-create deleted rows, parents first
  for c in select * from change_log where txid = p_txid and action = 'DELETE'
           and table_name in ('sources','topics','messages')
           order by case table_name when 'sources' then 1 when 'topics' then 2 else 3 end, id loop
    select string_agg(quote_ident(column_name), ',') into cols from information_schema.columns
      where table_schema = 'public' and table_name = c.table_name and is_generated = 'NEVER';
    execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) on conflict do nothing',
                   c.table_name, cols, cols, c.table_name) using c.before;
    n := n + 1;
  end loop;
  -- 3) restore updated rows
  for c in select * from change_log where txid = p_txid and action = 'UPDATE'
           and table_name in ('sources','topics','messages') order by id desc loop
    if c.table_name = 'messages' then
      update messages set sender_tag = c.before->>'sender_tag', pinned = (c.before->>'pinned')::boolean,
             is_decision = (c.before->>'is_decision')::boolean where id = (c.row_id)::uuid;
    elsif c.table_name = 'topics' then
      update topics set name = c.before->>'name',
             keywords = array(select jsonb_array_elements_text(c.before->'keywords')) where id = (c.row_id)::uuid;
    else
      update sources set name = c.before->>'name' where id = (c.row_id)::uuid;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- commits view for the History tab (one row per txid)
create or replace view public.commits with (security_invoker = true) as
  select l.txid, l.team_id, min(l.at) as at, l.actor, p.display_name as actor_name,
         coalesce(max(l.label), string_agg(distinct
           case l.action when 'INSERT' then 'Added ' when 'UPDATE' then 'Edited ' else 'Deleted ' end
           || replace(l.table_name, '_', ' '), ', ')) as label,
         count(*) as changes,
         bool_or(l.table_name in ('sources','messages','topics')) as revertible
  from public.change_log l left join public.profiles p on p.id = l.actor
  group by l.txid, l.team_id, l.actor, p.display_name;
grant select on public.commits to authenticated;

-- ---------- API access (new Supabase projects may not grant this automatically) ----------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- ---------- live updates (teammates see imports without reloading) ----------
do $$ begin
  alter publication supabase_realtime add table public.sources, public.topics;
exception when others then raise notice 'Realtime publication not changed: %', sqlerrm;
end $$;
