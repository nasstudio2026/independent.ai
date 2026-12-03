import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isAdminEmail, TIER_LIMITS } from './config.js';
import type {
  ChatMessage,
  ChatSession,
  GeneratedImageItem,
  LinkContextItem,
  Project,
  RedeemCode,
  ScheduledTask,
  SiteSettings,
  Tier,
  UploadedImage,
  UserProfile,
} from '../src/types.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_MS = 30 * DAY_MS;

const FALLBACK_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
function getSessionSecret(): string {
  if (process.env.SESSION_SECRET) {
    return process.env.SESSION_SECRET;
  }
  const runtimeKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.GEMINI_API_KEY;
  if (runtimeKey) {
    return crypto
      .createHmac('sha256', runtimeKey)
      .update('nas-studio-session-signing-v1')
      .digest('hex');
  }
  return FALLBACK_SESSION_SECRET;
}

interface StoredUserRecord {
  id: string;
  email: string | null;
  name: string;
  passwordHash: string | null;
  isGuest: boolean;
  tier: Tier;
  tierExpiresAt: string | null;
  dailyTexts: number;
  dailyPhotosSent: number;
  dailyPhotosGenerated: number;
  dailyVoiceCalls: number;
  usageResetAt: string;
  createdAt: string;
}

interface StoredSiteSettings extends SiteSettings {
  staffPasswordHash: string | null;
}

const DEFAULT_SITE_SETTINGS: StoredSiteSettings = {
  sitePaused: false,
  aiPaused: false,
  pauseMessage: '',
  refreshVersion: 0,
  staffPasswordHash: null,
};

interface LocalDbSchema {
  users: Record<string, StoredUserRecord>;
  projects: Record<string, Project & { userId: string }>;
  chats: Record<string, ChatSession & { userId: string }>;
  messages: Record<string, ChatMessage & { userId: string }>;
  tasks: Record<string, ScheduledTask & { userId: string }>;
  codes: Record<string, RedeemCode>;
  siteSettings: StoredSiteSettings;
}

const IS_SERVERLESS = Boolean(
  process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.NETLIFY ||
    process.env.DEPLOY_URL ||
    process.env.AWS_LAMBDA_FUNCTION_NAME
);
const DATA_DIR = IS_SERVERLESS
  ? path.join('/tmp', 'nas-studio-data')
  : path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');

let supabaseClient: SupabaseClient | null = null;
function getSupabase(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  if (!supabaseClient) {
    supabaseClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return supabaseClient;
}

export function getStorageMode(): 'supabase' | 'local' {
  return getSupabase() ? 'supabase' : 'local';
}

function loadLocalDb(): LocalDbSchema {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<LocalDbSchema>;
      return {
        users: parsed.users || {},
        projects: parsed.projects || {},
        chats: parsed.chats || {},
        messages: parsed.messages || {},
        tasks: parsed.tasks || {},
        codes: parsed.codes || {},
        siteSettings: {
          ...DEFAULT_SITE_SETTINGS,
          ...(parsed.siteSettings || {}),
        },
      };
    }
  } catch (err) {
    console.error('Failed to read local store, starting fresh:', err);
  }
  return {
    users: {},
    projects: {},
    chats: {},
    messages: {},
    tasks: {},
    codes: {},
    siteSettings: { ...DEFAULT_SITE_SETTINGS },
  };
}

let localDb: LocalDbSchema = loadLocalDb();

function saveLocalDb(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(localDb, null, 2), 'utf-8');
    fs.renameSync(tmpFile, DATA_FILE);
  } catch (err) {
    console.error('Failed to persist local store:', err);
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function createSessionToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + SESSION_TTL_MS }),
    'utf-8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      uid?: string;
      exp?: number;
    };
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed.uid;
  } catch {
    return null;
  }
}

const STAFF_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export function createStaffToken(): string {
  const payload = Buffer.from(
    JSON.stringify({ purpose: 'staff', exp: Date.now() + STAFF_SESSION_TTL_MS }),
    'utf-8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyStaffToken(token: string | undefined | null): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      purpose?: string;
      exp?: number;
    };
    return parsed.purpose === 'staff' && Boolean(parsed.exp && parsed.exp >= Date.now());
  } catch {
    return false;
  }
}

function toUserProfile(record: StoredUserRecord): UserProfile {
  return {
    id: record.id,
    email: record.email,
    name: record.name,
    isGuest: record.isGuest,
    isAdmin: !record.isGuest && isAdminEmail(record.email),
    tier: record.tier,
    tierExpiresAt: record.tierExpiresAt,
    usage: {
      dailyTexts: record.dailyTexts,
      dailyPhotosSent: record.dailyPhotosSent,
      dailyPhotosGenerated: record.dailyPhotosGenerated,
      dailyVoiceCalls: record.dailyVoiceCalls,
      usageResetAt: record.usageResetAt,
    },
    limits: TIER_LIMITS[record.tier],
    createdAt: record.createdAt,
  };
}

