-- Gmail (Google OAuth) as a mail transport: one connected sending/receiving mailbox.
create table if not exists mail_accounts (
  id text primary key,
  provider text not null,
  email text not null,
  refresh_token_enc text not null,
  access_token_enc text,
  access_expires_at timestamptz,
  scopes text not null,
  status text not null check (status in ('connected', 'needs_reconnect')),
  last_error text,
  last_poll_at timestamptz,
  connected_at timestamptz not null
);
alter table mail_accounts enable row level security;

-- One-time OAuth state values (CSRF protection for the Google redirect).
create table if not exists oauth_states (
  state text primary key,
  created_at timestamptz not null,
  used boolean not null default false
);
alter table oauth_states enable row level security;

-- Provider message ids already looked at by the inbox poller. Ids only: mail that
-- is not from a roster creator is never stored.
create table if not exists mail_poll_seen (
  provider_msg_id text primary key,
  seen_at timestamptz not null
);
alter table mail_poll_seen enable row level security;

-- Provider conversation id (Gmail threadId) per invitation and per message.
alter table invitations add column if not exists thread_ref text;
alter table messages add column if not exists thread_ref text;
create index if not exists invitations_thread_ref_idx on invitations (thread_ref);
