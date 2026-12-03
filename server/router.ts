import fs from 'fs';
import path from 'path';
import type { IncomingMessage, ServerResponse } from 'http';
import { SUPABASE_SCHEMA_SQL } from './config.js';
import {
  generateChatReply,
  generateImageAsset,
  runScheduledPrompt,
  shouldGenerateImage,
} from './gemini.js';
import { fetchLinksWithJina } from './linkReader.js';
import {
  addChatMessage,
  adminCreateRedeemCode,
  adminDeleteRedeemCode,
  adminResetUserCredits,
  adminSetUserTier,
  banUser,
  bumpSiteRefreshVersion,
  checkAndIncrementUsage,
  claimInitialStaffPasswords,
  createChat,
  createGuestSession,
  createProject,
  createScheduledTask,
  createStaffToken,
  deleteChat,
  deleteProject,
  deleteScheduledTask,
  getAnyChatMessagesForOwner,
  getChatMessages,
  getSiteSettings,
  getStaffPasswordStatus,
  getStorageMode,
  getUserSessionState,
  getUserWorkspace,
  kickUser,
  listAllChatsForOwner,
  listAllUsersAndCodes,
  listAuthLogs,
  loginUser,
  redeemUpgradeCode,
  registerUser,
  resetWebsiteState,
  saveScheduledTaskOutput,
  unbanUser,
  updateChat,
  updateSiteSettings,
  verifySessionPayload,
  verifyStaffPasswordAttempt,
  verifyStaffTokenPayload,
} from './store.js';
import type { StaffRole, UploadedImage, UserProfile } from '../src/types.js';

export interface ApiRequest extends IncomingMessage {
  body?: unknown;
  query?: Record<string, unknown>;
  originalUrl?: string;
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const SESSION_COOKIE_NAME = 'nas_session';
export const STAFF_COOKIE_NAME = 'nas_staff_session';
const THIRTY_DAYS_SEC = 30 * 24 * 60 * 60;
const TWELVE_HOURS_SEC = 12 * 60 * 60;

export function parseCookieValue(cookieHeader: string | undefined, name: string): string {
  if (!cookieHeader) return '';
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(eqIdx + 1).trim());
    }
  }
  return '';
}

function setSessionCookie(res: ServerResponse, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${THIRTY_DAYS_SEC}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function clearSessionCookie(res: ServerResponse): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function setStaffCookie(res: ServerResponse, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `${STAFF_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${TWELVE_HOURS_SEC}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function clearStaffCookie(res: ServerResponse): void {
  res.setHeader(
    'Set-Cookie',
    `${STAFF_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function getHeaderString(req: IncomingMessage, headerName: string): string {
  const val = req.headers[headerName.toLowerCase()];
  if (Array.isArray(val)) return val[0] || '';
  return typeof val === 'string' ? val : '';
}

function passesCookieCsrfCheck(req: IncomingMessage): boolean {
  const method = (req.method || 'GET').toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;
  if (getHeaderString(req, 'x-requested-with')) return true;
  const originHeader = getHeaderString(req, 'origin');
  const rawHost = getHeaderString(req, 'x-forwarded-host') || getHeaderString(req, 'host');
  const hostHeader = rawHost.split(',')[0].trim();
  if (originHeader && hostHeader) {
    try {
      const originHost = new URL(originHeader).host;
      return originHost === hostHeader;
    } catch {
      return false;
    }
  }
  return false;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  if (res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function getApiPathname(req: ApiRequest): string {
  const rawUrl = req.originalUrl || req.url || '/';
  const parsed = new URL(rawUrl, 'http://localhost');
  const queryPathRaw = req.query?.__path;
  const queryPath = Array.isArray(queryPathRaw) ? queryPathRaw[0] : queryPathRaw;
  const rewrittenPath =
    parsed.searchParams.get('__path') ?? (typeof queryPath === 'string' ? queryPath : null);
  if (rewrittenPath !== null) {
    const cleaned = rewrittenPath.replace(/^\/+/, '');
    return cleaned ? `/api/${cleaned}`.replace(/\/+$/, '') : '/api';
  }
  return parsed.pathname.replace(/\/+$/, '') || '/';
}

async function readJsonBody(req: ApiRequest): Promise<Record<string, unknown>> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return req.body as Record<string, unknown>;
    }
    if (typeof req.body === 'string') {
      try {
        const parsed = JSON.parse(req.body);
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      } catch {
        throw new HttpError(400, 'Invalid JSON request body.');
      }
    }
    if (Buffer.isBuffer(req.body)) {
      try {
        const parsed = JSON.parse(req.body.toString('utf-8'));
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      } catch {
        throw new HttpError(400, 'Invalid JSON request body.');
      }
    }
  }

  if (req.readableEnded) {
    return {};
  }

  const maxBytes = 25 * 1024 * 1024;
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk as Uint8Array);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw new HttpError(413, 'Request payload too large.');
    }
    chunks.push(buf);
  }

  if (chunks.length === 0) return {};
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  if (!raw) return {};

  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    throw new HttpError(400, 'Invalid JSON request body.');
  }
}