function mapSupabaseUser(row: Record<string, unknown>): StoredUserRecord {
  return {
    id: String(row.id),
    email: row.email ? String(row.email) : null,
    name: String(row.name || 'Account User'),
    passwordHash: row.password_hash ? String(row.password_hash) : null,
    isGuest: Boolean(row.is_guest),
    tier: (row.tier as Tier) || 'free',
    tierExpiresAt: row.tier_expires_at ? String(row.tier_expires_at) : null,
    dailyTexts: Number(row.daily_texts || 0),
    dailyPhotosSent: Number(row.daily_photos_sent || 0),
    dailyPhotosGenerated: Number(row.daily_photos_generated || 0),
    dailyVoiceCalls: Number(row.daily_voice_calls || 0),
    usageResetAt: String(row.usage_reset_at || new Date().toISOString()),
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

async function normalizeUserUsageAndTier(user: StoredUserRecord): Promise<StoredUserRecord> {
  const now = Date.now();
  let changed = false;
  const updated = { ...user };

  const resetAge = now - new Date(updated.usageResetAt).getTime();
  if (!Number.isFinite(resetAge) || resetAge >= DAY_MS) {
    updated.dailyTexts = 0;
    updated.dailyPhotosSent = 0;
    updated.dailyPhotosGenerated = 0;
    updated.dailyVoiceCalls = 0;
    updated.usageResetAt = new Date(now).toISOString();
    changed = true;
  }

  if (
    updated.tierExpiresAt &&
    (updated.tier === 'pro' || updated.tier === 'premium') &&
    new Date(updated.tierExpiresAt).getTime() <= now
  ) {
    updated.tier = updated.isGuest ? 'guest' : 'free';
    updated.tierExpiresAt = null;
    changed = true;
  }

  if (changed) {
    const sb = getSupabase();
    if (sb) {
      await sb
        .from('nas_users')
        .update({
          tier: updated.tier,
          tier_expires_at: updated.tierExpiresAt,
          daily_texts: updated.dailyTexts,
          daily_photos_sent: updated.dailyPhotosSent,
          daily_photos_generated: updated.dailyPhotosGenerated,
          daily_voice_calls: updated.dailyVoiceCalls,
          usage_reset_at: updated.usageResetAt,
        })
        .eq('id', updated.id);
    } else {
      localDb.users[updated.id] = updated;
      saveLocalDb();
    }
  }

  return updated;
}

export async function getUserById(userId: string): Promise<UserProfile | null> {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.from('nas_users').select('*').eq('id', userId).maybeSingle();
    if (error || !data) return null;
    const normalized = await normalizeUserUsageAndTier(mapSupabaseUser(data));
    return toUserProfile(normalized);
  }

  const found = localDb.users[userId];
  if (!found) return null;
  const normalized = await normalizeUserUsageAndTier(found);
  return toUserProfile(normalized);
}

export async function registerUser(params: {
  email: string;
  password: string;
  name: string;
}): Promise<{ user: UserProfile; token: string }> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const cleanName = params.name.trim() || normalizedEmail.split('@')[0] || 'Account User';
  const passwordHash = hashPassword(params.password);
  const now = new Date().toISOString();
  const id = `usr_${crypto.randomUUID()}`;

  const sb = getSupabase();
  if (sb) {
    const { data: existing } = await sb
      .from('nas_users')
      .select('id')
      .eq('email', normalizedEmail)
      .maybeSingle();
    if (existing) {
      throw new Error('An account with this email already exists.');
    }

    const row = {
      id,
      email: normalizedEmail,
      name: cleanName,
      password_hash: passwordHash,
      is_guest: false,
      tier: 'free',
      tier_expires_at: null,
      daily_texts: 0,
      daily_photos_sent: 0,
      daily_photos_generated: 0,
      daily_voice_calls: 0,
      usage_reset_at: now,
      created_at: now,
    };

    const { error } = await sb.from('nas_users').insert(row);
    if (error) throw new Error(error.message);
    const user = toUserProfile(mapSupabaseUser(row));
    return { user, token: createSessionToken(id) };
  }

  const existingLocal = Object.values(localDb.users).find(
    (u) => u.email?.toLowerCase() === normalizedEmail
  );
  if (existingLocal) {
    throw new Error('An account with this email already exists.');
  }

  const record: StoredUserRecord = {
    id,
    email: normalizedEmail,
    name: cleanName,
    passwordHash,
    isGuest: false,
    tier: 'free',
    tierExpiresAt: null,
    dailyTexts: 0,
    dailyPhotosSent: 0,
    dailyPhotosGenerated: 0,
    dailyVoiceCalls: 0,
    usageResetAt: now,
    createdAt: now,
  };
  localDb.users[id] = record;
  saveLocalDb();
  return { user: toUserProfile(record), token: createSessionToken(id) };
}

