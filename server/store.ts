import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isAdminEmail, TIER_LIMITS } from './config.js';
import type {
  AdminChatSummary,
  AuthLogEntry,
  ChatMessage,
  ChatSession,
  GeneratedImageItem,
  LinkContextItem,
  Project,
  RedeemCode,
  ScheduledTask,
  SiteSettings,
  StaffRole,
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
  banned?: boolean;
  bannedAt?: string | null;
  bannedReason?: string | null;
  kickedAt?: string | null;
  sessionVersion?: number;
  createdAt: string;
}

interface StoredSiteSettings extends SiteSettings {
  staffPasswordHash: string | null;
  rolePasswordHashes?: Partial<Record<StaffRole, string>>;
}

const DEFAULT_SITE_SETTINGS: StoredSiteSettings = {
  sitePaused: false,
  aiPaused: false,
  pauseMessage: '',
  refreshVersion: 0,
  staffPasswordHash: null,
  rolePasswordHashes: {},
};

interface LocalDbSchema {
  users: Record<string, StoredUserRecord>;
  projects: Record<string, Project & { userId: string }>;
  chats: Record<string, ChatSession & { userId: string }>;
  messages: Record<string, ChatMessage & { userId: string }>;
  tasks: Record<string, ScheduledTask & { userId: string }>;
  codes: Record<string, RedeemCode>;
  authLogs: AuthLogEntry[];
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
        authLogs: Array.isArray(parsed.authLogs) ? parsed.authLogs : [],
        siteSettings: {
          ...DEFAULT_SITE_SETTINGS,
          ...(parsed.siteSettings || {}),
          rolePasswordHashes: {
            ...(parsed.siteSettings?.rolePasswordHashes || {}),
          },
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
    authLogs: [],
    siteSettings: { ...DEFAULT_SITE_SETTINGS, rolePasswordHashes: {} },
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

export function createSessionToken(userId: string, sessionVersion = 1): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, sv: sessionVersion, exp: Date.now() + SESSION_TTL_MS }),
    'utf-8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionPayload(
  token: string | undefined | null
): { userId: string; sessionVersion: number } | null {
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
      sv?: number;
      exp?: number;
    };
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return {
      userId: parsed.uid,
      sessionVersion: typeof parsed.sv === 'number' ? parsed.sv : 1,
    };
  } catch {
    return null;
  }
}

export function verifySessionToken(token: string | undefined | null): string | null {
  return verifySessionPayload(token)?.userId || null;
}

const STAFF_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export function createStaffToken(role: StaffRole = 'owner'): string {
  const payload = Buffer.from(
    JSON.stringify({ purpose: 'staff', role, exp: Date.now() + STAFF_SESSION_TTL_MS }),
    'utf-8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyStaffTokenPayload(
  token: string | undefined | null
): { role: StaffRole } | null {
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
      purpose?: string;
      role?: string;
      exp?: number;
    };
    if (parsed.purpose !== 'staff' || !parsed.exp || parsed.exp < Date.now()) return null;
    const role: StaffRole =
      parsed.role === 'admin' || parsed.role === 'high_rank' || parsed.role === 'owner'
        ? parsed.role
        : 'owner';
    return { role };
  } catch {
    return null;
  }
}

