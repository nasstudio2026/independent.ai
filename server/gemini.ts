import { GoogleGenAI, type Content, type Part } from '@google/genai';
import { NAS_STUDIO_SYSTEM_INSTRUCTION } from './config.js';
import type { ChatMessage, UploadedImage } from '../src/types.js';

export function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function dataUrlToInlinePart(img: UploadedImage): Part | null {
  const match = img.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  return {
    inlineData: {
      mimeType: match[1] || img.mimeType || 'image/jpeg',
      data: match[2],
    },
  };
}

export function shouldGenerateImage(prompt: string, explicitMode?: 'chat' | 'image'): boolean {
  if (explicitMode === 'image') return true;
  const normalized = prompt.trim().toLowerCase();
  if (!normalized) return false;
  return /^(make|generate|create|draw|paint|render|design|illustrate)\s+(a|an|me\s+a|the)?\s*(picture|image|photo|illustration|drawing|painting|artwork|sketch|portrait|wallpaper|poster|icon)\b/i.test(
    normalized
  ) || /\b(generate an image|make a picture|create an image|draw me|make an image)\b/i.test(normalized);
}

const TEXT_AND_VISION_MODEL = 'gemini-3.5-flash-lite';

function isRetryable503Error(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    const text = String(err || '').toLowerCase();
    return text.includes('503') || text.includes('unavailable') || text.includes('high demand') || text.includes('overloaded');
  }
  const obj = err as { status?: unknown; code?: unknown; message?: unknown; cause?: unknown };
  if (obj.status === 503 || obj.code === 503) return true;
  if (obj.cause && isRetryable503Error(obj.cause)) return true;
  const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('service is currently unavailable')
  );
}

async function withRetryOn503<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isRetryable503Error(err) || attempt === maxRetries) {
        break;
      }
      const baseDelayMs = 800 * Math.pow(2, attempt);
      const jitterMs = Math.floor(Math.random() * 250);
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs + jitterMs));
    }
  }

  if (isRetryable503Error(lastError)) {
    throw new Error('The AI service is experiencing high demand right now (503) after multiple automatic retries. Please try again in a moment.');
  }
  throw lastError instanceof Error ? lastError : new Error('Failed to generate AI response.');
}

export async function generateChatReply(params: {
  history: ChatMessage[];
  userText: string;
  images: UploadedImage[];
  linkContext: string;
}): Promise<string> {
  const ai = createGeminiClient();
  const contents: Content[] = [];

  // Include recent turns for multi-turn context
  const recentHistory = params.history.slice(-14);
  for (const msg of recentHistory) {
    const parts: Part[] = [];
    if (msg.images && msg.images.length > 0) {
      for (const img of msg.images) {
        const part = dataUrlToInlinePart(img);
        if (part) parts.push(part);
      }
    }
    if (msg.content) {
      parts.push({ text: msg.content });
    }
    if (parts.length > 0) {
      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts,
      });
    }
  }

  const currentParts: Part[] = [];
  for (const img of params.images) {
    const part = dataUrlToInlinePart(img);
    if (part) currentParts.push(part);
  }

  let composedPrompt = params.userText.trim();
  if (!composedPrompt && params.images.length > 0) {
    composedPrompt = 'Please describe and analyze this photo.';
  }
  if (params.linkContext) {
    composedPrompt = `${composedPrompt}\n\n---\nFetched webpage content from the user's link(s) via Jina Reader:\n${params.linkContext}`;
  }

  currentParts.push({ text: composedPrompt });
  contents.push({ role: 'user', parts: currentParts });

  const response = await withRetryOn503(() =>
    ai.models.generateContent({
      model: TEXT_AND_VISION_MODEL,
      contents,
      config: {
        systemInstruction: NAS_STUDIO_SYSTEM_INSTRUCTION,
      },
    })
  );

  return (response.text ?? 'I could not generate a response right now.').trim();
}

export async function generateImageAsset(_params: {
  prompt: string;
  referenceImages?: UploadedImage[];
}): Promise<{ imageDataUrl: string; caption: string }> {
  throw new Error(
    'Image generation requires a billing-enabled Gemini API key. You can select one anytime in Settings > Secrets. Text chat, photo analysis, link reading, and live voice remain active.'
  );
}

export async function runScheduledPrompt(prompt: string): Promise<string> {
  const ai = createGeminiClient();
  const response = await withRetryOn503(() =>
    ai.models.generateContent({
      model: TEXT_AND_VISION_MODEL,
      contents: prompt,
      config: {
        systemInstruction: NAS_STUDIO_SYSTEM_INSTRUCTION,
      },
    })
  );
  return (response.text ?? 'Task completed.').trim();
}
