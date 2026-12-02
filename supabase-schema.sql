-- Run this script in Supabase Dashboard > SQL Editor > New query
create table if not exists public.entries (
  id bigint primary key,
  date date,
  entry_date date,
  type text not null default '',
  name text not null default '',
  address text not null default '',
  amount numeric(14,2) not null default 0,
  remarks text not null default '',
  pay text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists entries_date_idx on public.entries (date);
create index if not exists entries_type_idx on public.entries (type);

-- The Node server uses the secret service-role key on the server only.
-- Keep RLS enabled; service_role bypasses RLS. Never put this key in frontend files.
alter table public.entries enable row level security;