export function verifyStaffToken(token: string | undefined | null): boolean {
  return Boolean(verifyStaffTokenPayload(token));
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
    banned: Boolean(record.banned),
    bannedReason: record.bannedReason ?? null,
    kickedAt: record.kickedAt ?? null,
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
    banned: Boolean(row.banned),
    bannedAt: row.banned_at ? String(row.banned_at) : null,
    bannedReason: row.banned_reason ? String(row.banned_reason) : null,
    kickedAt: row.kicked_at ? String(row.kicked_at) : null,
    sessionVersion: Number(row.session_version || 1),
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

export async function getUserSessionState(userId: string): Promise<{
  exists: boolean;
  banned: boolean;
  bannedReason: string | null;
  sessionVersion: number;
  profile: UserProfile | null;
}> {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.from('nas_users').select('*').eq('id', userId).maybeSingle();
    if (error || !data) {
      return { exists: false, banned: false, bannedReason: null, sessionVersion: 1, profile: null };
    }
    const mapped = mapSupabaseUser(data);
    const normalized = await normalizeUserUsageAndTier(mapped);
    return {
      exists: true,
      banned: Boolean(normalized.banned),
      bannedReason: normalized.bannedReason ?? null,
      sessionVersion: normalized.sessionVersion || 1,
      profile: toUserProfile(normalized),
    };
  }

  const found = localDb.users[userId];
  if (!found) {
    return { exists: false, banned: false, bannedReason: null, sessionVersion: 1, profile: null };
  }
  const normalized = await normalizeUserUsageAndTier(found);
  return {
    exists: true,
    banned: Boolean(normalized.banned),
    bannedReason: normalized.bannedReason ?? null,
    sessionVersion: normalized.sessionVersion || 1,
    profile: toUserProfile(normalized),
  };
}

export async function getUserById(userId: string): Promise<UserProfile | null> {
  const state = await getUserSessionState(userId);
  return state.profile;
}

async function recordAuthLog(entry: Omit<AuthLogEntry, 'id' | 'createdAt'>): Promise<void> {
  const logItem: AuthLogEntry = {
    id: `log_${crypto.randomUUID()}`,
    userId: entry.userId,
    email: entry.email,
    name: entry.name,
    event: entry.event,
    createdAt: new Date().toISOString(),
  };

  localDb.authLogs = [logItem, ...(localDb.authLogs || [])].slice(0, 500);
  saveLocalDb();

  const sb = getSupabase();
  if (sb) {
    try {
      await sb.from('nas_auth_logs').insert({
        id: logItem.id,
        user_id: logItem.userId,
        email: logItem.email,
        name: logItem.name,
        event: logItem.event,
        created_at: logItem.createdAt,
      });
    } catch {
      // Ignore if nas_auth_logs has not been migrated yet
    }
  }
}

export async function listAuthLogs(limit = 150): Promise<AuthLogEntry[]> {
  const sb = getSupabase();
  if (sb) {
    try {
      const { data, error } = await sb
        .from('nas_auth_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (!error && data) {
        return data.map((r) => ({
          id: String(r.id),
          userId: String(r.user_id),
          email: r.email ? String(r.email) : null,
          name: String(r.name || 'Account User'),
          event: (r.event as 'login' | 'signup' | 'guest') || 'login',
          createdAt: String(r.created_at),
        }));
      }
    } catch {
      // Fallback to localDb.authLogs
    }
  }
  return (localDb.authLogs || []).slice(0, limit);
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
    await recordAuthLog({ userId: id, email: normalizedEmail, name: cleanName, event: 'signup' });
    return { user, token: createSessionToken(id, 1) };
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
    sessionVersion: 1,
    createdAt: now,
  };
  localDb.users[id] = record;
  saveLocalDb();
  await recordAuthLog({ userId: id, email: normalizedEmail, name: cleanName, event: 'signup' });
  return { user: toUserProfile(record), token: createSessionToken(id, 1) };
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

  if (record.banned) {
    throw new Error(
      record.bannedReason
        ? `Your account has been banned: ${record.bannedReason}`
        : 'Your account has been banned by the owner.'
    );
  }

  const normalized = await normalizeUserUsageAndTier(record);
  await recordAuthLog({
    userId: normalized.id,
    email: normalized.email,
    name: normalized.name,
    event: 'login',
  });
  return {
    user: toUserProfile(normalized),
    token: createSessionToken(normalized.id, normalized.sessionVersion || 1),
  };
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
    sessionVersion: 1,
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

  await recordAuthLog({ userId: id, email: null, name: record.name, event: 'guest' });
  return { user: toUserProfile(record), token: createSessionToken(id, 1) };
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