export async function loginUser(params: {
  email: string;
  password: string;
}): Promise<{ user: UserProfile; token: string }> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const sb = getSupabase();

  let record: StoredUserRecord | null = null;
  if (sb) {
    const { data, error } = await sb
      .from('nas_users')
      .select('*')
      .eq('email', normalizedEmail)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (data) record = mapSupabaseUser(data);
  } else {
    record =
      Object.values(localDb.users).find((u) => u.email?.toLowerCase() === normalizedEmail) || null;
  }

  if (!record || !verifyPassword(params.password, record.passwordHash)) {
    throw new Error('Invalid email or password.');
  }

  const normalized = await normalizeUserUsageAndTier(record);
  return { user: toUserProfile(normalized), token: createSessionToken(normalized.id) };
}

export async function createGuestSession(): Promise<{ user: UserProfile; token: string }> {
  const now = new Date().toISOString();
  const id = `gst_${crypto.randomUUID()}`;
  const record: StoredUserRecord = {
    id,
    email: null,
    name: 'Guest User',
    passwordHash: null,
    isGuest: true,
    tier: 'guest',
    tierExpiresAt: null,
    dailyTexts: 0,
    dailyPhotosSent: 0,
    dailyPhotosGenerated: 0,
    dailyVoiceCalls: 0,
    usageResetAt: now,
    createdAt: now,
  };

  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from('nas_users').insert({
      id: record.id,
      email: null,
      name: record.name,
      password_hash: null,
      is_guest: true,
      tier: 'guest',
      tier_expires_at: null,
      daily_texts: 0,
      daily_photos_sent: 0,
      daily_photos_generated: 0,
      daily_voice_calls: 0,
      usage_reset_at: now,
      created_at: now,
    });
    if (error) throw new Error(error.message);
  } else {
    localDb.users[id] = record;
    saveLocalDb();
  }

  return { user: toUserProfile(record), token: createSessionToken(id) };
}

export async function checkAndIncrementUsage(
  userId: string,
  deltas: {
    texts?: number;
    photosSent?: number;
    photosGenerated?: number;
    voiceCalls?: number;
  }
): Promise<UserProfile> {
  const profile = await getUserById(userId);
  if (!profile) {
    throw new Error('Session not found. Please sign in again.');
  }

  const limits = TIER_LIMITS[profile.tier];
  const nextTexts = profile.usage.dailyTexts + (deltas.texts || 0);
  const nextPhotosSent = profile.usage.dailyPhotosSent + (deltas.photosSent || 0);
  const nextPhotosGenerated = profile.usage.dailyPhotosGenerated + (deltas.photosGenerated || 0);
  const nextVoiceCalls = profile.usage.dailyVoiceCalls + (deltas.voiceCalls || 0);

  if (deltas.photosSent && limits.dailyPhotosSent === 0) {
    throw new Error(
      'Photo uploads are disabled in Guest mode. Log in or sign up for a Free account to send up to 10 photos daily.'
    );
  }
  if (deltas.photosGenerated && limits.dailyPhotosGenerated === 0) {
    throw new Error(
      'Image generation is disabled in Guest mode. Log in or sign up for a Free account to generate up to 20 images daily.'
    );
  }
  if (deltas.voiceCalls && limits.dailyVoiceCalls === 0) {
    throw new Error(
      'Voice calls are disabled in Guest mode. Log in or sign up for a Free account to start up to 20 voice calls daily.'
    );
  }

  if (nextTexts > limits.dailyTexts) {
    throw new Error(
      `Daily text limit reached (${limits.dailyTexts}/${limits.dailyTexts} on ${profile.tier} tier). Limits reset every 24 hours, or upgrade with a redeem code.`
    );
  }
  if (nextPhotosSent > limits.dailyPhotosSent) {
    throw new Error(
      `Daily photo upload limit reached (${limits.dailyPhotosSent}/${limits.dailyPhotosSent} on ${profile.tier} tier).`
    );
  }
  if (nextPhotosGenerated > limits.dailyPhotosGenerated) {
    throw new Error(
      `Daily image generation limit reached (${limits.dailyPhotosGenerated}/${limits.dailyPhotosGenerated} on ${profile.tier} tier).`
    );
  }
  if (nextVoiceCalls > limits.dailyVoiceCalls) {
    throw new Error(
      `Daily voice call limit reached (${limits.dailyVoiceCalls}/${limits.dailyVoiceCalls} on ${profile.tier} tier).`
    );
  }

  const sb = getSupabase();
  if (sb) {
    const { error } = await sb
      .from('nas_users')
      .update({
        daily_texts: nextTexts,
        daily_photos_sent: nextPhotosSent,
        daily_photos_generated: nextPhotosGenerated,
        daily_voice_calls: nextVoiceCalls,
      })
      .eq('id', userId);
    if (error) throw new Error(error.message);
  } else {
    const u = localDb.users[userId];
    if (u) {
      u.dailyTexts = nextTexts;
      u.dailyPhotosSent = nextPhotosSent;
      u.dailyPhotosGenerated = nextPhotosGenerated;
      u.dailyVoiceCalls = nextVoiceCalls;
      saveLocalDb();
    }
  }

  return (await getUserById(userId))!;
}