async function authenticateRequest(req: ApiRequest): Promise<{ user: UserProfile; token: string }> {
  const authHeader = getHeaderString(req, 'authorization');
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const cookieToken = parseCookieValue(getHeaderString(req, 'cookie'), SESSION_COOKIE_NAME);
  const token = bearerToken || cookieToken;
  const usingCookieOnly = !bearerToken && Boolean(cookieToken);

  if (usingCookieOnly && !passesCookieCsrfCheck(req)) {
    throw new HttpError(403, 'Cross-site request blocked.');
  }

  const parsed = verifySessionPayload(token);
  if (!parsed) {
    throw new HttpError(401, 'Authentication required. Please log in or continue as guest.');
  }

  const state = await getUserSessionState(parsed.userId);
  if (!state.exists || !state.profile) {
    throw new HttpError(401, 'Session expired. Please sign in again.');
  }
  if (state.banned) {
    throw new HttpError(
      403,
      state.bannedReason
        ? `Your account has been banned: ${state.bannedReason}`
        : 'Your account has been banned by the owner.'
    );
  }
  if (state.sessionVersion !== parsed.sessionVersion) {
    throw new HttpError(401, 'You were kicked by staff. Please sign in again.');
  }

  return { user: state.profile, token };
}

const ROLE_LEVEL: Record<StaffRole, number> = {
  admin: 1,
  high_rank: 2,
  owner: 3,
};

function getStaffSession(req: ApiRequest): { token: string; role: StaffRole } | null {
  const headerToken = getHeaderString(req, 'x-staff-token').trim();
  const cookieToken = parseCookieValue(getHeaderString(req, 'cookie'), STAFF_COOKIE_NAME);
  const token = headerToken || cookieToken;
  const usingCookieOnly = !headerToken && Boolean(cookieToken);
  if (usingCookieOnly && !passesCookieCsrfCheck(req)) return null;
  const payload = verifyStaffTokenPayload(token);
  if (!payload) return null;
  return { token, role: payload.role };
}

function hasStaffAuth(req: ApiRequest): boolean {
  return Boolean(getStaffSession(req));
}

function authenticateStaffRequest(
  req: ApiRequest,
  minRole: StaffRole = 'admin'
): { token: string; role: StaffRole } {
  const headerToken = getHeaderString(req, 'x-staff-token').trim();
  const cookieToken = parseCookieValue(getHeaderString(req, 'cookie'), STAFF_COOKIE_NAME);
  const token = headerToken || cookieToken;
  const usingCookieOnly = !headerToken && Boolean(cookieToken);
  if (usingCookieOnly && !passesCookieCsrfCheck(req)) {
    throw new HttpError(403, 'Cross-site request blocked.');
  }
  const payload = verifyStaffTokenPayload(token);
  if (!payload) {
    throw new HttpError(403, 'Staff passcode verification required.');
  }
  if (ROLE_LEVEL[payload.role] < ROLE_LEVEL[minRole]) {
    throw new HttpError(403, 'Your current passcode rank does not allow this action.');
  }
  return { token, role: payload.role };
}

async function ensureWebsiteNotPaused(req: ApiRequest): Promise<void> {
  if (hasStaffAuth(req)) return;
  const settings = await getSiteSettings();
  if (settings.sitePaused) {
    throw new HttpError(
      503,
      settings.pauseMessage || 'The website is currently paused by the owner. Please check back soon.'
    );
  }
}