function parseNasFiveDigitTier(code: string): 'pro' | 'premium' | null {
  const match = code.match(/^NAS-(\d{5})$/);
  if (!match) return null;
  const sum = match[1].split('').reduce((acc, ch) => acc + Number(ch), 0);
  if (sum === 25) return 'pro';
  if (sum === 35) return 'premium';
  return null;
}

export async function redeemUpgradeCode(userId: string, rawCode: string): Promise<UserProfile> {
  const code = rawCode.trim().toUpperCase();
  if (!code) throw new Error('Please enter a redeem code.');

  const profile = await getUserById(userId);
  if (!profile) throw new Error('User not found.');

  const sb = getSupabase();

  if (/^NAS-\d{5}$/.test(code)) {
    const unlockedTier = parseNasFiveDigitTier(code);
    if (!unlockedTier) {
      throw new Error('Invalid redeem code. Please check your code and try again.');
    }
    const expiresAt = new Date(Date.now() + 30 * DAY_MS).toISOString();

    if (sb) {
      const { error } = await sb
        .from('nas_users')
        .update({ tier: unlockedTier, tier_expires_at: expiresAt })
        .eq('id', userId);
      if (error) throw new Error(error.message);
      return (await getUserById(userId))!;
    }

    const user = localDb.users[userId];
    user.tier = unlockedTier;
    user.tierExpiresAt = expiresAt;
    saveLocalDb();
    return toUserProfile(user);
  }

  if (sb) {
    const { data: codeRow, error } = await sb
      .from('nas_redeem_codes')
      .select('*')
      .eq('code', code)
      .maybeSingle();
    if (error || !codeRow) {
      throw new Error('Invalid redeem code. Codes must start with NAS- followed by 5 digits (e.g. NAS-47583).');
    }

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
  if (!codeRecord) {
    throw new Error('Invalid redeem code. Codes must start with NAS- followed by 5 digits (e.g. NAS-47583).');
  }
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

// --- Kick / Ban & All-Chats Moderation ---

export async function kickUser(targetUserId: string): Promise<UserProfile> {
  const now = new Date().toISOString();
  const sb = getSupabase();
  if (sb) {
    const { data: row, error: fetchErr } = await sb
      .from('nas_users')
      .select('session_version')
      .eq('id', targetUserId)
      .maybeSingle();
    if (fetchErr || !row) throw new Error('User not found.');
    const nextVersion = Number(row.session_version || 1) + 1;
    const { error } = await sb
      .from('nas_users')
      .update({ session_version: nextVersion, kicked_at: now })
      .eq('id', targetUserId);
    if (error) {
      throw new Error(
        error.message.includes('session_version') || error.message.includes('kicked_at')
          ? 'Please run the updated Supabase SQL schema in the Admin tab to enable Kick/Ban online.'
          : error.message
      );
    }
    const updated = await getUserById(targetUserId);
    if (!updated) throw new Error('User not found.');
    return updated;
  }

  const u = localDb.users[targetUserId];
  if (!u) throw new Error('User not found.');
  u.sessionVersion = (u.sessionVersion || 1) + 1;
  u.kickedAt = now;
  saveLocalDb();
  return toUserProfile(u);
}

export async function banUser(targetUserId: string, reason = ''): Promise<UserProfile> {
  const now = new Date().toISOString();
  const cleanReason = reason.trim().slice(0, 180) || 'Banned by owner';
  const sb = getSupabase();
  if (sb) {
    const { data: row, error: fetchErr } = await sb
      .from('nas_users')
      .select('email, session_version')
      .eq('id', targetUserId)
      .maybeSingle();
    if (fetchErr || !row) throw new Error('User not found.');
    if (isAdminEmail(row.email ? String(row.email) : null)) {
      throw new Error('Cannot ban the primary studio owner email.');
    }
    const nextVersion = Number(row.session_version || 1) + 1;
    const { error } = await sb
      .from('nas_users')
      .update({
        banned: true,
        banned_at: now,
        banned_reason: cleanReason,
        session_version: nextVersion,
      })
      .eq('id', targetUserId);
    if (error) {
      throw new Error(
        error.message.includes('banned')
          ? 'Please run the updated Supabase SQL schema in the Admin tab to enable Kick/Ban online.'
          : error.message
      );
    }
    const updated = await getUserById(targetUserId);
    if (!updated) throw new Error('User not found.');
    return updated;
  }

  const u = localDb.users[targetUserId];
  if (!u) throw new Error('User not found.');
  if (isAdminEmail(u.email)) {
    throw new Error('Cannot ban the primary studio owner email.');
  }
  u.banned = true;
  u.bannedAt = now;
  u.bannedReason = cleanReason;
  u.sessionVersion = (u.sessionVersion || 1) + 1;
  saveLocalDb();
  return toUserProfile(u);
}

export async function unbanUser(targetUserId: string): Promise<UserProfile> {
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb
      .from('nas_users')
      .update({ banned: false, banned_at: null, banned_reason: null })
      .eq('id', targetUserId);
    if (error) throw new Error(error.message);
    const updated = await getUserById(targetUserId);
    if (!updated) throw new Error('User not found.');
    return updated;
  }

  const u = localDb.users[targetUserId];
  if (!u) throw new Error('User not found.');
  u.banned = false;
  u.bannedAt = null;
  u.bannedReason = null;
  saveLocalDb();
  return toUserProfile(u);
}

export async function listAllChatsForOwner(): Promise<AdminChatSummary[]> {
  const sb = getSupabase();
  if (sb) {
    const [chatsRes, usersRes, msgsRes] = await Promise.all([
      sb.from('nas_chats').select('*').order('updated_at', { ascending: false }).limit(200),
      sb.from('nas_users').select('id, name, email, is_guest').limit(300),
      sb.from('nas_messages').select('chat_id').limit(2000),
    ]);
    const userMap = new Map<
      string,
      { name: string; email: string | null; isGuest: boolean }
    >();
    for (const u of usersRes.data || []) {
      userMap.set(String(u.id), {
        name: String(u.name || 'User'),
        email: u.email ? String(u.email) : null,
        isGuest: Boolean(u.is_guest),
      });
    }
    const counts = new Map<string, number>();
    for (const m of msgsRes.data || []) {
      const cid = String(m.chat_id);
      counts.set(cid, (counts.get(cid) || 0) + 1);
    }
    return (chatsRes.data || []).map((c) => {
      const uid = String(c.user_id);
      const u = userMap.get(uid);
      return {
        id: String(c.id),
        userId: uid,
        userName: u?.name || 'Unknown User',
        userEmail: u?.email || null,
        isGuest: Boolean(u?.isGuest),
        title: String(c.title || 'New chat'),
        messageCount: counts.get(String(c.id)) || 0,
        createdAt: String(c.created_at),
        updatedAt: String(c.updated_at),
      };
    });
  }

  const msgCounts = new Map<string, number>();
  for (const m of Object.values(localDb.messages)) {
    msgCounts.set(m.chatId, (msgCounts.get(m.chatId) || 0) + 1);
  }

  return Object.values(localDb.chats)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((c) => {
      const u = localDb.users[c.userId];
      return {
        id: c.id,
        userId: c.userId,
        userName: u?.name || 'Unknown User',
        userEmail: u?.email || null,
        isGuest: Boolean(u?.isGuest),
        title: c.title || 'New chat',
        messageCount: msgCounts.get(c.id) || 0,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      };
    });
}

export async function getAnyChatMessagesForOwner(chatId: string): Promise<{
  chat: AdminChatSummary;
  messages: ChatMessage[];
}> {
  const sb = getSupabase();
  if (sb) {
    const { data: chatRow, error: chatErr } = await sb
      .from('nas_chats')
      .select('*')
      .eq('id', chatId)
      .maybeSingle();
    if (chatErr || !chatRow) throw new Error('Chat not found.');
    const [userRes, msgsRes] = await Promise.all([
      sb
        .from('nas_users')
        .select('id, name, email, is_guest')
        .eq('id', String(chatRow.user_id))
        .maybeSingle(),
      sb
        .from('nas_messages')
        .select('*')
        .eq('chat_id', chatId)
        .order('created_at', { ascending: true }),
    ]);
    const messages: ChatMessage[] = (msgsRes.data || []).map((m) => ({
      id: String(m.id),
      chatId: String(m.chat_id),
      role: m.role as 'user' | 'assistant',
      content: String(m.content || ''),
      images: m.images_json ? (JSON.parse(String(m.images_json)) as UploadedImage[]) : undefined,
      generatedImage: m.generated_image ? String(m.generated_image) : null,
      links: m.links_json ? (JSON.parse(String(m.links_json)) as LinkContextItem[]) : undefined,
      createdAt: String(m.created_at),
    }));
    return {
      chat: {
        id: String(chatRow.id),
        userId: String(chatRow.user_id),
        userName: userRes.data?.name ? String(userRes.data.name) : 'Unknown User',
        userEmail: userRes.data?.email ? String(userRes.data.email) : null,
        isGuest: Boolean(userRes.data?.is_guest),
        title: String(chatRow.title || 'New chat'),
        messageCount: messages.length,
        createdAt: String(chatRow.created_at),
        updatedAt: String(chatRow.updated_at),
      },
      messages,
    };
  }

  const chat = localDb.chats[chatId];
  if (!chat) throw new Error('Chat not found.');
  const u = localDb.users[chat.userId];
  const messages = Object.values(localDb.messages)
    .filter((m) => m.chatId === chatId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(({ userId: _u, ...rest }) => rest);

  return {
    chat: {
      id: chat.id,
      userId: chat.userId,
      userName: u?.name || 'Unknown User',
      userEmail: u?.email || null,
      isGuest: Boolean(u?.isGuest),
      title: chat.title || 'New chat',
      messageCount: messages.length,
      createdAt: chat.createdAt,
      updatedAt: chat.updatedAt,
    },
    messages,
  };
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
        let roleHashes: Partial<Record<StaffRole, string>> = {};
        if (data.role_hashes_json) {
          try {
            roleHashes = JSON.parse(String(data.role_hashes_json)) as Partial<
              Record<StaffRole, string>
            >;
          } catch {
            roleHashes = {};
          }
        }
        const mapped: StoredSiteSettings = {
          sitePaused: Boolean(data.site_paused),
          aiPaused: Boolean(data.ai_paused),
          pauseMessage: String(data.pause_message || ''),
          refreshVersion: Number(data.refresh_version || 0),
          staffPasswordHash: data.staff_password_hash ? String(data.staff_password_hash) : null,
          rolePasswordHashes: roleHashes,
        };
        localDb.siteSettings = mapped;
        return mapped;
      }
    } catch {
      // Fallback to local memory/store if nas_site_settings table does not exist yet
    }
  }
  return {
    ...DEFAULT_SITE_SETTINGS,
    ...localDb.siteSettings,
    rolePasswordHashes: { ...(localDb.siteSettings?.rolePasswordHashes || {}) },
  };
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
      role_hashes_json: JSON.stringify(next.rolePasswordHashes || {}),
      updated_at: new Date().toISOString(),
    });
    if (error) {
      throw new Error(
        error.message.includes('nas_site_settings') || error.message.includes('role_hashes_json')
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
    try {
      await sb.from('nas_auth_logs').delete().neq('id', '');
    } catch {
      // Ignore if not migrated
    }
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
  localDb.authLogs = [];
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
    rolePasswordHashes: current.rolePasswordHashes || {},
  };
  await persistStoredSiteSettings(nextSettings);

  return {
    sitePaused: nextSettings.sitePaused,
    aiPaused: nextSettings.aiPaused,
    pauseMessage: nextSettings.pauseMessage,
    refreshVersion: nextSettings.refreshVersion,
  };
}