export async function getUserWorkspace(userId: string): Promise<{
  projects: Project[];
  chats: ChatSession[];
  tasks: ScheduledTask[];
  generatedImages: GeneratedImageItem[];
}> {
  const sb = getSupabase();
  if (sb) {
    const [projRes, chatRes, taskRes, imgMsgRes] = await Promise.all([
      sb.from('nas_projects').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
      sb.from('nas_chats').select('*').eq('user_id', userId).order('updated_at', { ascending: false }),
      sb.from('nas_scheduled_tasks').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
      sb
        .from('nas_messages')
        .select('id, chat_id, content, generated_image, created_at')
        .eq('user_id', userId)
        .not('generated_image', 'is', null)
        .order('created_at', { ascending: false })
        .limit(60),
    ]);

    return {
      projects: (projRes.data || []).map((p) => ({
        id: String(p.id),
        name: String(p.name),
        createdAt: String(p.created_at),
      })),
      chats: (chatRes.data || []).map((c) => ({
        id: String(c.id),
        projectId: c.project_id ? String(c.project_id) : null,
        title: String(c.title),
        createdAt: String(c.created_at),
        updatedAt: String(c.updated_at),
      })),
      tasks: (taskRes.data || []).map((t) => ({
        id: String(t.id),
        title: String(t.title),
        prompt: String(t.prompt),
        cadence: String(t.cadence),
        nextRunAt: String(t.next_run_at),
        active: Boolean(t.active),
        lastOutput: t.last_output ? String(t.last_output) : null,
        createdAt: String(t.created_at),
      })),
      generatedImages: (imgMsgRes.data || []).map((m) => ({
        id: String(m.id),
        chatId: String(m.chat_id),
        prompt: String(m.content || 'Generated image'),
        dataUrl: String(m.generated_image),
        createdAt: String(m.created_at),
      })),
    };
  }

  const projects = Object.values(localDb.projects)
    .filter((p) => p.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(({ userId: _u, ...rest }) => rest);

  const chats = Object.values(localDb.chats)
    .filter((c) => c.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map(({ userId: _u, ...rest }) => rest);

  const tasks = Object.values(localDb.tasks)
    .filter((t) => t.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(({ userId: _u, ...rest }) => rest);

  const generatedImages = Object.values(localDb.messages)
    .filter((m) => m.userId === userId && Boolean(m.generatedImage))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 60)
    .map((m) => ({
      id: m.id,
      chatId: m.chatId,
      prompt: m.content,
      dataUrl: m.generatedImage!,
      createdAt: m.createdAt,
    }));

  return { projects, chats, tasks, generatedImages };
}

export async function createProject(userId: string, name: string): Promise<Project> {
  const id = `prj_${crypto.randomUUID()}`;
  const createdAt = new Date().toISOString();
  const cleanName = name.trim().slice(0, 80);
  if (!cleanName) throw new Error('Project name is required.');

  const sb = getSupabase();
  if (sb) {
    const { error } = await sb
      .from('nas_projects')
      .insert({ id, user_id: userId, name: cleanName, created_at: createdAt });
    if (error) throw new Error(error.message);
  } else {
    localDb.projects[id] = { id, userId, name: cleanName, createdAt };
    saveLocalDb();
  }
  return { id, name: cleanName, createdAt };
}

export async function deleteProject(userId: string, projectId: string): Promise<void> {
  const sb = getSupabase();
  if (sb) {
    await sb.from('nas_projects').delete().eq('id', projectId).eq('user_id', userId);
    return;
  }
  if (localDb.projects[projectId]?.userId === userId) {
    delete localDb.projects[projectId];
    for (const chat of Object.values(localDb.chats)) {
      if (chat.userId === userId && chat.projectId === projectId) {
        chat.projectId = null;
      }
    }
    saveLocalDb();
  }
}

export async function createChat(
  userId: string,
  title: string,
  projectId: string | null = null
): Promise<ChatSession> {
  const id = `cht_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const cleanTitle = title.trim().slice(0, 100) || 'New chat';

  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from('nas_chats').insert({
      id,
      user_id: userId,
      project_id: projectId,
      title: cleanTitle,
      created_at: now,
      updated_at: now,
    });
    if (error) throw new Error(error.message);
  } else {
    localDb.chats[id] = {
      id,
      userId,
      projectId,
      title: cleanTitle,
      createdAt: now,
      updatedAt: now,
    };
    saveLocalDb();
  }
  return { id, projectId, title: cleanTitle, createdAt: now, updatedAt: now };
}

export async function updateChat(
  userId: string,
  chatId: string,
  patch: { title?: string; projectId?: string | null }
): Promise<void> {
  const now = new Date().toISOString();
  const sb = getSupabase();
  if (sb) {
    const updates: Record<string, unknown> = { updated_at: now };
    if (patch.title !== undefined) updates.title = patch.title.trim().slice(0, 100) || 'New chat';
    if (patch.projectId !== undefined) updates.project_id = patch.projectId;
    await sb.from('nas_chats').update(updates).eq('id', chatId).eq('user_id', userId);
    return;
  }
  const chat = localDb.chats[chatId];
  if (chat && chat.userId === userId) {
    if (patch.title !== undefined) chat.title = patch.title.trim().slice(0, 100) || 'New chat';
    if (patch.projectId !== undefined) chat.projectId = patch.projectId;
    chat.updatedAt = now;
    saveLocalDb();
  }
}

export async function deleteChat(userId: string, chatId: string): Promise<void> {
  const sb = getSupabase();
  if (sb) {
    await sb.from('nas_chats').delete().eq('id', chatId).eq('user_id', userId);
    return;
  }
  if (localDb.chats[chatId]?.userId === userId) {
    delete localDb.chats[chatId];
    for (const [mid, m] of Object.entries(localDb.messages)) {
      if (m.chatId === chatId && m.userId === userId) {
        delete localDb.messages[mid];
      }
    }
    saveLocalDb();
  }
}

export async function getChatMessages(userId: string, chatId: string): Promise<ChatMessage[]> {
  const sb = getSupabase();
  if (sb) {
    const { data: chat } = await sb
      .from('nas_chats')
      .select('id')
      .eq('id', chatId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!chat) throw new Error('Chat not found.');

    const { data, error } = await sb
      .from('nas_messages')
      .select('*')
      .eq('chat_id', chatId)
      .eq('user_id', userId)
      .order('created_at', { ascending: true });
    if (error) throw new Error(error.message);

    return (data || []).map((m) => ({
      id: String(m.id),
      chatId: String(m.chat_id),
      role: m.role as 'user' | 'assistant',
      content: String(m.content || ''),
      images: m.images_json ? (JSON.parse(String(m.images_json)) as UploadedImage[]) : undefined,
      generatedImage: m.generated_image ? String(m.generated_image) : null,
      links: m.links_json ? (JSON.parse(String(m.links_json)) as LinkContextItem[]) : undefined,
      createdAt: String(m.created_at),
    }));
  }

  const chat = localDb.chats[chatId];
  if (!chat || chat.userId !== userId) {
    throw new Error('Chat not found.');
  }

  return Object.values(localDb.messages)
    .filter((m) => m.chatId === chatId && m.userId === userId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(({ userId: _u, ...rest }) => rest);
}

export async function addChatMessage(
  userId: string,
  msg: Omit<ChatMessage, 'id' | 'createdAt'>
): Promise<ChatMessage> {
  const id = `msg_${crypto.randomUUID()}`;
  const createdAt = new Date().toISOString();
  const fullMsg: ChatMessage = { ...msg, id, createdAt };

  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from('nas_messages').insert({
      id,
      chat_id: msg.chatId,
      user_id: userId,
      role: msg.role,
      content: msg.content,
      images_json: msg.images ? JSON.stringify(msg.images) : null,
      generated_image: msg.generatedImage || null,
      links_json: msg.links ? JSON.stringify(msg.links) : null,
      created_at: createdAt,
    });
    if (error) throw new Error(error.message);
    await sb
      .from('nas_chats')
      .update({ updated_at: createdAt })
      .eq('id', msg.chatId)
      .eq('user_id', userId);
    return fullMsg;
  }

  localDb.messages[id] = { ...fullMsg, userId };
  if (localDb.chats[msg.chatId]?.userId === userId) {
    localDb.chats[msg.chatId].updatedAt = createdAt;
  }
  saveLocalDb();
  return fullMsg;
}

export async function createScheduledTask(
  userId: string,
  params: { title: string; prompt: string; cadence: string }
): Promise<ScheduledTask> {
  const id = `tsk_${crypto.randomUUID()}`;
  const createdAt = new Date().toISOString();
  const nextRunAt = new Date(Date.now() + DAY_MS).toISOString();
  const task: ScheduledTask = {
    id,
    title: params.title.trim() || 'Scheduled Prompt',
    prompt: params.prompt.trim(),
    cadence: params.cadence || 'Daily',
    nextRunAt,
    active: true,
    lastOutput: null,
    createdAt,
  };

  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from('nas_scheduled_tasks').insert({
      id,
      user_id: userId,
      title: task.title,
      prompt: task.prompt,
      cadence: task.cadence,
      next_run_at: nextRunAt,
      active: true,
      last_output: null,
      created_at: createdAt,
    });
    if (error) throw new Error(error.message);
  } else {
    localDb.tasks[id] = { ...task, userId };
    saveLocalDb();
  }
  return task;
}

export async function saveScheduledTaskOutput(
  userId: string,
  taskId: string,
  output: string
): Promise<ScheduledTask> {
  const nextRunAt = new Date(Date.now() + DAY_MS).toISOString();
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb
      .from('nas_scheduled_tasks')
      .update({ last_output: output, next_run_at: nextRunAt })
      .eq('id', taskId)
      .eq('user_id', userId)
      .select('*')
      .single();
    if (error || !data) throw new Error('Task not found.');
    return {
      id: String(data.id),
      title: String(data.title),
      prompt: String(data.prompt),
      cadence: String(data.cadence),
      nextRunAt: String(data.next_run_at),
      active: Boolean(data.active),
      lastOutput: data.last_output ? String(data.last_output) : null,
      createdAt: String(data.created_at),
    };
  }

  const task = localDb.tasks[taskId];
  if (!task || task.userId !== userId) throw new Error('Task not found.');
  task.lastOutput = output;
  task.nextRunAt = nextRunAt;
  saveLocalDb();
  const { userId: _u, ...rest } = task;
  return rest;
}

export async function deleteScheduledTask(userId: string, taskId: string): Promise<void> {
  const sb = getSupabase();
  if (sb) {
    await sb.from('nas_scheduled_tasks').delete().eq('id', taskId).eq('user_id', userId);
    return;
  }
  if (localDb.tasks[taskId]?.userId === userId) {
    delete localDb.tasks[taskId];
    saveLocalDb();
  }
}

export async function redeemUpgradeCode(userId: string, rawCode: string): Promise<UserProfile> {
  const code = rawCode.trim().toUpperCase();
  if (!code) throw new Error('Please enter a redeem code.');

  const profile = await getUserById(userId);
  if (!profile) throw new Error('User not found.');
  if (profile.isGuest) {
    throw new Error('Please log in or sign up for an account before redeeming an upgrade code.');
  }

  const sb = getSupabase();
  if (sb) {
    const { data: codeRow, error } = await sb
      .from('nas_redeem_codes')
      .select('*')
      .eq('code', code)
      .maybeSingle();
    if (error || !codeRow) throw new Error('Invalid or unknown redeem code.');

    const maxUses = Number(codeRow.max_uses || 1);
    const usesCount = Number(codeRow.uses_count || 0);
    if (usesCount >= maxUses) {
      throw new Error('This redeem code has already reached its usage limit.');
    }

    const durationDays = Number(codeRow.duration_days || 30);
    const expiresAt = new Date(Date.now() + durationDays * DAY_MS).toISOString();
    const tier = codeRow.tier as 'pro' | 'premium';

    await sb
      .from('nas_redeem_codes')
      .update({ uses_count: usesCount + 1 })
      .eq('code', code);

    await sb
      .from('nas_users')
      .update({ tier, tier_expires_at: expiresAt })
      .eq('id', userId);

    return (await getUserById(userId))!;
  }

  const codeRecord = localDb.codes[code];
  if (!codeRecord) throw new Error('Invalid or unknown redeem code.');
  if (codeRecord.usesCount >= codeRecord.maxUses) {
    throw new Error('This redeem code has already reached its usage limit.');
  }

  codeRecord.usesCount += 1;
  const user = localDb.users[userId];
  user.tier = codeRecord.tier;
  user.tierExpiresAt = new Date(Date.now() + codeRecord.durationDays * DAY_MS).toISOString();
  saveLocalDb();
  return toUserProfile(user);
}

// --- Admin Operations ---

export async function listAllUsersAndCodes(): Promise<{
  users: UserProfile[];
  codes: RedeemCode[];
  storageMode: 'supabase' | 'local';
}> {
  const sb = getSupabase();
  if (sb) {
    const [usersRes, codesRes] = await Promise.all([
      sb.from('nas_users').select('*').order('created_at', { ascending: false }).limit(200),
      sb.from('nas_redeem_codes').select('*').order('created_at', { ascending: false }).limit(200),
    ]);

    const users = await Promise.all(
      (usersRes.data || []).map(async (r) => {
        const normalized = await normalizeUserUsageAndTier(mapSupabaseUser(r));
        return toUserProfile(normalized);
      })
    );

    const codes: RedeemCode[] = (codesRes.data || []).map((c) => ({
      code: String(c.code),
      tier: c.tier as 'pro' | 'premium',
      durationDays: Number(c.duration_days || 30),
      maxUses: Number(c.max_uses || 1),
      usesCount: Number(c.uses_count || 0),
      note: String(c.note || ''),
      createdBy: String(c.created_by || ''),
      createdAt: String(c.created_at),
    }));

    return { users, codes, storageMode: 'supabase' };
  }

  const users = await Promise.all(
    Object.values(localDb.users)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(async (u) => toUserProfile(await normalizeUserUsageAndTier(u)))
  );
  const codes = Object.values(localDb.codes).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { users, codes, storageMode: 'local' };
}

export async function adminSetUserTier(
  targetUserId: string,
  tier: 'free' | 'pro' | 'premium',
  durationDays = 30
): Promise<UserProfile> {
  const tierExpiresAt =
    tier === 'free' ? null : new Date(Date.now() + durationDays * DAY_MS).toISOString();

  const sb = getSupabase();
  if (sb) {
    const { error } = await sb
      .from('nas_users')
      .update({ tier, tier_expires_at: tierExpiresAt })
      .eq('id', targetUserId);
    if (error) throw new Error(error.message);
    const updated = await getUserById(targetUserId);
    if (!updated) throw new Error('User not found.');
    return updated;
  }

  const u = localDb.users[targetUserId];
  if (!u) throw new Error('User not found.');
  u.tier = tier;
  u.tierExpiresAt = tierExpiresAt;
  saveLocalDb();
  return toUserProfile(u);
}

export async function adminCreateRedeemCode(params: {
  code?: string;
  tier: 'pro' | 'premium';
  durationDays?: number;
  maxUses?: number;
  note?: string;
  createdBy: string;
}): Promise<RedeemCode> {
  const cleanCode = (
    params.code?.trim().toUpperCase() ||
    `NAS-${params.tier.toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
  ).replace(/[^A-Z0-9_-]/g, '');

  if (!cleanCode) throw new Error('Invalid code format.');

  const record: RedeemCode = {
    code: cleanCode,
    tier: params.tier,
    durationDays: Math.max(1, Math.min(365, params.durationDays || 30)),
    maxUses: Math.max(1, Math.min(10000, params.maxUses || 1)),
    usesCount: 0,
    note: (params.note || '').trim().slice(0, 140),
    createdBy: params.createdBy,
    createdAt: new Date().toISOString(),
  };

  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from('nas_redeem_codes').insert({
      code: record.code,
      tier: record.tier,
      duration_days: record.durationDays,
      max_uses: record.maxUses,
      uses_count: 0,
      note: record.note,
      created_by: record.createdBy,
      created_at: record.createdAt,
    });
    if (error) throw new Error(error.message);
    return record;
  }

  if (localDb.codes[record.code]) {
    throw new Error('That redeem code already exists.');
  }
  localDb.codes[record.code] = record;
  saveLocalDb();
  return record;
}

export async function adminDeleteRedeemCode(code: string): Promise<void> {
  const cleanCode = code.trim().toUpperCase();
  const sb = getSupabase();
  if (sb) {
    await sb.from('nas_redeem_codes').delete().eq('code', cleanCode);
    return;
  }
  delete localDb.codes[cleanCode];
  saveLocalDb();
}

export async function adminResetUserCredits(targetUserId: string): Promise<UserProfile> {
  const now = new Date().toISOString();
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb
      .from('nas_users')
      .update({
        daily_texts: 0,
        daily_photos_sent: 0,
        daily_photos_generated: 0,
        daily_voice_calls: 0,
        usage_reset_at: now,
      })
      .eq('id', targetUserId);
    if (error) throw new Error(error.message);
    const updated = await getUserById(targetUserId);
    if (!updated) throw new Error('User not found.');
    return updated;
  }

  const u = localDb.users[targetUserId];
  if (!u) throw new Error('User not found.');
  u.dailyTexts = 0;
  u.dailyPhotosSent = 0;
  u.dailyPhotosGenerated = 0;
  u.dailyVoiceCalls = 0;
  u.usageResetAt = now;
  saveLocalDb();
  return toUserProfile(u);
}

