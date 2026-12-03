import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Crown,
  KeyRound,
  Lock,
  MessageSquare,
  Shield,
  UserX,
} from 'lucide-react';
import { apiFetch, readJsonSafe } from '../lib/api';
import type { SiteSettings, StaffRole } from '../types';
import { AdminPage, type StaffArea } from './AdminPage';

interface SecretPasswordPageProps {
  onBack: () => void;
  onSiteSettingsChanged?: (settings: SiteSettings) => void;
}

export function SecretPasswordPage({
  onBack,
  onSiteSettingsChanged,
}: SecretPasswordPageProps) {
  const [checking, setChecking] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [staffToken, setStaffToken] = useState<string | null>(null);
  const [staffRole, setStaffRole] = useState<StaffRole | null>(null);
  const [selectedArea, setSelectedArea] = useState<StaffArea | null>(null);

  const [password, setPassword] = useState('');
  const [adminCode, setAdminCode] = useState('');
  const [highRankCode, setHighRankCode] = useState('');
  const [ownerCode, setOwnerCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function checkStatus() {
      setChecking(true);
      setError(null);
      try {
        const res = await apiFetch('/api/staff/status');
        const data = await readJsonSafe<{
          configured?: boolean;
          unlocked?: boolean;
          role?: StaffRole | null;
          staffToken?: string | null;
          error?: string;
        }>(res);
        if (cancelled) return;
        if (!res.ok) {
          setError(data.error || 'Could not verify staff access status.');
          return;
        }
        setConfigured(Boolean(data.configured));
        if (data.unlocked && data.staffToken && data.role) {
          setStaffToken(data.staffToken);
          setStaffRole(data.role);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not reach server.');
        }
      } finally {
        if (!cancelled) setChecking(false);
      }
    }
    void checkStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    if (!password.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch('/api/staff/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await readJsonSafe<{
        ok?: boolean;
        role?: StaffRole;
        staffToken?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.staffToken || !data.role) {
        throw new Error(data.error || 'Incorrect passcode.');
      }
      setPassword('');
      setStaffToken(data.staffToken);
      setStaffRole(data.role);
      setSelectedArea(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleClaimPasscodes(e: React.FormEvent) {
    e.preventDefault();
    const a = adminCode.trim();
    const h = highRankCode.trim();
    const o = ownerCode.trim();
    if (!a && !h && !o) {
      setError('Enter at least one passcode (minimum 4 characters).');
      return;
    }
    if ((a && a.length < 4) || (h && h.length < 4) || (o && o.length < 4)) {
      setError('Each passcode must be at least 4 characters.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch('/api/staff/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminCode: a, highRankCode: h, ownerCode: o }),
      });
      const data = await readJsonSafe<{
        ok?: boolean;
        role?: StaffRole;
        staffToken?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.staffToken || !data.role) {
        throw new Error(data.error || 'Could not save passcodes.');
      }
      setConfigured(true);
      setAdminCode('');
      setHighRankCode('');
      setOwnerCode('');
      setStaffToken(data.staffToken);
      setStaffRole(data.role);
      setSelectedArea(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save passcodes.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLock() {
    try {
      await apiFetch('/api/staff/logout', { method: 'POST' });
    } catch {
      // Ignore logout errors
    }
    setStaffToken(null);
    setStaffRole(null);
    setSelectedArea(null);
    setPassword('');
    setError(null);
  }

  if (staffToken && staffRole && selectedArea) {
    return (
      <AdminPage
        staffToken={staffToken}
        staffRole={staffRole}
        activeArea={selectedArea}
        onSelectArea={setSelectedArea}
        onBackToPortal={() => setSelectedArea(null)}
        onExitAdmin={onBack}
        onLock={() => void handleLock()}
        onSiteSettingsChanged={onSiteSettingsChanged}
      />
    );
  }

  const unlockedCards: Array<{
    id: StaffArea;
    title: string;
    description: string;
    icon: React.ReactNode;
  }> = [];

  if (staffRole) {
    unlockedCards.push({
      id: 'admin',
      title: 'Admin',
      description:
        'Give people daily credits, upgrade account tiers, manage redeem codes, and pause website or AIs.',
      icon: <Shield className="w-5 h-5 text-[#FB923C]" />,
    });

    if (staffRole === 'high_rank' || staffRole === 'owner') {
      unlockedCards.push({
        id: 'high_rank',
        title: 'High rank',
        description:
          'Everything in Admin, plus kick active users out right away. Website reset stays locked.',
        icon: <UserX className="w-5 h-5 text-[#FB923C]" />,
      });
    }

    if (staffRole === 'owner') {
      unlockedCards.push({
        id: 'owner',
        title: 'Owner',
        description:
          'Everything, plus login and signup logs, ban users, pause controls, and full website reset.',
        icon: <Crown className="w-5 h-5 text-[#FB923C]" />,
      });

      unlockedCards.push({
        id: 'chats',
        title: 'All AI chats',
        description:
          'Open and inspect every conversation and generated image between users and Independent AI.',
        icon: <MessageSquare className="w-5 h-5 text-[#FB923C]" />,
      });
    }
  }

  return (
    <div
      className="min-h-screen bg-[#080B0F] text-[#F3F4F6] flex flex-col justify-center px-6 py-10 relative overflow-hidden"
      style={{
        backgroundImage:
          'radial-gradient(circle at 50% 0%, rgba(234, 88, 12, 0.14), transparent 55%), linear-gradient(to right, rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.035) 1px, transparent 1px)',
        backgroundSize: '100% 100%, 36px 36px, 36px 36px',
      }}
    >
      {checking ? (
        <div className="max-w-md w-full mx-auto text-center text-sm text-[#9CA3AF]">
          Checking staff portal access...
        </div>
      ) : staffToken && staffRole ? (
        <div className="max-w-3xl w-full mx-auto space-y-6">
          <div className="space-y-1.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Independent. Staff Portal
            </h1>
            <p className="text-sm text-[#9CA3AF]">Choose where you want to go.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {unlockedCards.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => setSelectedArea(card.id)}
                className="group text-left p-6 rounded-2xl bg-[#10151C]/95 border border-white/10 hover:border-[#FB923C]/60 hover:bg-[#141B24] transition-all cursor-pointer space-y-3"
              >
                <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/8 flex items-center justify-center group-hover:border-[#FB923C]/40 transition-colors">
                  {card.icon}
                </div>
                <div className="space-y-1.5">
                  <div className="text-lg font-semibold text-white tracking-tight">
                    {card.title}
                  </div>
                  <p className="text-xs sm:text-sm text-[#9CA3AF] leading-relaxed">
                    {card.description}
                  </p>
                </div>
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between pt-2 text-xs text-[#9CA3AF]">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 hover:text-white transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to app</span>
            </button>

            <button
              type="button"
              onClick={() => void handleLock()}
              className="inline-flex items-center gap-1.5 hover:text-white transition-colors cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Lock portal</span>
            </button>
          </div>
        </div>
      ) : configured ? (
        <div className="max-w-sm w-full mx-auto bg-[#10151C]/95 border border-white/10 rounded-2xl p-6 sm:p-8 space-y-5 shadow-xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-base font-bold text-white">
              <Lock className="w-4 h-4 text-[#FB923C]" />
              <span>Restricted Access</span>
            </div>
            <button
              type="button"
              onClick={onBack}
              className="text-xs text-[#9CA3AF] hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          </div>

          <p className="text-sm text-[#9CA3AF] leading-relaxed">
            Enter your Admin, High Rank, or Owner passcode to open the staff portal.
          </p>

          {error && (
            <div className="p-3 text-xs text-red-300 bg-red-950/60 border border-red-500/30 rounded-xl">
              {error}
            </div>
          )}

          <form onSubmit={handleUnlock} className="space-y-3">
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter passcode"
              autoFocus
              className="w-full px-3.5 py-2.5 text-sm bg-[#090C10] text-white placeholder-[#6B7280] border border-white/15 rounded-xl focus:outline-none focus:border-[#FB923C]"
            />
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              {submitting ? 'Verifying...' : 'Continue'}
            </button>
          </form>
        </div>
      ) : (
        <div className="max-w-md w-full mx-auto bg-[#10151C]/95 border border-white/10 rounded-2xl p-6 sm:p-8 space-y-5 shadow-xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-base font-bold text-white">
              <KeyRound className="w-4 h-4 text-[#FB923C]" />
              <span>Set Role Passcodes</span>
            </div>
            <button
              type="button"
              onClick={onBack}
              className="text-xs text-[#9CA3AF] hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          </div>

          <p className="text-sm text-[#9CA3AF] leading-relaxed">
            Set the one-time passcodes for Admin, High Rank, and Owner (minimum 4 characters each),
            or configure them in environment secrets.
          </p>

          {error && (
            <div className="p-3 text-xs text-red-300 bg-red-950/60 border border-red-500/30 rounded-xl">
              {error}
            </div>
          )}

          <form onSubmit={handleClaimPasscodes} className="space-y-3">
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1">Admin Passcode</label>
              <input
                type="password"
                minLength={4}
                value={adminCode}
                onChange={(e) => setAdminCode(e.target.value)}
                placeholder="Admin passcode (min 4 chars)"
                className="w-full px-3.5 py-2 text-sm bg-[#090C10] text-white placeholder-[#6B7280] border border-white/15 rounded-xl focus:outline-none focus:border-[#FB923C]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1">High Rank Passcode</label>
              <input
                type="password"
                minLength={4}
                value={highRankCode}
                onChange={(e) => setHighRankCode(e.target.value)}
                placeholder="High rank passcode (min 4 chars)"
                className="w-full px-3.5 py-2 text-sm bg-[#090C10] text-white placeholder-[#6B7280] border border-white/15 rounded-xl focus:outline-none focus:border-[#FB923C]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1">Owner Passcode</label>
              <input
                type="password"
                minLength={4}
                value={ownerCode}
                onChange={(e) => setOwnerCode(e.target.value)}
                placeholder="Owner passcode (min 4 chars)"
                className="w-full px-3.5 py-2 text-sm bg-[#090C10] text-white placeholder-[#6B7280] border border-white/15 rounded-xl focus:outline-none focus:border-[#FB923C]"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              {submitting ? 'Saving...' : 'Save & Open Portal'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
