export type Tier = 'guest' | 'free' | 'pro' | 'premium';

export interface TierLimits {
  dailyTexts: number;
  dailyPhotosSent: number;
  dailyPhotosGenerated: number;
  dailyVoiceCalls: number;
}

export interface UsageStats {
  dailyTexts: number;
  dailyPhotosSent: number;
  dailyPhotosGenerated: number;
  dailyVoiceCalls: number;
  usageResetAt: string;
}

export type StaffRole = 'admin' | 'high_rank' | 'owner';

export interface UserProfile {
  id: string;
  email: string | null;
  name: string;
  isGuest: boolean;
  isAdmin: boolean;
  tier: Tier;
  tierExpiresAt: string | null;
  usage: UsageStats;
  limits: TierLimits;
  banned?: boolean;
  bannedReason?: string | null;
  kickedAt?: string | null;
  createdAt: string;
}

export interface UploadedImage {
  dataUrl: string;
  mimeType: string;
  name?: string;
}

export interface LinkContextItem {
  url: string;
  title: string;
  excerpt: string;
  fetchedOk: boolean;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  role: 'user' | 'assistant';
  content: string;
  images?: UploadedImage[];
  generatedImage?: string | null;
  links?: LinkContextItem[];
  createdAt: string;
}

export interface ChatSession {
  id: string;
  projectId: string | null;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminChatSummary {
  id: string;
  userId: string;
  userName: string;
  userEmail: string | null;
  isGuest: boolean;
  title: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AuthLogEntry {
  id: string;
  userId: string;
  email: string | null;
  name: string;
  event: 'login' | 'signup' | 'guest';
  createdAt: string;
}

export interface Project {
  id: string;
  name: string;
  createdAt: string;
}

export interface ScheduledTask {
  id: string;
  title: string;
  prompt: string;
  cadence: string;
  nextRunAt: string;
  active: boolean;
  lastOutput: string | null;
  createdAt: string;
}

export interface GeneratedImageItem {
  id: string;
  chatId: string;
  prompt: string;
  dataUrl: string;
  createdAt: string;
}

export interface RedeemCode {
  code: string;
  tier: 'pro' | 'premium';
  durationDays: number;
  maxUses: number;
  usesCount: number;
  note: string;
  createdBy: string;
  createdAt: string;
}

export interface SiteSettings {
  sitePaused: boolean;
  aiPaused: boolean;
  pauseMessage: string;
  refreshVersion: number;
}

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