// --- Site Settings & Staff Password Helpers ---

async function readStoredSiteSettings(): Promise<StoredSiteSettings> {
  const sb = getSupabase();
  if (sb) {
    try {
      const { data, error } = await sb
        .from('nas_site_settings')
        .select('*')
        .eq('id', 'global')
        .maybeSingle();
      if (!error && data) {
        const mapped: StoredSiteSettings = {
          sitePaused: Boolean(data.site_paused),
          aiPaused: Boolean(data.ai_paused),
          pauseMessage: String(data.pause_message || ''),
          refreshVersion: Number(data.refresh_version || 0),
          staffPasswordHash: data.staff_password_hash ? String(data.staff_password_hash) : null,
        };
        localDb.siteSettings = mapped;
        return mapped;
      }
    } catch {
      // Fallback to local memory/store if nas_site_settings table does not exist yet
    }
  }
  return { ...DEFAULT_SITE_SETTINGS, ...localDb.siteSettings };
}

async function persistStoredSiteSettings(next: StoredSiteSettings): Promise<void> {
  localDb.siteSettings = next;
  saveLocalDb();

  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from('nas_site_settings').upsert({
      id: 'global',
      site_paused: next.sitePaused,
      ai_paused: next.aiPaused,
      pause_message: next.pauseMessage,
      refresh_version: next.refreshVersion,
      staff_password_hash: next.staffPasswordHash,
      updated_at: new Date().toISOString(),
    });
    if (error) {
      throw new Error(
        error.message.includes('nas_site_settings')
          ? 'Please run the updated Supabase SQL schema in the Admin tab to sync site controls online.'
          : error.message
      );
    }
  }
}

