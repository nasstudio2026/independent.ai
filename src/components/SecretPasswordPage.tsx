import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Lock } from 'lucide-react';
import { apiFetch, readJsonSafe } from '../lib/api';
import type { SiteSettings } from '../types';
import { AdminPage } from './AdminPage';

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

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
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
          staffToken?: string | null;
          error?: string;
        }>(res);
        if (cancelled) return;
        if (!res.ok) {
          setError(data.error || 'Could not verify staff access status.');
          return;
        }
        setConfigured(Boolean(data.configured));
        if (data.unlocked && data.staffToken) {
          setStaffToken(data.staffToken);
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
      const data = await readJsonSafe<{ ok?: boolean; staffToken?: string; error?: string }>(res);
      if (!res.ok || !data.staffToken) {
        throw new Error(data.error || 'Incorrect password.');
      }
      setPassword('');
      setStaffToken(data.staffToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleClaimPassword(e: React.FormEvent) {
    e.preventDefault();
    if (password.trim().length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch('/api/staff/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await readJsonSafe<{ ok?: boolean; staffToken?: string; error?: string }>(res);
      if (!res.ok || !data.staffToken) {
        throw new Error(data.error || 'Could not set staff password.');
      }
      setConfigured(true);
      setPassword('');
      setConfirmPassword('');
      setStaffToken(data.staffToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not set staff password.');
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
    setPassword('');
    setConfirmPassword('');
    setError(null);
  }

  if (staffToken) {
    return (
      <AdminPage
        staffToken={staffToken}
        onExitAdmin={onBack}
        onLock={() => void handleLock()}
        onSiteSettingsChanged={onSiteSettingsChanged}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
      <div className="max-w-sm w-full bg-white border border-black/10 rounded-2xl p-6 sm:p-8 space-y-5 shadow-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-base font-bold text-[#141414]">
            {configured ? (
              <Lock className="w-4 h-4 text-[#EA580C]" />
            ) : (
              <KeyRound className="w-4 h-4 text-[#EA580C]" />
            )}
            <span>{configured ? 'Restricted Access' : 'Set Staff Password'}</span>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="text-xs text-[#6B7280] hover:text-[#141414] flex items-center gap-1 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
        </div>

        {checking ? (
          <div className="py-6 text-center text-xs text-[#6B7280]">Checking access...</div>
        ) : configured ? (
          <>
            <p className="text-sm text-[#6B7280]">
              Enter the staff password to open Admin and Owner controls.
            </p>

            {error && (
              <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl">
                {error}
              </div>
            )}

            <form onSubmit={handleUnlock} className="space-y-3">
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                autoFocus
                className="w-full px-3.5 py-2.5 text-sm border border-black/15 rounded-xl focus:outline-none focus:border-[#EA580C]"
              />
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-xl bg-[#141414] hover:bg-[#262626] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                {submitting ? 'Verifying...' : 'Continue'}
              </button>
            </form>
          </>
        ) : (
          <>
            <p className="text-sm text-[#6B7280] leading-relaxed">
              Create your one-time staff password to unlock Admin and Owner controls. You can also
              set <span className="font-mono text-xs text-[#141414]">STAFF_PASSWORD</span> in
              environment secrets anytime.
            </p>

            {error && (
              <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl">
                {error}
              </div>
            )}

            <form onSubmit={handleClaimPassword} className="space-y-3">
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create staff password (min 6 chars)"
                autoFocus
                className="w-full px-3.5 py-2.5 text-sm border border-black/15 rounded-xl focus:outline-none focus:border-[#EA580C]"
              />
              <input
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm password"
                className="w-full px-3.5 py-2.5 text-sm border border-black/15 rounded-xl focus:outline-none focus:border-[#EA580C]"
              />
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-xl bg-[#141414] hover:bg-[#262626] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                {submitting ? 'Saving...' : 'Save & Unlock Console'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
