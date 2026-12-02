import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, Database, Plus, Shield, Trash2 } from 'lucide-react';
import { apiFetch, readJsonSafe } from '../lib/api';
import type { RedeemCode, UserProfile } from '../types';

interface AdminPageProps {
  user: UserProfile | null;
  token: string | null;
  onAuthenticated: (user: UserProfile, token: string) => void;
  onExitAdmin: () => void;
}

export function AdminPage({ user, token, onAuthenticated, onExitAdmin }: AdminPageProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [codes, setCodes] = useState<RedeemCode[]>([]);
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('local');
  const [supabaseSchemaSql, setSupabaseSchemaSql] = useState<string>('');
  const [copiedSchema, setCopiedSchema] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Admin login state if visiting /admin unauthenticated
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // New code form
  const [codeTier, setCodeTier] = useState<'pro' | 'premium'>('pro');
  const [customCode, setCustomCode] = useState('');
  const [durationDays, setDurationDays] = useState(30);
  const [maxUses, setMaxUses] = useState(1);
  const [note, setNote] = useState('');

  async function loadOverview() {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/overview', {}, token);
      const data = await readJsonSafe<{
        users?: UserProfile[];
        codes?: RedeemCode[];
        storageMode?: 'supabase' | 'local';
        supabaseSchemaSql?: string;
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Access denied.');
      setUsers(data.users || []);
      setCodes(data.codes || []);
      setStorageMode(data.storageMode || 'local');
      setSupabaseSchemaSql(data.supabaseSchemaSql || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin overview.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (user?.isAdmin && token) {
      void loadOverview();
    }
  }, [user?.isAdmin, token]);

  async function handleAdminLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      const data = await readJsonSafe<{ user: UserProfile; token: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Login failed.');
      onAuthenticated(data.user, data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleUpgradeUser(userId: string, tier: 'free' | 'pro' | 'premium') {
    if (!token) return;
    setError(null);
    try {
      const res = await apiFetch(
        '/api/admin/upgrade-user',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId, tier, durationDays: 30 }),
        },
        token
      );
      const data = await readJsonSafe<{ user: UserProfile; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not update user.');
      setUsers((prev) => prev.map((u) => (u.id === userId ? data.user : u)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upgrade user.');
    }
  }

  async function handleCreateCode(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError(null);
    try {
      const res = await apiFetch(
        '/api/admin/codes',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: customCode,
            tier: codeTier,
            durationDays,
            maxUses,
            note,
          }),
        },
        token
      );
      const data = await readJsonSafe<{ code: RedeemCode; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Failed to create code.');
      setCodes((prev) => [data.code, ...prev]);
      setCustomCode('');
      setNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create code.');
    }
  }

  async function handleDeleteCode(code: string) {
    if (!token) return;
    await apiFetch(
      `/api/admin/codes/${encodeURIComponent(code)}`,
      { method: 'DELETE' },
      token
    );
    setCodes((prev) => prev.filter((c) => c.code !== code));
  }

  if (!user || !user.isAdmin) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-black/10 rounded-2xl p-6 sm:p-8 space-y-5 shadow-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-lg font-bold text-[#141414]">
              <Shield className="w-5 h-5 text-[#EA580C]" />
              <span>Admin Access</span>
            </div>
            <button
              type="button"
              onClick={onExitAdmin}
              className="text-xs text-[#6B7280] hover:text-[#141414] flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to app</span>
            </button>
          </div>

          {user && !user.isAdmin ? (
            <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 leading-relaxed">
              Signed in as <span className="font-mono">{user.email || 'Guest'}</span>. This page
              is restricted to the authorized Nas Studio admin email.
            </div>
          ) : (
            <p className="text-sm text-[#6B7280]">
              Sign in with the Nas Studio admin email to manage redeem codes and user tiers.
            </p>
          )}

          {error && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {error}
            </div>
          )}

          <form onSubmit={handleAdminLogin} className="space-y-3">
            <input
              type="email"
              required
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              placeholder="Admin email"
              className="w-full px-3.5 py-2 text-sm border border-black/15 rounded-xl focus:outline-none focus:border-[#EA580C]"
            />
            <input
              type="password"
              required
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              placeholder="Password"
              className="w-full px-3.5 py-2 text-sm border border-black/15 rounded-xl focus:outline-none focus:border-[#EA580C]"
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-[#141414] hover:bg-[#262626] text-white text-sm font-medium cursor-pointer"
            >
              {loading ? 'Signing in...' : 'Sign In as Admin'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#141414]">
      <header className="bg-white border-b border-black/8 px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onExitAdmin}
              className="p-2 rounded-lg text-[#6B7280] hover:text-[#141414] hover:bg-black/5 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-lg font-bold tracking-tight">Nas Studio Admin</h1>
              <div className="text-xs text-[#6B7280]">
                {user.email} · Storage:{' '}
                <span className="font-mono text-[#141414]">
                  {storageMode === 'supabase' ? 'Supabase' : 'Local store (configure SUPABASE_URL to sync online)'}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadOverview()}
            className="px-3.5 py-1.5 text-xs font-medium bg-white border border-black/12 rounded-lg hover:bg-[#FAFAFA] cursor-pointer"
          >
            Refresh
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8 space-y-8">
        {error && (
          <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl">
            {error}
          </div>
        )}

        {/* Supabase Setup Helper */}
        <section className="bg-white border border-black/10 rounded-2xl p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#EA580C]" />
              <h2 className="text-base font-semibold">Supabase Online Sync</h2>
            </div>
            <span className="text-xs font-mono text-[#374151]">
              {storageMode === 'supabase' ? 'Connected to Supabase' : 'Local Server Store Active'}
            </span>
          </div>

          <p className="text-xs text-[#6B7280] leading-relaxed">
            {storageMode === 'supabase'
              ? 'Accounts, tiers, redeem codes, chats, and 24-hour usage resets are syncing online with Supabase.'
              : 'To store accounts, tiers, and 24-hour usage limits online in Supabase: (1) Run the SQL schema in your Supabase SQL Editor, then (2) add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Settings > Secrets.'}
          </p>

          {supabaseSchemaSql && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(supabaseSchemaSql);
                  setCopiedSchema(true);
                  setTimeout(() => setCopiedSchema(false), 1800);
                }}
                className="px-3.5 py-2 rounded-xl bg-[#141414] hover:bg-[#262626] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedSchema ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>SQL Schema Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Supabase SQL Schema</span>
                  </>
                )}
              </button>
              <span className="text-[11px] font-mono text-[#6B7280]">
                Secrets: SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY
              </span>
            </div>
          )}
        </section>

        {/* Create Redeem Code */}
        <section className="bg-white border border-black/10 rounded-2xl p-6 space-y-4">
          <h2 className="text-base font-semibold">Create Redeem Code</h2>
          <form onSubmit={handleCreateCode} className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <select
              value={codeTier}
              onChange={(e) => setCodeTier(e.target.value as 'pro' | 'premium')}
              className="px-3 py-2 text-sm border border-black/15 rounded-xl bg-white"
            >
              <option value="pro">Pro (30 days)</option>
              <option value="premium">Premium (30 days)</option>
            </select>
            <input
              type="text"
              value={customCode}
              onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
              placeholder="Custom code (optional)"
              className="px-3 py-2 text-sm font-mono border border-black/15 rounded-xl"
            />
            <input
              type="number"
              min={1}
              max={365}
              value={durationDays}
              onChange={(e) => setDurationDays(Number(e.target.value))}
              placeholder="Days"
              className="px-3 py-2 text-sm font-mono tabular-nums border border-black/15 rounded-xl"
            />
            <input
              type="number"
              min={1}
              max={1000}
              value={maxUses}
              onChange={(e) => setMaxUses(Number(e.target.value))}
              placeholder="Max uses"
              className="px-3 py-2 text-sm font-mono tabular-nums border border-black/15 rounded-xl"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-sm font-medium flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Generate</span>
            </button>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note (e.g. Discord gift card user)"
              className="sm:col-span-5 px-3 py-2 text-sm border border-black/15 rounded-xl"
            />
          </form>

          {codes.length > 0 && (
            <div className="overflow-x-auto pt-2">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-black/10 text-[#6B7280]">
                    <th className="py-2 pr-4 font-medium">Code</th>
                    <th className="py-2 pr-4 font-medium">Tier</th>
                    <th className="py-2 pr-4 font-medium">Duration</th>
                    <th className="py-2 pr-4 font-medium">Uses</th>
                    <th className="py-2 pr-4 font-medium">Note</th>
                    <th className="py-2 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/6">
                  {codes.map((c) => (
                    <tr key={c.code}>
                      <td className="py-2.5 pr-4 font-mono font-semibold">{c.code}</td>
                      <td className="py-2.5 pr-4 capitalize">{c.tier}</td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">{c.durationDays}d</td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">
                        {c.usesCount}/{c.maxUses}
                      </td>
                      <td className="py-2.5 pr-4 text-[#6B7280]">{c.note || '—'}</td>
                      <td className="py-2.5 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(c.code);
                            setCopiedCode(c.code);
                            setTimeout(() => setCopiedCode(null), 1500);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-black/12 hover:bg-black/5 cursor-pointer"
                        >
                          {copiedCode === c.code ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>Copy</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteCode(c.code)}
                          className="inline-flex items-center p-1 text-[#6B7280] hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* One-Click User Upgrades */}
        <section className="bg-white border border-black/10 rounded-2xl p-6 space-y-4">
          <h2 className="text-base font-semibold">
            Users ({users.length}) · One-Click Tier Upgrade
          </h2>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-black/10 text-[#6B7280]">
                  <th className="py-2 pr-4 font-medium">User</th>
                  <th className="py-2 pr-4 font-medium">Tier</th>
                  <th className="py-2 pr-4 font-medium">Daily Usage (T / P / G / V)</th>
                  <th className="py-2 text-right font-medium">One-Click Upgrade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/6">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 pr-4">
                      <div className="font-medium text-[#141414]">{u.name}</div>
                      <div className="text-[#6B7280] font-mono">
                        {u.email || (u.isGuest ? 'Guest session' : u.id)}
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <span className="font-semibold capitalize">{u.tier}</span>
                      {u.tierExpiresAt && (
                        <div className="text-[11px] text-[#6B7280] font-mono tabular-nums">
                          until {new Date(u.tierExpiresAt).toLocaleDateString()}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums text-[#374151]">
                      {u.usage.dailyTexts}/{u.limits.dailyTexts} · {u.usage.dailyPhotosSent}/
                      {u.limits.dailyPhotosSent} · {u.usage.dailyPhotosGenerated}/
                      {u.limits.dailyPhotosGenerated} · {u.usage.dailyVoiceCalls}/
                      {u.limits.dailyVoiceCalls}
                    </td>
                    <td className="py-3 text-right space-x-1.5 whitespace-nowrap">
                      {!u.isGuest && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleUpgradeUser(u.id, 'free')}
                            className={`px-2.5 py-1 rounded-md border text-xs cursor-pointer ${
                              u.tier === 'free'
                                ? 'bg-[#141414] text-white border-[#141414]'
                                : 'border-black/15 hover:bg-black/5'
                            }`}
                          >
                            Free
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpgradeUser(u.id, 'pro')}
                            className={`px-2.5 py-1 rounded-md border text-xs cursor-pointer ${
                              u.tier === 'pro'
                                ? 'bg-[#EA580C] text-white border-[#EA580C]'
                                : 'border-black/15 hover:bg-black/5'
                            }`}
                          >
                            Pro 30d
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpgradeUser(u.id, 'premium')}
                            className={`px-2.5 py-1 rounded-md border text-xs cursor-pointer ${
                              u.tier === 'premium'
                                ? 'bg-[#141414] text-white border-[#141414]'
                                : 'border-black/15 hover:bg-black/5'
                            }`}
                          >
                            Premium 30d
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
