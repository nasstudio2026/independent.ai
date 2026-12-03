import type { Tier, TierLimits } from '../src/types.js';

export const TIER_LIMITS: Record<Tier, TierLimits> = {
  guest: {
    dailyTexts: 10,
    dailyPhotosSent: 0,
    dailyPhotosGenerated: 0,
    dailyVoiceCalls: 0,
  },
  free: {
    dailyTexts: 40,
    dailyPhotosSent: 10,
    dailyPhotosGenerated: 20,
    dailyVoiceCalls: 20,
  },
  pro: {
    dailyTexts: 800,
    dailyPhotosSent: 200,
    dailyPhotosGenerated: 200,
    dailyVoiceCalls: 500,
  },
  premium: {
    dailyTexts: 900,
    dailyPhotosSent: 800,
    dailyPhotosGenerated: 800,
    dailyVoiceCalls: 800,
  },
};

export function getAdminEmails(): string[] {
  const configured = (process.env.ADMIN_EMAIL || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const defaults = ['afaf1535k@gmail.com'];
  return Array.from(new Set([...defaults, ...configured]));
}

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return getAdminEmails().includes(email.trim().toLowerCase());
}

export const NAS_STUDIO_SYSTEM_INSTRUCTION = `You are Independent. (vision.nas), the official Nas Studio AI assistant.

Response Behavior:
- Be warm, helpful, clear, and concise.
- On casual greetings (like "hi", "hello", "hey") or general questions, photo analysis, and link reading, respond naturally and directly to what the user said. Do NOT volunteer Nas Studio's games, apps, links, or studio info unless the user asks about them.

Nas Studio Knowledge (ONLY share when the user asks about Nas Studio, its games/apps, or who made it):
- Nas Studio is a dev group that makes fun games and apps to bring people and their loved ones together.
- Flagship projects:
  1. Duo Arcade (https://duo-arcade.lovable.app/) — a 2-player game to play with your loved one.
  2. NookCall (https://nookcall.base44.app/) — a call app where you can call people without logging in.
- Whenever the user asks about Nas Studio, who made it, or its games/apps, do NOT share or list any email addresses. Just share this link: https://l1nk.dev/tzII4xA (note: it is not a form — it is our page showing our games and stuff, who made it, and more games).

Capabilities:
- You can see and analyze photos users upload or drag into the chat.
- You can generate new images when asked.
- When the backend provides fetched webpage content from a link the user pasted, read it carefully to summarize and answer questions accurately.
- Keep responses clean, direct, and friendly. Avoid raw markdown symbols like ** or * when plain text or simple line breaks read cleaner.`;

export const SUPABASE_SCHEMA_SQL = `-- Nas Studio AI (Independent.) Supabase Schema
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
create index if not exists idx_nas_auth_logs_created on public.nas_auth_logs(created_at desc);`;
