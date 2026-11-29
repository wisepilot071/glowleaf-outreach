-- Glowleaf creator outreach: core schema.
-- Every timestamp is written by the application clock (UTC), never by now(),
-- so the whole workflow can be driven by a controllable clock in tests.

create table if not exists runs (
  id uuid primary key,
  access_token text not null unique,
  submission_key text not null unique,
  file_name text not null,
  file_sha256 text not null,
  received_at timestamptz not null,
  reminder_at timestamptz not null,
  cutoff_at timestamptz not null,
  deadline_at timestamptz not null,
  status text not null check (status in ('ACTIVE', 'COMPLETE')),
  completed_at timestamptz,
  invitation_count integer not null
);
create index if not exists runs_sha_idx on runs (file_sha256, received_at);

create table if not exists manager_views (
  token text primary key,
  run_id uuid not null references runs(id),
  manager_email text not null,
  unique (run_id, manager_email)
);

create table if not exists invitations (
  id uuid primary key,
  run_id uuid not null references runs(id),
  position integer not null,
  invite_id text not null,
  creator_id text not null,
  creator_name text not null,
  creator_email text not null,
  niche text,
  manager_email text not null,
  campaign text not null,
  deliverables text not null,
  post_deadline text not null,
  product text,
  brief text,
  exclusivity_terms text,
  usage_terms text,
  standard_fee_paise bigint not null,
  max_fee_paise bigint not null,
  reply_token text not null unique,
  state text not null,
  current_offer_paise bigint,
  current_offer_message_id uuid,
  accepted_fee_paise bigint,
  acceptance_message_id uuid,
  acceptance_evidence text,
  counter_used boolean not null default false,
  clarification_used boolean not null default false,
  reminder_used boolean not null default false,
  creator_replied boolean not null default false,
  final_reason text,
  delivery_problem text,
  last_action text,
  closed_at timestamptz,
  updated_at timestamptz not null,
  version integer not null default 0,
  unique (run_id, invite_id),
  unique (run_id, position),
  check (standard_fee_paise > 0 and standard_fee_paise <= max_fee_paise),
  check (current_offer_paise is null or current_offer_paise <= max_fee_paise),
  check (accepted_fee_paise is null or accepted_fee_paise <= max_fee_paise),
  check (state <> 'CONFIRMED' or (accepted_fee_paise is not null and acceptance_message_id is not null and acceptance_evidence is not null))
);
create index if not exists invitations_creator_email_idx on invitations (creator_email);

create table if not exists messages (
  id uuid primary key,
  seq bigserial not null,
  run_id uuid references runs(id),
  invitation_id uuid references invitations(id),
  direction text not null check (direction in ('OUT', 'IN')),
  kind text not null,
  audience text not null check (audience in ('CREATOR', 'MANAGER', 'SYSTEM')),
  dedupe_key text not null unique,
  to_addr text not null,
  from_addr text not null,
  reply_to text,
  subject text not null,
  body_text text not null,
  in_reply_to text,
  references_hdr text,
  rfc_message_id text,
  offer_paise bigint,
  provider_id text,
  status text not null,
  attempts integer not null default 0,
  last_error text,
  next_attempt_at timestamptz,
  locked_until timestamptz,
  sent_at timestamptz,
  delivered_at timestamptz,
  received_at timestamptz,
  authored_text text,
  raw jsonb,
  interpretation jsonb,
  match_method text,
  processed_at timestamptz,
  created_at timestamptz not null
);
create index if not exists messages_outbox_idx on messages (status, next_attempt_at) where direction = 'OUT';
create index if not exists messages_inv_idx on messages (invitation_id, created_at);
create index if not exists messages_provider_idx on messages (provider_id);
create index if not exists messages_rfc_idx on messages (rfc_message_id);
create index if not exists messages_unprocessed_idx on messages (direction, processed_at) where direction = 'IN';

create table if not exists scheduled_actions (
  id uuid primary key,
  run_id uuid not null references runs(id),
  invitation_id uuid references invitations(id),
  kind text not null check (kind in ('REMINDER', 'CUTOFF')),
  due_at timestamptz not null,
  status text not null check (status in ('PENDING', 'DONE', 'CANCELLED')),
  done_at timestamptz,
  note text
);
create unique index if not exists scheduled_actions_unique on scheduled_actions (run_id, coalesce(invitation_id, '00000000-0000-0000-0000-000000000000'::uuid), kind);
create index if not exists scheduled_actions_due_idx on scheduled_actions (status, due_at);

create table if not exists suppressions (
  email text primary key,
  reason text not null,
  source_message_id uuid,
  created_at timestamptz not null
);

create table if not exists events (
  id bigserial primary key,
  run_id uuid references runs(id),
  invitation_id uuid references invitations(id),
  at timestamptz not null,
  type text not null,
  detail text not null
);
create index if not exists events_inv_idx on events (invitation_id, id);
create index if not exists events_run_idx on events (run_id, id);

create table if not exists provider_events (
  event_id text primary key,
  type text not null,
  received_at timestamptz not null
);

create table if not exists app_settings (
  key text primary key,
  value text not null
);