export async function getSiteSettings(): Promise<SiteSettings> {
  const stored = await readStoredSiteSettings();
  return {
    sitePaused: stored.sitePaused,
    aiPaused: stored.aiPaused,
    pauseMessage: stored.pauseMessage,
    refreshVersion: stored.refreshVersion,
  };
}

export async function updateSiteSettings(patch: {
  sitePaused?: boolean;
  aiPaused?: boolean;
  pauseMessage?: string;
}): Promise<SiteSettings> {
  const current = await readStoredSiteSettings();
  const next: StoredSiteSettings = {
    ...current,
    sitePaused: patch.sitePaused !== undefined ? Boolean(patch.sitePaused) : current.sitePaused,
    aiPaused: patch.aiPaused !== undefined ? Boolean(patch.aiPaused) : current.aiPaused,
    pauseMessage:
      patch.pauseMessage !== undefined
        ? patch.pauseMessage.trim().slice(0, 240)
        : current.pauseMessage,
  };
  await persistStoredSiteSettings(next);
  return {
    sitePaused: next.sitePaused,
    aiPaused: next.aiPaused,
    pauseMessage: next.pauseMessage,
    refreshVersion: next.refreshVersion,
  };
}

export async function bumpSiteRefreshVersion(): Promise<SiteSettings> {
  const current = await readStoredSiteSettings();
  const nextVersion = Math.max(Date.now(), current.refreshVersion + 1);
  const next: StoredSiteSettings = {
    ...current,
    refreshVersion: nextVersion,
  };
  await persistStoredSiteSettings(next);
  return {
    sitePaused: next.sitePaused,
    aiPaused: next.aiPaused,
    pauseMessage: next.pauseMessage,
    refreshVersion: next.refreshVersion,
  };
}

