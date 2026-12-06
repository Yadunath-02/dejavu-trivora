-- Migration 002: Connected Apps + document ingest. Additive, keeps existing data.
-- Run in Supabase > SQL Editor if you already ran schema.sql before 2026-12-06.

-- sources can come from any provider now (gmail, github, slack, google_drive, document, ...)
alter table public.sources drop constraint if exists sources_kind_check;

-- link back to the original item (email, GitHub issue, Slack message)
alter table public.messages add column if not exists url text;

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
grant execute on function public.ingest_source(uuid, text, text, jsonb, jsonb) to authenticated;
