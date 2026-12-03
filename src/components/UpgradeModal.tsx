import React, { useState } from 'react';
import { Check, Gift, X } from 'lucide-react';
import { apiFetch, readJsonSafe } from '../lib/api';
import { TIER_LIMITS, type UserProfile } from '../types';

interface UpgradeModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfile;
  token: string;
  onUserUpdated: (user: UserProfile) => void;
  onSwitchToLogin: () => void;
}

const REDEEMED_CODES_STORAGE_KEY = 'nas_redeemed_codes_v1';

function getRedeemedCodesOnBrowser(): string[] {
  try {
    const raw = localStorage.getItem(REDEEMED_CODES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function markCodeRedeemedOnBrowser(code: string): void {
  try {
    const existing = getRedeemedCodesOnBrowser();
    if (!existing.includes(code)) {
      localStorage.setItem(REDEEMED_CODES_STORAGE_KEY, JSON.stringify([...existing, code]));
    }
  } catch {
    // Ignore storage errors
  }
}

export function UpgradeModal({
  open,
  onClose,
  user,
  token,
  onUserUpdated,
  onSwitchToLogin,
}: UpgradeModalProps) {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  if (!open) return null;

  async function handleRedeem(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const normalizedCode = code.trim().toUpperCase();
    if (!normalizedCode) {
      setError('Please enter a redeem code (e.g. NAS-47583).');
      return;
    }

    if (getRedeemedCodesOnBrowser().includes(normalizedCode)) {
      setError(`Code ${normalizedCode} has already been redeemed on this browser.`);
      return;
    }

    const match = normalizedCode.match(/^NAS-(\d{5})$/);
    if (match) {
      const digitSum = match[1].split('').reduce((sum, ch) => sum + Number(ch), 0);
      if (digitSum !== 25 && digitSum !== 35) {
        setError('Invalid redeem code. Please check your code and try again.');
        return;
      }
    }

    setLoading(true);
    try {
      const res = await apiFetch(
        '/api/redeem',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: normalizedCode }),
        },
        token
      );
      const data = await readJsonSafe<{ user: UserProfile; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Invalid redeem code.');

      markCodeRedeemedOnBrowser(normalizedCode);
      onUserUpdated(data.user);
      setCode('');
      const unlockedLabel =
        data.user.tier === 'premium'
          ? 'Premium'
          : data.user.tier === 'pro'
            ? 'Pro'
            : data.user.tier.toUpperCase();
      setSuccess(`${unlockedLabel} plan unlocked for 30 days!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid redeem code.');
    } finally {
      setLoading(false);
    }
  }

  const tiers = [
    {
      id: 'guest',
      name: 'Guest',
      subtitle: 'No account',
      limits: TIER_LIMITS.guest,
    },
    {
      id: 'free',
      name: 'Free',
      subtitle: 'Logged in',
      limits: TIER_LIMITS.free,
    },
    {
      id: 'pro',
      name: 'Pro',
      subtitle: '30-day code',
      limits: TIER_LIMITS.pro,
    },
    {
      id: 'premium',
      name: 'Premium',
      subtitle: '30-day code',
      limits: TIER_LIMITS.premium,
    },
  ] as const;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 overflow-y-auto">
      <div className="bg-white border border-black/10 rounded-2xl max-w-3xl w-full p-6 sm:p-8 shadow-xl space-y-6 my-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#141414]">Upgrade & Daily Limits</h2>
            <p className="mt-1 text-sm text-[#6B7280]">
              Get more futures from{' '}
              <a
                href="https://nasforyou.lovable.app"
                target="_blank"
                rel="noreferrer"
                className="text-[#141414] underline"
              >
                https://nasforyou.lovable.app
              </a>{' '}
              . we are thankful for every single cents from your purchases
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upgrade modal"
            className="p-2 rounded-lg text-[#6B7280] hover:text-[#141414] hover:bg-black/5 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Redeem Code Box */}
        <div className="p-4 sm:p-5 bg-[#FAFAFA] border border-black/10 rounded-xl space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#141414]">
            <Gift className="w-4 h-4 text-[#EA580C]" />
            <span>Redeem Code</span>
          </div>

          <form onSubmit={handleRedeem} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Enter 30-day code (e.g. NAS-47583)"
              className="flex-1 px-3.5 py-2 text-sm font-mono bg-white border border-black/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EA580C]/30 focus:border-[#EA580C]"
            />
            <button
              type="submit"
              disabled={loading || !code.trim()}
              className="px-5 py-2 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {loading ? 'Redeeming...' : 'Redeem Code'}
            </button>
          </form>

          {user.isGuest && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280]">
              <span>Using Guest mode. Log in or sign up to keep upgrades synced to your account.</span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSwitchToLogin();
                }}
                className="text-[#141414] font-medium underline underline-offset-2 hover:text-[#EA580C] cursor-pointer whitespace-nowrap"
              >
                Log In / Sign Up
              </button>
            </div>
          )}

          {error && <div className="text-xs text-red-600">{error}</div>}
          {success && <div className="text-xs text-emerald-700 font-medium">{success}</div>}
        </div>

        {/* Tier Limits Matrix */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {tiers.map((t) => {
            const isCurrent = user.tier === t.id;
            return (
              <div
                key={t.id}
                className={`p-4 rounded-xl border ${
                  isCurrent ? 'border-[#EA580C] bg-[#FFF7ED]/50' : 'border-black/10 bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#141414]">{t.name}</span>
                  {isCurrent && (
                    <span className="text-xs font-medium text-[#EA580C] flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      Active
                    </span>
                  )}
                </div>
                <div className="text-xs text-[#6B7280] mt-0.5">{t.subtitle}</div>

                <dl className="mt-4 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-[#6B7280]">Daily texts</dt>
                    <dd className="font-mono tabular-nums font-medium text-[#141414]">
                      {t.limits.dailyTexts}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#6B7280]">Photos sent</dt>
                    <dd className="font-mono tabular-nums font-medium text-[#141414]">
                      {t.limits.dailyPhotosSent === 0 ? 'Disabled' : t.limits.dailyPhotosSent}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#6B7280]">Photos made</dt>
                    <dd className="font-mono tabular-nums font-medium text-[#141414]">
                      {t.limits.dailyPhotosGenerated === 0
                        ? 'Disabled'
                        : t.limits.dailyPhotosGenerated}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#6B7280]">Voice calls</dt>
                    <dd className="font-mono tabular-nums font-medium text-[#141414]">
                      {t.limits.dailyVoiceCalls === 0 ? 'Disabled' : t.limits.dailyVoiceCalls}
                    </dd>
                  </div>
                </dl>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280] border-t border-black/8 pt-4">
          <span>All daily limits reset automatically every 24 hours.</span>
          {user.tierExpiresAt && (
            <span className="font-mono tabular-nums">
              Current plan expires: {new Date(user.tierExpiresAt).toLocaleDateString()}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
