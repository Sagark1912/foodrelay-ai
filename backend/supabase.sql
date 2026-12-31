-- Run once in the Supabase SQL editor.
create table if not exists public.foodrelay_sessions (
  id text primary key,
  state jsonb not null,
  updated_at timestamptz not null default now()
);
-- No policies on purpose: only the server's secret key can read or write this table.
alter table public.foodrelay_sessions enable row level security;
