-- A random bearer token for the external every-minute scheduler, generated inside
-- the database so it never has to be copied by hand. The Neon scheduler function
-- reads it with its own database credentials; /api/cron/tick accepts it.
insert into app_settings (key, value) values ('scheduler_token', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict (key) do nothing;
