import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BotOff,
  Check,
  Copy,
  Crown,
  Database,
  Lock,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch, readJsonSafe } from '../lib/api';
import type { RedeemCode, SiteSettings, UserProfile } from '../types';

interface AdminPageProps {
  staffToken: string;
  onExitAdmin: () => void;
  onLock: () => void;
  onSiteSettingsChanged?: (settings: SiteSettings) => void;
}

export function AdminPage({
  staffToken,
  onExitAdmin,
  onLock,
  onSiteSettingsChanged,
}: AdminPageProps) {
  const [activeTab, setActiveTab] = useState<'admin' | 'owner'>('admin');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [codes, setCodes] = useState<RedeemCode[]>([]);
  const [siteSettings, setSiteSettings] = useState<SiteSettings>({
    sitePaused: false,
    aiPaused: false,
    pauseMessage: '',
    refreshVersion: 0,
  });
  const [pauseMessageInput, setPauseMessageInput] = useState('');
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('local');
  const [supabaseSchemaSql, setSupabaseSchemaSql] = useState<string>('');
  const [copiedSchema, setCopiedSchema] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  // New code form
  const [codeTier, setCodeTier] = useState<'pro' | 'premium'>('pro');
  const [customCode, setCustomCode] = useState('');
  const [durationDays, setDurationDays] = useState(30);
  const [maxUses, setMaxUses] = useState(1);
  const [note, setNote] = useState('');

  function staffFetch(input: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set('X-Staff-Token', staffToken);
    return apiFetch(input, { ...init, headers });
  }

  async function loadOverview() {
    setLoading(true);
    setError(null);
    try {
      const res = await staffFetch('/api/admin/overview');
      const data = await readJsonSafe<{
        users?: UserProfile[];
        codes?: RedeemCode[];
        siteSettings?: SiteSettings;
        storageMode?: 'supabase' | 'local';
        supabaseSchemaSql?: string;
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Access denied.');
      setUsers(data.users || []);
      setCodes(data.codes || []);
      if (data.siteSettings) {
        setSiteSettings(data.siteSettings);
        setPauseMessageInput(data.siteSettings.pauseMessage || '');
        onSiteSettingsChanged?.(data.siteSettings);
      }
      setStorageMode(data.storageMode || 'local');
      setSupabaseSchemaSql(data.supabaseSchemaSql || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load console data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, [staffToken]);

  async function handleUpgradeUser(userId: string, tier: 'free' | 'pro' | 'premium') {
    setError(null);
    setNotice(null);
    try {
      const res = await staffFetch('/api/admin/upgrade-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, tier, durationDays: 30 }),
      });
      const data = await readJsonSafe<{ user: UserProfile; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not update user.');
      setUsers((prev) => prev.map((u) => (u.id === userId ? data.user : u)));
      setNotice(`Updated ${data.user.name || data.user.email || 'user'} to ${tier.toUpperCase()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upgrade user.');
    }
  }

  async function handleGiveCredits(userId: string) {
    setError(null);
    setNotice(null);
    setBusyAction(`credits:${userId}`);
    try {
      const res = await staffFetch('/api/admin/reset-credits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      const data = await readJsonSafe<{ user: UserProfile; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not reset credits.');
      setUsers((prev) => prev.map((u) => (u.id === userId ? data.user : u)));
      setNotice(
        `Refilled daily credits for ${data.user.name || data.user.email || 'user'} (usage reset to 0).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to give credits.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await staffFetch('/api/admin/codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: customCode,
          tier: codeTier,
          durationDays,
          maxUses,
          note,
        }),
      });
      const data = await readJsonSafe<{ code: RedeemCode; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Failed to create code.');
      setCodes((prev) => [data.code, ...prev]);
      setCustomCode('');
      setNote('');
      setNotice(`Created redeem code ${data.code.code}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create code.');
    }
  }

  async function handleDeleteCode(code: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await staffFetch(`/api/admin/codes/${encodeURIComponent(code)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await readJsonSafe<{ error?: string }>(res);
        throw new Error(data.error || 'Could not delete code.');
      }
      setCodes((prev) => prev.filter((c) => c.code !== code));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete code.');
    }
  }

  async function handleUpdateSiteSettings(patch: {
    sitePaused?: boolean;
    aiPaused?: boolean;
    pauseMessage?: string;
  }) {
    setError(null);
    setNotice(null);
    setBusyAction('site-settings');
    try {
      const res = await staffFetch('/api/owner/site-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await readJsonSafe<{ siteSettings?: SiteSettings; error?: string }>(res);
      if (!res.ok || !data.siteSettings) {
        throw new Error(data.error || 'Could not update site controls.');
      }
      setSiteSettings(data.siteSettings);
      setPauseMessageInput(data.siteSettings.pauseMessage || '');
      onSiteSettingsChanged?.(data.siteSettings);
      setNotice('Owner controls updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update site controls.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRefreshAll() {
    setError(null);
    setNotice(null);
    setBusyAction('refresh-all');
    try {
      const res = await staffFetch('/api/owner/refresh-all', { method: 'POST' });
      const data = await readJsonSafe<{ siteSettings?: SiteSettings; error?: string }>(res);
      if (!res.ok || !data.siteSettings) {
        throw new Error(data.error || 'Could not trigger refresh.');
      }
      setSiteSettings(data.siteSettings);
      onSiteSettingsChanged?.(data.siteSettings);
      setNotice('Refresh signal sent to all active visitors.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh website.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleResetWebsite() {
    setError(null);
    setNotice(null);
    setBusyAction('reset-website');
    try {
      const res = await staffFetch('/api/owner/reset-website', { method: 'POST' });
      const data = await readJsonSafe<{
        ok?: boolean;
        siteSettings?: SiteSettings;
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not reset website.');
      if (data.siteSettings) {
        setSiteSettings(data.siteSettings);
        setPauseMessageInput('');
        onSiteSettingsChanged?.(data.siteSettings);
      }
      setConfirmReset(false);
      await loadOverview();
      setNotice('Website state reset: chats, tasks, projects, and guest sessions cleared.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset website.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#141414]">
      <header className="bg-white border-b border-black/8 px-6 py-4">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onExitAdmin}
              aria-label="Back to app"
              className="p-2 rounded-lg text-[#6B7280] hover:text-[#141414] hover:bg-black/5 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-lg font-bold tracking-tight">Nas Studio Control Center</h1>
              <div className="text-xs text-[#6B7280]">
                Storage:{' '}
                <span className="font-mono text-[#141414]">
                  {storageMode === 'supabase'
                    ? 'Supabase'
                    : 'Local store (configure SUPABASE_URL to sync online)'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center p-1 bg-[#F3F4F6] rounded-xl border border-black/8">
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  activeTab === 'admin'
                    ? 'bg-white text-[#141414] shadow-xs'
                    : 'text-[#6B7280] hover:text-[#141414]'
                }`}
              >
                <Shield className="w-3.5 h-3.5 text-[#EA580C]" />
                <span>Admin</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('owner')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  activeTab === 'owner'
                    ? 'bg-white text-[#141414] shadow-xs'
                    : 'text-[#6B7280] hover:text-[#141414]'
                }`}
              >
                <Crown className="w-3.5 h-3.5 text-[#EA580C]" />
                <span>Owner</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => void loadOverview()}
              disabled={loading}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-black/12 rounded-lg hover:bg-[#FAFAFA] cursor-pointer"
            >
              {loading ? 'Loading...' : 'Refresh'}
            </button>

            <button
              type="button"
              onClick={onLock}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-black/12 text-[#374151] rounded-lg hover:bg-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer"
              title="Lock console"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Lock</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8 space-y-6">
        {error && (
          <div className="p-3.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl">
            {error}
          </div>
        )}

        {notice && (
          <div className="p-3.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl">
            {notice}
          </div>
        )}

        {activeTab === 'admin' ? (
          <div className="space-y-8">
            {/* Users, Credits & Upgrades */}
            <section className="bg-white border border-black/10 rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold">
                    Users ({users.length}) · Credits &amp; Tiers
                  </h2>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Give users fresh daily credits anytime or upgrade them directly to Pro or Premium.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-black/10 text-[#6B7280]">
                      <th className="py-2 pr-4 font-medium">User</th>
                      <th className="py-2 pr-4 font-medium">Tier</th>
                      <th className="py-2 pr-4 font-medium">Daily Usage (T / P / G / V)</th>
                      <th className="py-2 text-right font-medium">Credits &amp; Tier Actions</th>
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
                          <button
                            type="button"
                            onClick={() => void handleGiveCredits(u.id)}
                            disabled={busyAction === `credits:${u.id}`}
                            className="px-2.5 py-1 rounded-md border border-[#EA580C]/40 bg-orange-50 text-[#C2410C] hover:bg-orange-100 text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                            title="Reset daily usage to 0 so this user gets full credits"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>
                              {busyAction === `credits:${u.id}` ? 'Refilling...' : 'Give Credits'}
                            </span>
                          </button>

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
                  placeholder="Optional note (e.g. gift code user)"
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
                  ? 'Accounts, tiers, redeem codes, chats, site controls, and 24-hour usage resets are syncing online with Supabase.'
                  : 'To store accounts, tiers, site controls, and 24-hour usage limits online in Supabase: (1) Run the SQL schema in your Supabase SQL Editor, then (2) add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Settings > Secrets.'}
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
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Pause Website */}
            <section className="bg-white border border-black/10 rounded-2xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    {siteSettings.sitePaused ? (
                      <PauseCircle className="w-4 h-4 text-red-600" />
                    ) : (
                      <PlayCircle className="w-4 h-4 text-emerald-600" />
                    )}
                    <h2 className="text-base font-semibold">Pause Website</h2>
                  </div>
                  <p className="text-xs text-[#6B7280] leading-relaxed">
                    Temporarily lock the public website and show a pause notice to visitors while
                    keeping this staff console open.
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-medium shrink-0 ${
                    siteSettings.sitePaused
                      ? 'bg-red-50 text-red-700 border border-red-200'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  }`}
                >
                  {siteSettings.sitePaused ? 'PAUSED' : 'LIVE'}
                </span>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#374151]">
                  Optional Pause Message
                </label>
                <input
                  type="text"
                  value={pauseMessageInput}
                  onChange={(e) => setPauseMessageInput(e.target.value)}
                  placeholder="We'll be right back soon."
                  className="w-full px-3 py-2 text-sm border border-black/15 rounded-xl focus:outline-none focus:border-[#EA580C]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={busyAction === 'site-settings'}
                  onClick={() =>
                    void handleUpdateSiteSettings({
                      sitePaused: !siteSettings.sitePaused,
                      pauseMessage: pauseMessageInput,
                    })
                  }
                  className={`px-4 py-2 rounded-xl text-xs font-medium cursor-pointer transition-colors disabled:opacity-60 ${
                    siteSettings.sitePaused
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-[#141414] hover:bg-[#262626] text-white'
                  }`}
                >
                  {siteSettings.sitePaused ? 'Resume Website' : 'Pause Website'}
                </button>
                <button
                  type="button"
                  disabled={busyAction === 'site-settings'}
                  onClick={() =>
                    void handleUpdateSiteSettings({
                      pauseMessage: pauseMessageInput,
                    })
                  }
                  className="px-3.5 py-2 rounded-xl border border-black/15 hover:bg-black/5 text-xs font-medium cursor-pointer disabled:opacity-60"
                >
                  Save Message
                </button>
              </div>
            </section>

            {/* Pause All AIs */}
            <section className="bg-white border border-black/10 rounded-2xl p-6 space-y-4 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <BotOff className="w-4 h-4 text-[#EA580C]" />
                      <h2 className="text-base font-semibold">Pause All AIs</h2>
                    </div>
                    <p className="text-xs text-[#6B7280] leading-relaxed">
                      Keep the website open, but pause all AI chats, photo analysis, image
                      generation, scheduled AI runs, and live voice calls.
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-medium shrink-0 ${
                      siteSettings.aiPaused
                        ? 'bg-orange-50 text-[#C2410C] border border-orange-200'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    }`}
                  >
                    {siteSettings.aiPaused ? 'AIs PAUSED' : 'AIs ACTIVE'}
                  </span>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  disabled={busyAction === 'site-settings'}
                  onClick={() =>
                    void handleUpdateSiteSettings({
                      aiPaused: !siteSettings.aiPaused,
                    })
                  }
                  className={`px-4 py-2 rounded-xl text-xs font-medium cursor-pointer transition-colors disabled:opacity-60 ${
                    siteSettings.aiPaused
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-[#EA580C] hover:bg-[#C2410C] text-white'
                  }`}
                >
                  {siteSettings.aiPaused ? 'Resume All AIs' : 'Pause All AIs'}
                </button>
              </div>
            </section>

            {/* Refresh Website for All */}
            <section className="bg-white border border-black/10 rounded-2xl p-6 space-y-4 flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-[#EA580C]" />
                  <h2 className="text-base font-semibold">Refresh Website for All</h2>
                </div>
                <p className="text-xs text-[#6B7280] leading-relaxed">
                  Tell every visitor&apos;s open browser tab to reload automatically so everyone gets
                  the latest updates immediately.
                </p>
                {siteSettings.refreshVersion > 0 && (
                  <div className="text-[11px] font-mono text-[#6B7280] pt-1">
                    Last broadcast: {new Date(siteSettings.refreshVersion).toLocaleString()}
                  </div>
                )}
              </div>

              <div>
                <button
                  type="button"
                  disabled={busyAction === 'refresh-all'}
                  onClick={() => void handleRefreshAll()}
                  className="px-4 py-2 rounded-xl bg-[#141414] hover:bg-[#262626] disabled:opacity-60 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>
                    {busyAction === 'refresh-all' ? 'Sending...' : 'Refresh Website for All'}
                  </span>
                </button>
              </div>
            </section>

            {/* Reset Website */}
            <section className="bg-white border border-red-200 rounded-2xl p-6 space-y-4 flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-red-700">
                  <AlertTriangle className="w-4 h-4" />
                  <h2 className="text-base font-semibold">Reset Website</h2>
                </div>
                <p className="text-xs text-[#6B7280] leading-relaxed">
                  Clear all chats, messages, projects, scheduled tasks, and guest sessions, reset
                  daily usage credits to 0, clear pause states, and refresh all connected tabs.
                  Registered accounts and your staff password are kept.
                </p>
              </div>

              {!confirmReset ? (
                <div>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Website</span>
                  </button>
                </div>
              ) : (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl space-y-3">
                  <p className="text-xs font-medium text-red-800">
                    Confirm full website reset? This deletes all chats, projects, tasks, and guest
                    sessions.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction === 'reset-website'}
                      onClick={() => void handleResetWebsite()}
                      className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-medium cursor-pointer"
                    >
                      {busyAction === 'reset-website' ? 'Resetting...' : 'Yes, Reset Everything'}
                    </button>
                    <button
                      type="button"
                      disabled={busyAction === 'reset-website'}
                      onClick={() => setConfirmReset(false)}
                      className="px-3.5 py-1.5 rounded-lg bg-white border border-black/15 text-xs font-medium hover:bg-black/5 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