export async function resetWebsiteState(): Promise<SiteSettings> {
  const current = await readStoredSiteSettings();
  const now = new Date().toISOString();
  const nextVersion = Math.max(Date.now(), current.refreshVersion + 1);

  const sb = getSupabase();
  if (sb) {
    await sb.from('nas_messages').delete().neq('id', '');
    await sb.from('nas_chats').delete().neq('id', '');
    await sb.from('nas_projects').delete().neq('id', '');
    await sb.from('nas_scheduled_tasks').delete().neq('id', '');
    await sb.from('nas_users').delete().eq('is_guest', true);
    await sb
      .from('nas_users')
      .update({
        daily_texts: 0,
        daily_photos_sent: 0,
        daily_photos_generated: 0,
        daily_voice_calls: 0,
        usage_reset_at: now,
      })
      .neq('id', '');
  }

  localDb.projects = {};
  localDb.chats = {};
  localDb.messages = {};
  localDb.tasks = {};
  for (const [uid, user] of Object.entries(localDb.users)) {
    if (user.isGuest) {
      delete localDb.users[uid];
    } else {
      user.dailyTexts = 0;
      user.dailyPhotosSent = 0;
      user.dailyPhotosGenerated = 0;
      user.dailyVoiceCalls = 0;
      user.usageResetAt = now;
    }
  }

  const nextSettings: StoredSiteSettings = {
    sitePaused: false,
    aiPaused: false,
    pauseMessage: '',
    refreshVersion: nextVersion,
    staffPasswordHash: current.staffPasswordHash,
  };
  await persistStoredSiteSettings(nextSettings);

  return {
    sitePaused: nextSettings.sitePaused,
    aiPaused: nextSettings.aiPaused,
    pauseMessage: nextSettings.pauseMessage,
    refreshVersion: nextSettings.refreshVersion,
  };
}