async function ensureAiNotPaused(req: ApiRequest): Promise<void> {
  await ensureWebsiteNotPaused(req);
  const settings = await getSiteSettings();
  if (settings.aiPaused) {
    throw new HttpError(503, 'All AIs are currently paused by the owner. Please check back soon.');
  }
}

function safeDecodeParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function sanitizeImages(rawImages: unknown): UploadedImage[] {
  if (!Array.isArray(rawImages)) return [];
  const clean: UploadedImage[] = [];
  for (const item of rawImages.slice(0, 4)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as { dataUrl?: unknown; mimeType?: unknown; name?: unknown };
    if (typeof obj.dataUrl !== 'string' || !obj.dataUrl.startsWith('data:image/')) continue;
    if (obj.dataUrl.length > 10_000_000) continue;
    clean.push({
      dataUrl: obj.dataUrl,
      mimeType: typeof obj.mimeType === 'string' ? obj.mimeType : 'image/jpeg',
      name: typeof obj.name === 'string' ? obj.name.slice(0, 80) : undefined,
    });
  }
  return clean;
}

export async function handleApiRequest(req: ApiRequest, res: ServerResponse): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();
  const pathname = getApiPathname(req);

  if (method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    // --- Public Site Status & Staff Gate ---
    if (method === 'GET' && pathname === '/api/site-status') {
      const settings = await getSiteSettings();
      let sessionStatus: 'none' | 'valid' | 'kicked' | 'banned' = 'none';
      let sessionNotice: string | undefined;

      const authHeader = getHeaderString(req, 'authorization');
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const cookieToken = parseCookieValue(getHeaderString(req, 'cookie'), SESSION_COOKIE_NAME);
      const token = bearerToken || cookieToken;
      if (token) {
        const parsed = verifySessionPayload(token);
        if (!parsed) {
          sessionStatus = 'kicked';
          sessionNotice = 'Session expired. Please sign in again.';
        } else {
          const state = await getUserSessionState(parsed.userId);
          if (!state.exists) {
            sessionStatus = 'kicked';
            sessionNotice = 'Session ended. Please sign in again.';
          } else if (state.banned) {
            sessionStatus = 'banned';
            sessionNotice = state.bannedReason
              ? `Your account has been banned: ${state.bannedReason}`
              : 'Your account has been banned by the owner.';
          } else if (state.sessionVersion !== parsed.sessionVersion) {
            sessionStatus = 'kicked';
            sessionNotice = 'You were kicked by staff. Please sign in again.';
          } else {
            sessionStatus = 'valid';
          }
        }
      }

      sendJson(res, 200, { ...settings, sessionStatus, sessionNotice });
      return;
    }

    if (method === 'GET' && pathname === '/api/staff/status') {
      const status = await getStaffPasswordStatus();
      const headerToken = getHeaderString(req, 'x-staff-token').trim();
      const cookieToken = parseCookieValue(getHeaderString(req, 'cookie'), STAFF_COOKIE_NAME);
      const existingToken = headerToken || cookieToken;
      const payload = verifyStaffTokenPayload(existingToken);
      sendJson(res, 200, {
        ...status,
        unlocked: Boolean(payload),
        role: payload?.role || null,
        staffToken: payload ? existingToken : null,
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/staff/claim') {
      const body = await readJsonBody(req);
      const { password, adminCode, highRankCode, ownerCode } = body as {
        password?: string;
        adminCode?: string;
        highRankCode?: string;
        ownerCode?: string;
      };
      try {
        const role = await claimInitialStaffPasswords({
          password,
          adminCode,
          highRankCode,
          ownerCode,
        });
        const staffToken = createStaffToken(role);
        setStaffCookie(res, staffToken);
        sendJson(res, 200, { ok: true, role, staffToken });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not set staff passcodes.';
        const statusCode = /already/i.test(msg) ? 409 : 400;
        sendJson(res, statusCode, { error: msg });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/staff/unlock') {
      const body = await readJsonBody(req);
      const { password } = body as { password?: string };
      if (!password || typeof password !== 'string') {
        sendJson(res, 400, { error: 'Please enter a staff passcode.' });
        return;
      }
      const status = await getStaffPasswordStatus();
      if (!status.configured) {
        sendJson(res, 400, { error: 'No staff passcodes have been configured yet.' });
        return;
      }
      const role = await verifyStaffPasswordAttempt(password);
      if (!role) {
        sendJson(res, 401, { error: 'Incorrect passcode.' });
        return;
      }
      const staffToken = createStaffToken(role);
      setStaffCookie(res, staffToken);
      sendJson(res, 200, { ok: true, role, staffToken });
      return;
    }

    if (method === 'POST' && pathname === '/api/staff/logout') {
      if (!passesCookieCsrfCheck(req)) {
        sendJson(res, 403, { error: 'Cross-site request blocked.' });
        return;
      }
      clearStaffCookie(res);
      sendJson(res, 200, { ok: true });
      return;
    }

    // --- Auth Routes ---
    if (method === 'POST' && pathname === '/api/auth/register') {
      await ensureWebsiteNotPaused(req);
      const body = await readJsonBody(req);
      const { email, password, name } = body as {
        email?: string;
        password?: string;
        name?: string;
      };
      if (!email || typeof email !== 'string' || !email.includes('@')) {
        sendJson(res, 400, { error: 'Please enter a valid email address.' });
        return;
      }
      if (!password || typeof password !== 'string' || password.length < 6) {
        sendJson(res, 400, { error: 'Password must be at least 6 characters.' });
        return;
      }
      try {
        const result = await registerUser({
          email,
          password,
          name: typeof name === 'string' ? name : '',
        });
        setSessionCookie(res, result.token);
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Registration failed.' });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJsonBody(req);
      const { email, password } = body as { email?: string; password?: string };
      if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
        sendJson(res, 400, { error: 'Email and password are required.' });
        return;
      }
      try {
        const result = await loginUser({ email, password });
        setSessionCookie(res, result.token);
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 401, { error: err instanceof Error ? err.message : 'Login failed.' });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/auth/guest') {
      await ensureWebsiteNotPaused(req);
      try {
        const result = await createGuestSession();
        setSessionCookie(res, result.token);
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 500, {
          error: err instanceof Error ? err.message : 'Could not create guest session.',
        });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      if (!passesCookieCsrfCheck(req)) {
        sendJson(res, 403, { error: 'Cross-site request blocked.' });
        return;
      }
      clearSessionCookie(res);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (method === 'GET' && pathname === '/api/auth/me') {
      const { user, token } = await authenticateRequest(req);
      sendJson(res, 200, { user, token, storageMode: getStorageMode() });
      return;
    }

    // --- Workspace Routes ---
    if (method === 'GET' && pathname === '/api/workspace') {
      const { user } = await authenticateRequest(req);
      const workspace = await getUserWorkspace(user.id);
      sendJson(res, 200, { user, ...workspace });
      return;
    }

    if (method === 'POST' && pathname === '/api/projects') {
      const { user } = await authenticateRequest(req);
      const body = await readJsonBody(req);
      const { name } = body as { name?: string };
      if (!name || typeof name !== 'string' || !name.trim()) {
        sendJson(res, 400, { error: 'Project name is required.' });
        return;
      }
      const project = await createProject(user.id, name);
      sendJson(res, 200, { project });
      return;
    }

    const projectIdMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
    if (method === 'DELETE' && projectIdMatch) {
      const { user } = await authenticateRequest(req);
      await deleteProject(user.id, safeDecodeParam(projectIdMatch[1]));
      sendJson(res, 200, { ok: true });
      return;
    }

    if (method === 'POST' && pathname === '/api/chats') {
      const { user } = await authenticateRequest(req);
      const body = await readJsonBody(req);
      const { title, projectId } = body as { title?: string; projectId?: string | null };
      const chat = await createChat(
        user.id,
        typeof title === 'string' ? title : 'New chat',
        typeof projectId === 'string' ? projectId : null
      );
      sendJson(res, 200, { chat });
      return;
    }

    const chatMessagesMatch = pathname.match(/^\/api\/chats\/([^/]+)\/messages$/);
    if (method === 'GET' && chatMessagesMatch) {
      const { user } = await authenticateRequest(req);
      try {
        const messages = await getChatMessages(user.id, safeDecodeParam(chatMessagesMatch[1]));
        sendJson(res, 200, { messages });
      } catch (err) {
        sendJson(res, 404, { error: err instanceof Error ? err.message : 'Messages not found.' });
      }
      return;
    }

    const chatIdMatch = pathname.match(/^\/api\/chats\/([^/]+)$/);
    if (chatIdMatch && method === 'PATCH') {
      const { user } = await authenticateRequest(req);
      const body = await readJsonBody(req);
      const { title, projectId } = body as { title?: string; projectId?: string | null };
      await updateChat(user.id, safeDecodeParam(chatIdMatch[1]), { title, projectId });
      sendJson(res, 200, { ok: true });
      return;
    }
    if (chatIdMatch && method === 'DELETE') {
      const { user } = await authenticateRequest(req);
      await deleteChat(user.id, safeDecodeParam(chatIdMatch[1]));
      sendJson(res, 200, { ok: true });
      return;
    }

    // --- Chat + Vision + Jina Link Reading + Inline Image Generation ---
    if (method === 'POST' && pathname === '/api/chat/send') {
      await ensureAiNotPaused(req);
      const { user: userProfile } = await authenticateRequest(req);
      const userId = userProfile.id;
      const body = (await readJsonBody(req)) as {
        chatId?: string | null;
        projectId?: string | null;
        message?: string;
        images?: unknown;
        mode?: 'chat' | 'image';
      };

      const messageText = typeof body.message === 'string' ? body.message.trim() : '';
      const images = sanitizeImages(body.images);

      if (!messageText && images.length === 0) {
        sendJson(res, 400, { error: 'Please enter a message or attach a photo.' });
        return;
      }

      const wantImageGeneration = shouldGenerateImage(messageText, body.mode);

      if (images.length > 0 && userProfile.limits.dailyPhotosSent === 0) {
        sendJson(res, 403, {
          error:
            'Photo uploads are disabled in Guest mode. Log in or sign up for a Free account to send up to 10 photos daily.',
        });
        return;
      }
      if (
        images.length > 0 &&
        userProfile.usage.dailyPhotosSent + images.length > userProfile.limits.dailyPhotosSent
      ) {
        sendJson(res, 403, {
          error: `Daily photo upload limit reached (${userProfile.limits.dailyPhotosSent}/${userProfile.limits.dailyPhotosSent} on ${userProfile.tier} tier).`,
        });
        return;
      }
      if (wantImageGeneration && userProfile.limits.dailyPhotosGenerated === 0) {
        sendJson(res, 403, {
          error:
            'Image generation is disabled in Guest mode. Log in or sign up for a Free account to generate up to 20 images daily.',
        });
        return;
      }
      if (
        wantImageGeneration &&
        userProfile.usage.dailyPhotosGenerated + 1 > userProfile.limits.dailyPhotosGenerated
      ) {
        sendJson(res, 403, {
          error: `Daily image generation limit reached (${userProfile.limits.dailyPhotosGenerated}/${userProfile.limits.dailyPhotosGenerated} on ${userProfile.tier} tier).`,
        });
        return;
      }
      if (userProfile.usage.dailyTexts + 1 > userProfile.limits.dailyTexts) {
        sendJson(res, 403, {
          error: `Daily text limit reached (${userProfile.limits.dailyTexts}/${userProfile.limits.dailyTexts} on ${userProfile.tier} tier). Limits reset every 24 hours, or upgrade with a redeem code.`,
        });
        return;
      }

      let chatId = body.chatId || null;
      const activeChatTitle = messageText.slice(0, 42) || 'Photo chat';
      let createdNewChat = false;

      if (!chatId) {
        const created = await createChat(userId, activeChatTitle, body.projectId || null);
        chatId = created.id;
        createdNewChat = true;
      }

      const existingHistory = createdNewChat ? [] : await getChatMessages(userId, chatId);

      if (!createdNewChat && existingHistory.length === 0) {
        await updateChat(userId, chatId, { title: activeChatTitle });
      }

      const { links, contextBlock } = await fetchLinksWithJina(messageText);

      const userMessage = await addChatMessage(userId, {
        chatId,
        role: 'user',
        content: messageText,
        images: images.length > 0 ? images : undefined,
        links: links.length > 0 ? links : undefined,
      });

      let assistantContent = '';
      let generatedImage: string | null = null;

      if (wantImageGeneration) {
        const generated = await generateImageAsset({
          prompt: messageText,
          referenceImages: images,
        });
        generatedImage = generated.imageDataUrl;
        assistantContent = generated.caption;
      } else {
        assistantContent = await generateChatReply({
          history: existingHistory,
          userText: messageText,
          images,
          linkContext: contextBlock,
        });
      }

      const updatedUser = await checkAndIncrementUsage(userId, {
        texts: 1,
        photosSent: images.length,
        photosGenerated: wantImageGeneration ? 1 : 0,
      });

      const assistantMessage = await addChatMessage(userId, {
        chatId,
        role: 'assistant',
        content: assistantContent,
        generatedImage,
        links: links.length > 0 ? links : undefined,
      });

      const workspace = await getUserWorkspace(userId);
      const chat = workspace.chats.find((c) => c.id === chatId) || null;

      sendJson(res, 200, {
        chat,
        userMessage,
        assistantMessage,
        user: updatedUser,
      });
      return;
    }

    // --- Dedicated Image Studio Endpoint ---
    if (method === 'POST' && pathname === '/api/images/generate') {
      await ensureAiNotPaused(req);
      const { user } = await authenticateRequest(req);
      const userId = user.id;
      const body = await readJsonBody(req);
      const { prompt } = body as { prompt?: string };
      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        sendJson(res, 400, { error: 'Please describe the image you want to create.' });
        return;
      }

      if (user.limits.dailyPhotosGenerated === 0) {
        sendJson(res, 403, {
          error:
            'Image generation is disabled in Guest mode. Log in or sign up for a Free account to generate up to 20 images daily.',
        });
        return;
      }
      if (user.usage.dailyPhotosGenerated >= user.limits.dailyPhotosGenerated) {
        sendJson(res, 403, {
          error: `Daily image generation limit reached (${user.limits.dailyPhotosGenerated}/${user.limits.dailyPhotosGenerated} on ${user.tier} tier).`,
        });
        return;
      }

      const { imageDataUrl, caption } = await generateImageAsset({ prompt: prompt.trim() });
      const updatedUser = await checkAndIncrementUsage(userId, {
        photosGenerated: 1,
      });

      const chat = await createChat(userId, `Image: ${prompt.trim().slice(0, 32)}`);
      await addChatMessage(userId, {
        chatId: chat.id,
        role: 'user',
        content: prompt.trim(),
      });
      const msg = await addChatMessage(userId, {
        chatId: chat.id,
        role: 'assistant',
        content: caption,
        generatedImage: imageDataUrl,
      });

      sendJson(res, 200, {
        image: {
          id: msg.id,
          chatId: chat.id,
          prompt: prompt.trim(),
          dataUrl: imageDataUrl,
          createdAt: msg.createdAt,
        },
        user: updatedUser,
      });
      return;
    }

    // --- Scheduled Tasks ---
    if (method === 'POST' && pathname === '/api/tasks') {
      const { user } = await authenticateRequest(req);
      const body = await readJsonBody(req);
      const { title, prompt, cadence } = body as {
        title?: string;
        prompt?: string;
        cadence?: string;
      };
      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        sendJson(res, 400, { error: 'Task prompt is required.' });
        return;
      }
      const task = await createScheduledTask(user.id, {
        title: typeof title === 'string' ? title : 'Scheduled Prompt',
        prompt,
        cadence: typeof cadence === 'string' ? cadence : 'Daily',
      });
      sendJson(res, 200, { task });
      return;
    }

    const taskRunMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/run$/);
    if (method === 'POST' && taskRunMatch) {
      await ensureAiNotPaused(req);
      const { user } = await authenticateRequest(req);
      const userId = user.id;
      const workspace = await getUserWorkspace(userId);
      const taskId = safeDecodeParam(taskRunMatch[1]);
      const task = workspace.tasks.find((t) => t.id === taskId);
      if (!task) {
        sendJson(res, 404, { error: 'Task not found.' });
        return;
      }

      if (user.usage.dailyTexts + 1 > user.limits.dailyTexts) {
        sendJson(res, 403, {
          error: `Daily text limit reached (${user.limits.dailyTexts}/${user.limits.dailyTexts} on ${user.tier} tier). Limits reset every 24 hours, or upgrade with a redeem code.`,
        });
        return;
      }

      const output = await runScheduledPrompt(task.prompt);
      const updatedUser = await checkAndIncrementUsage(userId, { texts: 1 });
      const updatedTask = await saveScheduledTaskOutput(userId, task.id, output);
      sendJson(res, 200, { task: updatedTask, user: updatedUser });
      return;
    }

    const taskIdMatch = pathname.match(/^\/api\/tasks\/([^/]+)$/);
    if (method === 'DELETE' && taskIdMatch) {
      const { user } = await authenticateRequest(req);
      await deleteScheduledTask(user.id, safeDecodeParam(taskIdMatch[1]));
      sendJson(res, 200, { ok: true });
      return;
    }

    // --- Redeem Code ---
    if (method === 'POST' && pathname === '/api/redeem') {
      const { user } = await authenticateRequest(req);
      const body = await readJsonBody(req);
      const { code } = body as { code?: string };
      if (!code || typeof code !== 'string') {
        sendJson(res, 400, { error: 'Please enter a redeem code.' });
        return;
      }
      const updatedUser = await redeemUpgradeCode(user.id, code);
      sendJson(res, 200, { user: updatedUser });
      return;
    }

    // --- Admin Routes (Credits, Codes, Tiers, Pause Controls) ---
    if (method === 'GET' && pathname === '/api/admin/overview') {
      const { role } = authenticateStaffRequest(req, 'admin');
      const [overview, siteSettings, authLogs] = await Promise.all([
        listAllUsersAndCodes(),
        getSiteSettings(),
        role === 'owner' ? listAuthLogs() : Promise.resolve(undefined),
      ]);
      const schemaPath = path.resolve(process.cwd(), 'supabase_schema.sql');
      const supabaseSchemaSql = fs.existsSync(schemaPath)
        ? fs.readFileSync(schemaPath, 'utf-8')
        : SUPABASE_SCHEMA_SQL;
      sendJson(res, 200, {
        ...overview,
        role,
        siteSettings,
        authLogs,
        supabaseSchemaSql,
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/admin/upgrade-user') {
      authenticateStaffRequest(req, 'admin');
      const body = await readJsonBody(req);
      const { userId, tier, durationDays } = body as {
        userId?: string;
        tier?: 'free' | 'pro' | 'premium';
        durationDays?: number;
      };
      if (!userId || !tier || !['free', 'pro', 'premium'].includes(tier)) {
        sendJson(res, 400, { error: 'Valid userId and tier (free, pro, premium) are required.' });
        return;
      }
      const updatedUser = await adminSetUserTier(userId, tier, durationDays || 30);
      sendJson(res, 200, { user: updatedUser });
      return;
    }

    if (method === 'POST' && pathname === '/api/admin/reset-credits') {
      authenticateStaffRequest(req, 'admin');
      const body = await readJsonBody(req);
      const { userId } = body as { userId?: string };
      if (!userId || typeof userId !== 'string') {
        sendJson(res, 400, { error: 'Valid userId is required.' });
        return;
      }
      const updatedUser = await adminResetUserCredits(userId);
      sendJson(res, 200, { user: updatedUser });
      return;
    }

    if (method === 'POST' && pathname === '/api/admin/codes') {
      const { role } = authenticateStaffRequest(req, 'admin');
      const body = await readJsonBody(req);
      const { code, tier, durationDays, maxUses, note } = body as {
        code?: string;
        tier?: 'pro' | 'premium';
        durationDays?: number;
        maxUses?: number;
        note?: string;
      };
      if (!tier || !['pro', 'premium'].includes(tier)) {
        sendJson(res, 400, { error: 'Tier must be pro or premium.' });
        return;
      }
      const created = await adminCreateRedeemCode({
        code,
        tier,
        durationDays: durationDays || 30,
        maxUses: maxUses || 1,
        note,
        createdBy: role,
      });
      sendJson(res, 200, { code: created });
      return;
    }

    const adminCodeMatch = pathname.match(/^\/api\/admin\/codes\/([^/]+)$/);
    if (method === 'DELETE' && adminCodeMatch) {
      authenticateStaffRequest(req, 'admin');
      await adminDeleteRedeemCode(safeDecodeParam(adminCodeMatch[1]));
      sendJson(res, 200, { ok: true });
      return;
    }

    // --- Pause Website / Pause AIs / Refresh for All (Admin, High Rank & Owner) ---
    if (method === 'POST' && pathname === '/api/owner/site-settings') {
      authenticateStaffRequest(req, 'admin');
      const body = await readJsonBody(req);
      const { sitePaused, aiPaused, pauseMessage } = body as {
        sitePaused?: boolean;
        aiPaused?: boolean;
        pauseMessage?: string;
      };
      const siteSettings = await updateSiteSettings({ sitePaused, aiPaused, pauseMessage });
      sendJson(res, 200, { siteSettings });
      return;
    }

    if (method === 'POST' && pathname === '/api/owner/refresh-all') {
      authenticateStaffRequest(req, 'admin');
      const siteSettings = await bumpSiteRefreshVersion();
      sendJson(res, 200, { siteSettings });
      return;
    }

    // --- High Rank + Owner: Kick User ---
    if (method === 'POST' && pathname === '/api/high-rank/kick-user') {
      authenticateStaffRequest(req, 'high_rank');
      const body = await readJsonBody(req);
      const { userId } = body as { userId?: string };
      if (!userId || typeof userId !== 'string') {
        sendJson(res, 400, { error: 'Valid userId is required.' });
        return;
      }
      const updatedUser = await kickUser(userId);
      sendJson(res, 200, { user: updatedUser });
      return;
    }

    // --- Owner Only: Ban / Unban, All AI Chats Inspector, Auth Logs, Reset Website ---
    if (method === 'POST' && pathname === '/api/owner/ban-user') {
      authenticateStaffRequest(req, 'owner');
      const body = await readJsonBody(req);
      const { userId, reason } = body as { userId?: string; reason?: string };
      if (!userId || typeof userId !== 'string') {
        sendJson(res, 400, { error: 'Valid userId is required.' });
        return;
      }
      const updatedUser = await banUser(userId, typeof reason === 'string' ? reason : '');
      sendJson(res, 200, { user: updatedUser });
      return;
    }

    if (method === 'POST' && pathname === '/api/owner/unban-user') {
      authenticateStaffRequest(req, 'owner');
      const body = await readJsonBody(req);
      const { userId } = body as { userId?: string };
      if (!userId || typeof userId !== 'string') {
        sendJson(res, 400, { error: 'Valid userId is required.' });
        return;
      }
      const updatedUser = await unbanUser(userId);
      sendJson(res, 200, { user: updatedUser });
      return;
    }

    if (method === 'GET' && pathname === '/api/owner/all-chats') {
      authenticateStaffRequest(req, 'owner');
      const chats = await listAllChatsForOwner();
      sendJson(res, 200, { chats });
      return;
    }

    const ownerChatMsgsMatch = pathname.match(/^\/api\/owner\/chats\/([^/]+)\/messages$/);
    if (method === 'GET' && ownerChatMsgsMatch) {
      authenticateStaffRequest(req, 'owner');
      const detail = await getAnyChatMessagesForOwner(safeDecodeParam(ownerChatMsgsMatch[1]));
      sendJson(res, 200, detail);
      return;
    }

    if (method === 'GET' && pathname === '/api/owner/auth-logs') {
      authenticateStaffRequest(req, 'owner');
      const authLogs = await listAuthLogs();
      sendJson(res, 200, { authLogs });
      return;
    }

    if (method === 'POST' && pathname === '/api/owner/reset-website') {
      authenticateStaffRequest(req, 'owner');
      const siteSettings = await resetWebsiteState();
      sendJson(res, 200, { ok: true, siteSettings });
      return;
    }

    sendJson(res, 404, { error: 'API route not found.' });
  } catch (err) {
    if (err instanceof HttpError) {
      sendJson(res, err.status, { error: err.message });
      return;
    }
    const msg = err instanceof Error ? err.message : 'Internal server error.';
    const status = /limit reached|disabled in Guest/i.test(msg)
      ? 403
      : /\(503\)|high demand/i.test(msg)
      ? 503
      : 400;
    sendJson(res, status, { error: msg });
  }
}