function timingSafeCompareString(input: string, secret: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

export async function getStaffPasswordStatus(): Promise<{
  configured: boolean;
  configuredRoles: Record<StaffRole, boolean>;
}> {
  const current = await readStoredSiteSettings();
  const hashes = current.rolePasswordHashes || {};
  const adminOk = Boolean(
    process.env.STAFF_ADMIN_PASSWORD?.trim() ||
      process.env.STAFF_PASSWORD?.trim() ||
      hashes.admin ||
      current.staffPasswordHash
  );
  const highRankOk = Boolean(process.env.STAFF_HIGH_RANK_PASSWORD?.trim() || hashes.high_rank);
  const ownerOk = Boolean(process.env.STAFF_OWNER_PASSWORD?.trim() || hashes.owner);

  return {
    configured: adminOk || highRankOk || ownerOk,
    configuredRoles: {
      admin: adminOk,
      high_rank: highRankOk,
      owner: ownerOk,
    },
  };
}

export async function claimInitialStaffPasswords(passcodes: {
  password?: string;
  adminCode?: string;
  highRankCode?: string;
  ownerCode?: string;
}): Promise<StaffRole> {
  const current = await readStoredSiteSettings();
  const existingHashes = current.rolePasswordHashes || {};
  const status = await getStaffPasswordStatus();
  if (status.configured) {
    throw new Error('Staff passcodes are already configured.');
  }

  const nextHashes: Partial<Record<StaffRole, string>> = { ...existingHashes };

  if (passcodes.adminCode || passcodes.highRankCode || passcodes.ownerCode) {
    const a = passcodes.adminCode?.trim() || '';
    const h = passcodes.highRankCode?.trim() || '';
    const o = passcodes.ownerCode?.trim() || '';
    if (a && a.length < 4) throw new Error('Admin passcode must be at least 4 characters.');
    if (h && h.length < 4) throw new Error('High rank passcode must be at least 4 characters.');
    if (o && o.length < 4) throw new Error('Owner passcode must be at least 4 characters.');
    if (!a && !h && !o) {
      throw new Error('Please enter at least one passcode.');
    }
    if (a) nextHashes.admin = hashPassword(a);
    if (h) nextHashes.high_rank = hashPassword(h);
    if (o) nextHashes.owner = hashPassword(o);
    const nextSettings: StoredSiteSettings = {
      ...current,
      staffPasswordHash: nextHashes.admin || current.staffPasswordHash,
      rolePasswordHashes: nextHashes,
    };
    await persistStoredSiteSettings(nextSettings);
    return o ? 'owner' : h ? 'high_rank' : 'admin';
  }

  const single = passcodes.password?.trim() || '';
  if (single.length < 4) {
    throw new Error('Staff passcode must be at least 4 characters.');
  }
  nextHashes.owner = hashPassword(single);
  const nextSettings: StoredSiteSettings = {
    ...current,
    staffPasswordHash: hashPassword(single),
    rolePasswordHashes: nextHashes,
  };
  await persistStoredSiteSettings(nextSettings);
  return 'owner';
}

export async function verifyStaffPasswordAttempt(password: string): Promise<StaffRole | null> {
  const current = await readStoredSiteSettings();
  const hashes = current.rolePasswordHashes || {};

  // Check highest privilege first: Owner -> High Rank -> Admin
  const envOwner = process.env.STAFF_OWNER_PASSWORD?.trim();
  if (envOwner && timingSafeCompareString(password, envOwner)) return 'owner';
  if (hashes.owner && verifyPassword(password, hashes.owner)) return 'owner';

  const envHighRank = process.env.STAFF_HIGH_RANK_PASSWORD?.trim();
  if (envHighRank && timingSafeCompareString(password, envHighRank)) return 'high_rank';
  if (hashes.high_rank && verifyPassword(password, hashes.high_rank)) return 'high_rank';

  const envAdmin = process.env.STAFF_ADMIN_PASSWORD?.trim() || process.env.STAFF_PASSWORD?.trim();
  if (envAdmin && timingSafeCompareString(password, envAdmin)) return 'admin';
  if (hashes.admin && verifyPassword(password, hashes.admin)) return 'admin';
  if (current.staffPasswordHash && verifyPassword(password, current.staffPasswordHash)) {
    return 'admin';
  }

  return null;
}
