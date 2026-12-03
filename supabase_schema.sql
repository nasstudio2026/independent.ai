-- Nas Studio AI (Independent.) Supabase Schema
-- Run this in your Supabase SQL Editor when connecting SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.

create table if not exists public.nas_users (
  id text primary key,
  email text unique,
  name text not null,
  password_hash text,
  is_guest boolean not null default false,
  tier text not null default 'free' check (tier in ('guest', 'free', 'pro', 'premium')),
  tier_expires_at timestamptz,
  daily_texts integer not null default 0,
  daily_photos_sent integer not null default 0,
  daily_photos_generated integer not null default 0,
  daily_voice_calls integer not null default 0,
  usage_reset_at timestamptz not null default now(),
  banned boolean not null default false,
  banned_at timestamptz,
  banned_reason text,
  kicked_at timestamptz,
  session_version integer not null default 1,
  created_at timestamptz not null default now()
);

alter table public.nas_users add column if not exists banned boolean not null default false;
alter table public.nas_users add column if not exists banned_at timestamptz;
alter table public.nas_users add column if not exists banned_reason text;
alter table public.nas_users add column if not exists kicked_at timestamptz;
alter table public.nas_users add column if not exists session_version integer not null default 1;

create table if not exists public.nas_projects (
  id text primary key,
  user_id text not null references public.nas_users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.nas_chats (
  id text primary key,
  user_id text not null references public.nas_users(id) on delete cascade,
  project_id text references public.nas_projects(id) on delete set null,
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nas_messages (
  id text primary key,
  chat_id text not null references public.nas_chats(id) on delete cascade,
  user_id text not null references public.nas_users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  images_json text,
  generated_image text,
  links_json text,
  created_at timestamptz not null default now()
);

create table if not exists public.nas_redeem_codes (
  code text primary key,
  tier text not null check (tier in ('pro', 'premium')),
  duration_days integer not null default 30,
  max_uses integer not null default 1,
  uses_count integer not null default 0,
  note text,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.nas_scheduled_tasks (
  id text primary key,
  user_id text not null references public.nas_users(id) on delete cascade,
  title text not null,
  prompt text not null,
  cadence text not null,
  next_run_at timestamptz not null,
  active boolean not null default true,
  last_output text,
  created_at timestamptz not null default now()
);

create table if not exists public.nas_site_settings (
  id text primary key,
  site_paused boolean not null default false,
  ai_paused boolean not null default false,
  pause_message text not null default '',
  refresh_version bigint not null default 0,
  staff_password_hash text,
  role_hashes_json text,
  updated_at timestamptz not null default now()
);

alter table public.nas_site_settings add column if not exists role_hashes_json text;

create table if not exists public.nas_auth_logs (
  id text primary key,
  user_id text not null,
  email text,
  name text not null,
  event text not null check (event in ('login', 'signup', 'guest')),
  created_at timestamptz not null default now()
);

create index if not exists idx_nas_chats_user on public.nas_chats(user_id, updated_at desc);
create index if not exists idx_nas_messages_chat on public.nas_messages(chat_id, created_at asc);
create index if not exists idx_nas_projects_user on public.nas_projects(user_id, created_at desc);
create index if not exists idx_nas_auth_logs_created on public.nas_auth_logs(created_at desc);