export async function getStaffPasswordStatus(): Promise<{
  configured: boolean;
  authSource: 'env' | 'claimed' | 'unconfigured';
}> {
  if (process.env.STAFF_PASSWORD?.trim()) {
    return { configured: true, authSource: 'env' };
  }
  const current = await readStoredSiteSettings();
  if (current.staffPasswordHash) {
    return { configured: true, authSource: 'claimed' };
  }
  return { configured: false, authSource: 'unconfigured' };
}

export async function claimInitialStaffPassword(password: string): Promise<void> {
  if (process.env.STAFF_PASSWORD?.trim()) {
    throw new Error('Staff password is already configured in environment secrets.');
  }
  const trimmed = password.trim();
  if (trimmed.length < 4) {
    throw new Error('Staff password must be at least 4 characters.');
  }
  const current = await readStoredSiteSettings();
  if (current.staffPasswordHash) {
    throw new Error('Staff password has already been claimed.');
  }
  const next: StoredSiteSettings = {
    ...current,
    staffPasswordHash: hashPassword(trimmed),
  };
  await persistStoredSiteSettings(next);
}

export async function verifyStaffPasswordAttempt(password: string): Promise<boolean> {
  const envPassword = process.env.STAFF_PASSWORD?.trim();
  if (envPassword) {
    const a = crypto.createHash('sha256').update(password).digest();
    const b = crypto.createHash('sha256').update(envPassword).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const current = await readStoredSiteSettings();
  return verifyPassword(password, current.staffPasswordHash);
}
