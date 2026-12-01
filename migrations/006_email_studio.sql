-- Writing studio: versioned house style for creator emails, and manager feedback on sent emails.
create table if not exists email_styles (
  id bigserial primary key,
  settings jsonb not null,
  note text,
  created_at timestamptz not null
);
create table if not exists email_feedback (
  id bigserial primary key,
  message_id uuid references messages(id) on delete set null,
  email_kind text,
  feedback text not null,
  status text not null default 'OPEN' check (status in ('OPEN', 'APPLIED', 'DISMISSED')),
  applied_in bigint references email_styles(id),
  created_at timestamptz not null
);
create index if not exists email_feedback_status_idx on email_feedback (status, created_at);
-- Which style version wrote each email (null: before the studio existed).
alter table messages add column if not exists style_version bigint;

-- Large roster uploads arrive in parts (serverless request bodies are limited to ~4.5 MB).
create table if not exists upload_parts (
  upload_key text not null,
  part_index integer not null check (part_index between 0 and 15),
  part_count integer not null check (part_count between 1 and 16),
  data bytea not null,
  created_at timestamptz not null,
  primary key (upload_key, part_index)
);

alter table email_styles enable row level security;
alter table email_feedback enable row level security;
alter table upload_parts enable row level security;
