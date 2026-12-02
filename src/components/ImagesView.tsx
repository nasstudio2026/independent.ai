import React, { useState } from 'react';
import { Download, Image as ImageIcon, KeyRound, Sparkles } from 'lucide-react';
import { apiFetch, readJsonSafe } from '../lib/api';
import type { GeneratedImageItem, UserProfile } from '../types';

interface ImagesViewProps {
  images: GeneratedImageItem[];
  token: string;
  user: UserProfile;
  onImageCreated: (image: GeneratedImageItem, updatedUser: UserProfile) => void;
  onSwitchToLogin: () => void;
}

export function ImagesView({
  images,
  token,
  user,
  onImageCreated,
  onSwitchToLogin,
}: ImagesViewProps) {
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt.trim() || loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch(
        '/api/images/generate',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: prompt.trim() }),
        },
        token
      );
      const data = await readJsonSafe<{
        image: GeneratedImageItem;
        user: UserProfile;
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not generate image.');
      onImageCreated(data.image, data.user);
      setPrompt('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image generation failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#141414]">Images</h1>
          <p className="mt-1 text-sm text-[#6B7280]">
            Create original pictures with Nas Studio AI.
          </p>
        </div>
        <div className="text-xs font-mono tabular-nums text-[#6B7280]">
          {user.limits.dailyPhotosGenerated === 0
            ? 'Guest mode: Image generation disabled'
            : `Daily generated: ${user.usage.dailyPhotosGenerated} / ${user.limits.dailyPhotosGenerated}`}
        </div>
      </div>

      <div className="p-4 bg-[#FAFAFA] border border-black/10 rounded-xl flex items-start gap-3 text-xs text-[#4B5563]">
        <KeyRound className="w-4 h-4 text-[#EA580C] shrink-0 mt-0.5" />
        <div className="leading-relaxed">
          <span className="font-semibold text-[#141414]">Billing-enabled API key required for image generation:</span>{' '}
          Add a billing-enabled Gemini API key in <span className="font-medium text-[#141414]">Settings &gt; Secrets</span> to unlock image creation. Text chat, photo vision, link reading, and live Voice stay active on your current key.
        </div>
      </div>

      {user.limits.dailyPhotosGenerated === 0 ? (
        <div className="p-6 bg-[#FAFAFA] border border-black/10 rounded-2xl flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-sm font-semibold text-[#141414]">
              Sign in to generate images
            </div>
            <p className="mt-1 text-xs text-[#6B7280]">
              Free accounts include 20 generated images per day.
            </p>
          </div>
          <button
            type="button"
            onClick={onSwitchToLogin}
            className="px-4 py-2 rounded-xl bg-[#141414] text-white text-xs font-medium hover:bg-[#262626] cursor-pointer whitespace-nowrap"
          >
            Log In / Sign Up
          </button>
        </div>
      ) : (
        <form onSubmit={handleGenerate} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe a picture (e.g., A fox in the snow at golden hour)..."
            className="flex-1 px-4 py-2.5 text-sm bg-white border border-black/15 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EA580C]/30 focus:border-[#EA580C]"
          />
          <button
            type="submit"
            disabled={loading || !prompt.trim()}
            className="px-5 py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] disabled:opacity-50 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4" />
            <span>{loading ? 'Creating...' : 'Generate Image'}</span>
          </button>
        </form>
      )}

      {error && (
        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl">
          {error}
        </div>
      )}

      {images.length === 0 ? (
        <div className="py-16 text-center border border-dashed border-black/12 rounded-2xl space-y-2">
          <ImageIcon className="w-8 h-8 text-[#9CA3AF] mx-auto" />
          <div className="text-sm font-medium text-[#141414]">No generated images yet</div>
          <p className="text-xs text-[#6B7280]">
            Ask Independent. to draw something or enter a prompt above.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {images.map((img) => (
            <div
              key={img.id}
              className="bg-white border border-black/10 rounded-2xl overflow-hidden flex flex-col"
            >
              <img
                src={img.dataUrl}
                alt={img.prompt}
                referrerPolicy="no-referrer"
                className="w-full aspect-square object-cover bg-[#F3F4F6]"
              />
              <div className="p-3.5 flex items-center justify-between gap-2 border-t border-black/8">
                <span className="text-xs text-[#374151] truncate">{img.prompt}</span>
                <a
                  href={img.dataUrl}
                  download={`independent-${img.id}.png`}
                  aria-label="Download image"
                  className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#141414] hover:bg-black/5 shrink-0"
                >
                  <Download className="w-4 h-4" />
                </a>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
