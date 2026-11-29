-- Hosted Postgres (e.g. Supabase) may expose the public schema through an HTTP API.
-- Campaign data is reachable only through this app's server: enable row level
-- security with no policies, and remove API roles' table privileges if they exist.
alter table runs enable row level security;
alter table manager_views enable row level security;
alter table invitations enable row level security;
alter table messages enable row level security;
alter table scheduled_actions enable row level security;
alter table suppressions enable row level security;
alter table events enable row level security;
alter table provider_events enable row level security;
alter table app_settings enable row level security;
alter table schema_migrations enable row level security;
do $$ begin if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on all tables in schema public from anon, authenticated; revoke all on all sequences in schema public from anon, authenticated; alter default privileges in schema public revoke all on tables from anon, authenticated; end if; end $$;
