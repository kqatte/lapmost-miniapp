-- ВАЖНО: выполнять только в собственном проекте Supabase.
-- Данные клиентов доступны только серверной Edge Function через service role.
create extension if not exists pgcrypto;

create table if not exists public.records (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('pet','application')),
  owner_id text not null,
  status text not null check (status in ('draft','pending','published','rejected','meeting','owner_confirmed','transferred','closed')),
  pet_id uuid null references public.records(id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint records_pet_ref check (kind='application' or pet_id is null)
);

create index if not exists idx_lapmost_owner on public.records(owner_id,updated_at desc);
create index if not exists idx_lapmost_status on public.records(kind,status,updated_at desc);
create index if not exists idx_lapmost_pet_ref on public.records(pet_id,status);

create table if not exists public.favorites (
  user_id text not null,
  pet_id uuid not null references public.records(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(user_id,pet_id)
);
create index if not exists idx_lapmost_favorites_user on public.favorites(user_id);

alter table public.records enable row level security;
alter table public.favorites enable row level security;
-- Нет политик SELECT/INSERT/UPDATE для anon и authenticated.
-- Service-role key используется ТОЛЬКО серверной функцией после проверки Telegram.
revoke all on public.records from anon, authenticated;
revoke all on public.favorites from anon, authenticated;

-- Service role is server-only and bypasses RLS, but needs SQL table privileges.
-- Keep anon/authenticated without direct table access.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.records, public.favorites to service_role;
