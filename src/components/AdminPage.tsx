import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  BotOff,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Database,
  ExternalLink,
  History,
  LayoutGrid,
  Lock,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Sparkles,
  Trash2,
  UserX,
} from 'lucide-react';
import { apiFetch, readJsonSafe } from '../lib/api';
import type {
  AdminChatSummary,
  AuthLogEntry,
  ChatMessage,
  RedeemCode,
  SiteSettings,
  StaffRole,
  UserProfile,
} from '../types';

export type StaffArea = 'admin' | 'high_rank' | 'owner' | 'chats';

interface AdminPageProps {
  staffToken: string;
  staffRole: StaffRole;
  activeArea: StaffArea;
  onSelectArea: (area: StaffArea) => void;
  onBackToPortal: () => void;
  onExitAdmin: () => void;
  onLock: () => void;
  onSiteSettingsChanged?: (settings: SiteSettings) => void;
}

export function AdminPage({
  staffToken,
  staffRole,
  activeArea,
  onSelectArea,
  onBackToPortal,
  onExitAdmin,
  onLock,
  onSiteSettingsChanged,
}: AdminPageProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [codes, setCodes] = useState<RedeemCode[]>([]);
  const [authLogs, setAuthLogs] = useState<AuthLogEntry[]>([]);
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

  // User filter + inline ban modal state
  const [userSearch, setUserSearch] = useState('');
  const [banTargetUser, setBanTargetUser] = useState<UserProfile | null>(null);
  const [banReasonInput, setBanReasonInput] = useState('');

  // Auth logs filter
  const [logFilter, setLogFilter] = useState<'all' | 'signup' | 'login' | 'guest'>('all');

  // All AI chats inspector (Owner only)
  const [allChats, setAllChats] = useState<AdminChatSummary[]>([]);
  const [chatsLoading, setChatsLoading] = useState(false);
  const [chatSearch, setChatSearch] = useState('');
  const [selectedChat, setSelectedChat] = useState<AdminChatSummary | null>(null);
  const [selectedChatMessages, setSelectedChatMessages] = useState<ChatMessage[]>([]);
  const [chatMsgsLoading, setChatMsgsLoading] = useState(false);

  // New code form
  const [codeTier, setCodeTier] = useState<'pro' | 'premium'>('pro');
  const [customCode, setCustomCode] = useState('');
  const [durationDays, setDurationDays] = useState(30);
  const [maxUses, setMaxUses] = useState(1);
  const [note, setNote] = useState('');

  const canKick = staffRole === 'high_rank' || staffRole === 'owner';
  const isOwner = staffRole === 'owner';
  const showKickButtons = canKick && (activeArea === 'high_rank' || activeArea === 'owner');
  const showOwnerTools = isOwner && activeArea === 'owner';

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
        authLogs?: AuthLogEntry[];
        siteSettings?: SiteSettings;
        storageMode?: 'supabase' | 'local';
        supabaseSchemaSql?: string;
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Access denied.');
      setUsers(data.users || []);
      setCodes(data.codes || []);
      if (Array.isArray(data.authLogs)) {
        setAuthLogs(data.authLogs);
      }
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

  async function loadAllChats() {
    if (!isOwner) return;
    setChatsLoading(true);
    setError(null);
    try {
      const res = await staffFetch('/api/owner/all-chats');
      const data = await readJsonSafe<{ chats?: AdminChatSummary[]; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not load AI chats.');
      setAllChats(data.chats || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load AI chats.');
    } finally {
      setChatsLoading(false);
    }
  }

  async function openChatDetail(summary: AdminChatSummary) {
    if (!isOwner) return;
    setSelectedChat(summary);
    setChatMsgsLoading(true);
    setError(null);
    try {
      const res = await staffFetch(`/api/owner/chats/${encodeURIComponent(summary.id)}/messages`);
      const data = await readJsonSafe<{
        chat?: AdminChatSummary;
        messages?: ChatMessage[];
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not load conversation.');
      if (data.chat) setSelectedChat(data.chat);
      setSelectedChatMessages(data.messages || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load conversation.');
      setSelectedChatMessages([]);
    } finally {
      setChatMsgsLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, [staffToken]);

  useEffect(() => {
    if (activeArea === 'chats' && isOwner) {
      void loadAllChats();
    }
  }, [activeArea, isOwner]);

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

  async function handleKickUser(targetUser: UserProfile) {
    setError(null);
    setNotice(null);
    setBusyAction(`kick:${targetUser.id}`);
    try {
      const res = await staffFetch('/api/high-rank/kick-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: targetUser.id }),
      });
      const data = await readJsonSafe<{ user: UserProfile; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not kick user.');
      setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? data.user : u)));
      setNotice(`Kicked ${targetUser.name || targetUser.email || 'user'} from their active session.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to kick user.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmBan(e: React.FormEvent) {
    e.preventDefault();
    if (!banTargetUser) return;
    setError(null);
    setNotice(null);
    setBusyAction(`ban:${banTargetUser.id}`);
    try {
      const res = await staffFetch('/api/owner/ban-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: banTargetUser.id, reason: banReasonInput }),
      });
      const data = await readJsonSafe<{ user: UserProfile; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not ban user.');
      setUsers((prev) => prev.map((u) => (u.id === banTargetUser.id ? data.user : u)));
      setNotice(`Banned ${banTargetUser.name || banTargetUser.email || 'user'}.`);
      setBanTargetUser(null);
      setBanReasonInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to ban user.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleUnbanUser(targetUser: UserProfile) {
    setError(null);
    setNotice(null);
    setBusyAction(`unban:${targetUser.id}`);
    try {
      const res = await staffFetch('/api/owner/unban-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: targetUser.id }),
      });
      const data = await readJsonSafe<{ user: UserProfile; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not unban user.');
      setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? data.user : u)));
      setNotice(`Unbanned ${targetUser.name || targetUser.email || 'user'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unban user.');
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
      setNotice('Website & AI controls updated.');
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
      if (isOwner) {
        setAllChats([]);
        setSelectedChat(null);
        setSelectedChatMessages([]);
      }
      setNotice('Website state reset: chats, tasks, projects, logs, and guest sessions cleared.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset website.');
    } finally {
      setBusyAction(null);
    }
  }

  const areaTitle =
    activeArea === 'admin'
      ? 'Admin'
      : activeArea === 'high_rank'
      ? 'High Rank'
      : activeArea === 'owner'
      ? 'Owner'
      : 'All AI Chats';

  const filteredUsers = users.filter((u) => {
    if (!userSearch.trim()) return true;
    const q = userSearch.trim().toLowerCase();
    return (
      u.name.toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q) ||
      u.id.toLowerCase().includes(q)
    );
  });

  const filteredLogs = authLogs.filter((l) => logFilter === 'all' || l.event === logFilter);

  const filteredChats = allChats.filter((c) => {
    if (!chatSearch.trim()) return true;
    const q = chatSearch.trim().toLowerCase();
    return (
      c.userName.toLowerCase().includes(q) ||
      (c.userEmail || '').toLowerCase().includes(q) ||
      c.title.toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#141414]">
      <header className="bg-white border-b border-black/8 px-6 py-4">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackToPortal}
              aria-label="Back to staff portal chooser"
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#4B5563] hover:text-[#141414] hover:bg-black/5 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Portal</span>
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold tracking-tight truncate">
                Nas Studio · {areaTitle}
              </h1>
              <div className="text-xs text-[#6B7280] flex items-center gap-2">
                <span>
                  Rank:{' '}
                  <span className="font-mono text-[#141414]">
                    {staffRole === 'high_rank' ? 'High Rank' : staffRole === 'owner' ? 'Owner' : 'Admin'}
                  </span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">
                  {storageMode === 'supabase' ? 'Supabase Synced' : 'Local Store'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center p-1 bg-[#F3F4F6] rounded-xl border border-black/8">
              <button
                type="button"
                onClick={() => onSelectArea('admin')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  activeArea === 'admin'
                    ? 'bg-white text-[#141414] shadow-xs'
                    : 'text-[#6B7280] hover:text-[#141414]'
                }`}
              >
                <Shield className="w-3.5 h-3.5 text-[#EA580C]" />
                <span>Admin</span>
              </button>

              {canKick && (
                <button
                  type="button"
                  onClick={() => onSelectArea('high_rank')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    activeArea === 'high_rank'
                      ? 'bg-white text-[#141414] shadow-xs'
                      : 'text-[#6B7280] hover:text-[#141414]'
                  }`}
                >
                  <UserX className="w-3.5 h-3.5 text-[#EA580C]" />
                  <span>High Rank</span>
                </button>
              )}

              {isOwner && (
                <>
                  <button
                    type="button"
                    onClick={() => onSelectArea('owner')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                      activeArea === 'owner'
                        ? 'bg-white text-[#141414] shadow-xs'
                        : 'text-[#6B7280] hover:text-[#141414]'
                    }`}
                  >
                    <Crown className="w-3.5 h-3.5 text-[#EA580C]" />
                    <span>Owner</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectArea('chats')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                      activeArea === 'chats'
                        ? 'bg-white text-[#141414] shadow-xs'
                        : 'text-[#6B7280] hover:text-[#141414]'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-[#EA580C]" />
                    <span>All AI Chats</span>
                  </button>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                if (activeArea === 'chats') {
                  void loadAllChats();
                } else {
                  void loadOverview();
                }
              }}
              disabled={loading || chatsLoading}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-black/12 rounded-lg hover:bg-[#FAFAFA] cursor-pointer whitespace-nowrap shrink-0"
            >
              {loading || chatsLoading ? 'Loading...' : 'Refresh'}
            </button>

            <button
              type="button"
              onClick={onLock}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-black/12 text-[#374151] rounded-lg hover:bg-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Lock</span>
            </button>

            <button
              type="button"
              onClick={onExitAdmin}
              className="px-3 py-1.5 text-xs font-medium bg-[#141414] text-white rounded-lg hover:bg-[#262626] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>App</span>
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

        {activeArea === 'chats' && isOwner ? (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Chat Thread List */}
            <div className="lg:col-span-5 bg-white border border-black/10 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold">Everyone&apos;s AI Chats</h2>
                  <p className="text-xs text-[#6B7280] tabular-nums">
                    {allChats.length} total conversations
                  </p>
                </div>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={chatSearch}
                  onChange={(e) => setChatSearch(e.target.value)}
                  placeholder="Search user, email, or chat title..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-black/12 rounded-xl focus:outline-none focus:border-[#EA580C]"
                />
              </div>

              {chatsLoading ? (
                <div className="py-10 text-center text-xs text-[#6B7280]">
                  Loading conversations...
                </div>
              ) : filteredChats.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#6B7280]">
                  No AI chats recorded yet.
                </div>
              ) : (
                <div className="divide-y divide-black/6 max-h-[600px] overflow-y-auto -mx-2 px-2">
                  {filteredChats.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => void openChatDetail(c)}
                      className={`w-full text-left py-3 px-3 rounded-xl transition-colors cursor-pointer space-y-1 ${
                        selectedChat?.id === c.id ? 'bg-orange-50' : 'hover:bg-black/4'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-[#141414] truncate">
                          {c.title}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-[#6B7280] shrink-0">
                          {c.messageCount} msgs
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs text-[#6B7280]">
                        <span className="truncate">
                          {c.userName} · {c.userEmail || (c.isGuest ? 'Guest' : c.userId)}
                        </span>
                        <span className="font-mono tabular-nums shrink-0 text-[11px]">
                          {new Date(c.updatedAt).toLocaleDateString()}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Selected Chat Messages */}
            <div className="lg:col-span-7 bg-white border border-black/10 rounded-2xl p-6 space-y-4 min-h-[420px]">
              {!selectedChat ? (
                <div className="py-20 text-center space-y-2">
                  <MessageSquare className="w-7 h-7 text-[#9CA3AF] mx-auto" />
                  <p className="text-sm font-medium text-[#141414]">
                    Select a chat to read it
                  </p>
                  <p className="text-xs text-[#6B7280]">
                    Every message, photo, link, and generated image from that thread appears here.
                  </p>
                </div>
              ) : (
                <>
                  <div className="pb-3 border-b border-black/8 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold text-[#141414]">
                        {selectedChat.title}
                      </h3>
                      <div className="text-xs text-[#6B7280]">
                        {selectedChat.userName} ·{' '}
                        <span className="font-mono">
                          {selectedChat.userEmail ||
                            (selectedChat.isGuest ? 'Guest session' : selectedChat.userId)}
                        </span>
                      </div>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-[#6B7280]">
                      {new Date(selectedChat.updatedAt).toLocaleString()}
                    </span>
                  </div>

                  {chatMsgsLoading ? (
                    <div className="py-12 text-center text-xs text-[#6B7280]">
                      Loading messages...
                    </div>
                  ) : selectedChatMessages.length === 0 ? (
                    <div className="py-12 text-center text-xs text-[#6B7280]">
                      No messages in this thread yet.
                    </div>
                  ) : (
                    <div className="space-y-4 max-h-[580px] overflow-y-auto pr-1">
                      {selectedChatMessages.map((msg) => (
                        <div
                          key={msg.id}
                          className={`p-4 rounded-xl border ${
                            msg.role === 'user'
                              ? 'bg-[#FAFAFA] border-black/8'
                              : 'bg-white border-black/12'
                          } space-y-2.5`}
                        >
                          <div className="flex items-center justify-between text-xs text-[#6B7280]">
                            <span className="font-semibold text-[#141414]">
                              {msg.role === 'user' ? selectedChat.userName : 'Independent. AI'}
                            </span>
                            <span className="font-mono tabular-nums text-[11px]">
                              {new Date(msg.createdAt).toLocaleString()}
                            </span>
                          </div>

                          {msg.images && msg.images.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {msg.images.map((img, idx) => (
                                <img
                                  key={idx}
                                  src={img.dataUrl}
                                  alt={img.name || 'User upload'}
                                  className="w-24 h-24 object-cover rounded-lg border border-black/10"
                                />
                              ))}
                            </div>
                          )}

                          {msg.content && (
                            <p className="text-sm text-[#141414] whitespace-pre-wrap leading-relaxed">
                              {msg.content}
                            </p>
                          )}

                          {msg.generatedImage && (
                            <img
                              src={msg.generatedImage}
                              alt="Generated output"
                              className="max-w-xs rounded-xl border border-black/10"
                            />
                          )}

                          {msg.links && msg.links.length > 0 && (
                            <div className="pt-1 space-y-1">
                              {msg.links.map((link, i) => (
                                <a
                                  key={i}
                                  href={link.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-xs text-[#EA580C] hover:underline mr-3"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>{link.title || link.url}</span>
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        ) : (
          <div className="space-y-8">
            {/* Owner Spotlight: See Everyone's AI Chats Button */}
            {showOwnerTools && (
              <section className="bg-white border border-black/10 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-[#EA580C]" />
                    <h2 className="text-base font-semibold">See Everyone&apos;s AI Chats</h2>
                  </div>
                  <p className="text-xs text-[#6B7280]">
                    Open every user and guest conversation with Independent AI, including photos and
                    generated images.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectArea('chats')}
                  className="px-4 py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>See Everyone&apos;s AI Chats</span>
                </button>
              </section>
            )}

            {/* Website & AI Controls (Admin, High Rank & Owner) */}
            <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Pause Website */}
              <div className="bg-white border border-black/10 rounded-2xl p-6 space-y-4 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {siteSettings.sitePaused ? (
                        <PauseCircle className="w-4 h-4 text-red-600" />
                      ) : (
                        <PlayCircle className="w-4 h-4 text-emerald-600" />
                      )}
                      <h2 className="text-base font-semibold">Pause Website</h2>
                    </div>
                    <span
                      className={`text-xs font-mono font-medium ${
                        siteSettings.sitePaused ? 'text-red-600' : 'text-emerald-700'
                      }`}
                    >
                      {siteSettings.sitePaused ? 'Paused' : 'Live'}
                    </span>
                  </div>
                  <p className="text-xs text-[#6B7280] leading-relaxed">
                    Lock the public website while keeping the staff portal open.
                  </p>
                  <input
                    type="text"
                    value={pauseMessageInput}
                    onChange={(e) => setPauseMessageInput(e.target.value)}
                    placeholder="Optional pause message..."
                    className="w-full px-3 py-2 text-xs border border-black/15 rounded-xl focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction === 'site-settings'}
                    onClick={() =>
                      void handleUpdateSiteSettings({
                        sitePaused: !siteSettings.sitePaused,
                        pauseMessage: pauseMessageInput,
                      })
                    }
                    className={`px-3.5 py-2 rounded-xl text-xs font-medium cursor-pointer disabled:opacity-60 ${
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
                      void handleUpdateSiteSettings({ pauseMessage: pauseMessageInput })
                    }
                    className="px-3 py-2 rounded-xl border border-black/15 hover:bg-black/5 text-xs font-medium cursor-pointer"
                  >
                    Save Msg
                  </button>
                </div>
              </div>

              {/* Pause All AIs */}
              <div className="bg-white border border-black/10 rounded-2xl p-6 space-y-4 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <BotOff className="w-4 h-4 text-[#EA580C]" />
                      <h2 className="text-base font-semibold">Pause All AIs</h2>
                    </div>
                    <span
                      className={`text-xs font-mono font-medium ${
                        siteSettings.aiPaused ? 'text-[#C2410C]' : 'text-emerald-700'
                      }`}
                    >
                      {siteSettings.aiPaused ? 'Paused' : 'Active'}
                    </span>
                  </div>
                  <p className="text-xs text-[#6B7280] leading-relaxed">
                    Keep the website accessible, but pause chat, photo vision, image generation,
                    tasks, and live voice.
                  </p>
                </div>
                <div>
                  <button
                    type="button"
                    disabled={busyAction === 'site-settings'}
                    onClick={() =>
                      void handleUpdateSiteSettings({ aiPaused: !siteSettings.aiPaused })
                    }
                    className={`px-4 py-2 rounded-xl text-xs font-medium cursor-pointer disabled:opacity-60 ${
                      siteSettings.aiPaused
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : 'bg-[#EA580C] hover:bg-[#C2410C] text-white'
                    }`}
                  >
                    {siteSettings.aiPaused ? 'Resume All AIs' : 'Pause All AIs'}
                  </button>
                </div>
              </div>

              {/* Refresh Website for All */}
              <div className="bg-white border border-black/10 rounded-2xl p-6 space-y-4 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 text-[#EA580C]" />
                    <h2 className="text-base font-semibold">Refresh for All</h2>
                  </div>
                  <p className="text-xs text-[#6B7280] leading-relaxed">
                    Force all active visitor browser tabs to reload and fetch the latest state.
                  </p>
                  {siteSettings.refreshVersion > 0 && (
                    <div className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                      Last: {new Date(siteSettings.refreshVersion).toLocaleString()}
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
                    <span>{busyAction === 'refresh-all' ? 'Sending...' : 'Refresh Website'}</span>
                  </button>
                </div>
              </div>
            </section>

            {/* Users: Credits, Tiers, Kick (High Rank+), Ban (Owner) */}
            <section className="bg-white border border-black/10 rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">
                    Users ({users.length}) · Credits, Tiers
                    {showKickButtons ? ', Kick' : ''}
                    {showOwnerTools ? ' & Ban' : ''}
                  </h2>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Refill daily credits, change account tiers
                    {showKickButtons ? ', kick active sessions' : ''}
                    {showOwnerTools ? ', or ban accounts' : ''}.
                  </p>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Filter users..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-black/12 rounded-lg focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
              </div>

              {banTargetUser && showOwnerTools && (
                <form
                  onSubmit={handleConfirmBan}
                  className="p-4 bg-red-50 border border-red-200 rounded-xl flex flex-wrap items-center gap-3"
                >
                  <div className="text-xs font-medium text-red-800">
                    Ban <span className="font-mono">{banTargetUser.email || banTargetUser.name}</span>:
                  </div>
                  <input
                    type="text"
                    value={banReasonInput}
                    onChange={(e) => setBanReasonInput(e.target.value)}
                    placeholder="Optional ban reason..."
                    className="flex-1 min-w-[180px] px-3 py-1.5 text-xs bg-white border border-red-200 rounded-lg focus:outline-none focus:border-red-500"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={busyAction === `ban:${banTargetUser.id}`}
                      className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium cursor-pointer"
                    >
                      Confirm Ban
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBanTargetUser(null);
                        setBanReasonInput('');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white border border-black/15 text-xs font-medium hover:bg-black/5 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-black/10 text-[#6B7280]">
                      <th className="py-2 pr-4 font-medium">User</th>
                      <th className="py-2 pr-4 font-medium">Tier</th>
                      <th className="py-2 pr-4 font-medium">Daily Usage (T / P / G / V)</th>
                      <th className="py-2 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/6">
                    {filteredUsers.map((u) => (
                      <tr key={u.id}>
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-[#141414]">{u.name}</span>
                            {u.banned && (
                              <span className="text-[11px] font-mono text-red-600 font-semibold">
                                Banned
                              </span>
                            )}
                          </div>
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
                            title="Reset daily usage to 0 so this user gets fresh credits"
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

                          {showKickButtons && (
                            <button
                              type="button"
                              onClick={() => void handleKickUser(u)}
                              disabled={busyAction === `kick:${u.id}`}
                              className="px-2.5 py-1 rounded-md border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                              title="Disconnect active session now"
                            >
                              <UserX className="w-3 h-3" />
                              <span>Kick</span>
                            </button>
                          )}

                          {showOwnerTools &&
                            (u.banned ? (
                              <button
                                type="button"
                                onClick={() => void handleUnbanUser(u)}
                                disabled={busyAction === `unban:${u.id}`}
                                className="px-2.5 py-1 rounded-md border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Unban</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setBanTargetUser(u);
                                  setBanReasonInput('');
                                }}
                                className="px-2.5 py-1 rounded-md border border-red-300 bg-red-50 text-red-700 hover:bg-red-100 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Ban className="w-3 h-3" />
                                <span>Ban</span>
                              </button>
                            ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Owner Exclusive: Log of Logins and Signups */}
            {showOwnerTools && (
              <section className="bg-white border border-black/10 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-[#EA580C]" />
                    <div>
                      <h2 className="text-base font-semibold">Logins &amp; Signups Log</h2>
                      <p className="text-xs text-[#6B7280]">
                        Recent signups, account logins, and guest sessions ({authLogs.length}).
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-[#F3F4F6] rounded-lg border border-black/8">
                    {(['all', 'signup', 'login', 'guest'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setLogFilter(f)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer capitalize ${
                          logFilter === f
                            ? 'bg-white text-[#141414] shadow-xs'
                            : 'text-[#6B7280] hover:text-[#141414]'
                        }`}
                      >
                        {f === 'all' ? 'All' : f === 'signup' ? 'Sign Up' : f === 'login' ? 'Log In' : 'Guest'}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredLogs.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#6B7280]">
                    No login or signup events recorded yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-black/10 text-[#6B7280]">
                          <th className="py-2 pr-4 font-medium">Time</th>
                          <th className="py-2 pr-4 font-medium">Event</th>
                          <th className="py-2 pr-4 font-medium">Name</th>
                          <th className="py-2 font-medium">Email / ID</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/6">
                        {filteredLogs.map((log) => (
                          <tr key={log.id}>
                            <td className="py-2.5 pr-4 font-mono tabular-nums text-[#6B7280] whitespace-nowrap">
                              {new Date(log.createdAt).toLocaleString()}
                            </td>
                            <td className="py-2.5 pr-4 font-medium capitalize">
                              <span
                                className={
                                  log.event === 'signup'
                                    ? 'text-[#EA580C]'
                                    : log.event === 'login'
                                    ? 'text-emerald-700'
                                    : 'text-[#6B7280]'
                                }
                              >
                                {log.event === 'signup'
                                  ? 'Sign Up'
                                  : log.event === 'login'
                                  ? 'Log In'
                                  : 'Guest'}
                              </span>
                            </td>
                            <td className="py-2.5 pr-4 text-[#141414]">{log.name}</td>
                            <td className="py-2.5 font-mono text-[#6B7280]">
                              {log.email || log.userId}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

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

            {/* Owner Exclusive: Reset Website (Never shown for Admin or High Rank) */}
            {showOwnerTools && (
              <section className="bg-white border border-red-200 rounded-2xl p-6 space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-red-700">
                    <AlertTriangle className="w-4 h-4" />
                    <h2 className="text-base font-semibold">Reset Website (Owner Only)</h2>
                  </div>
                  <p className="text-xs text-[#6B7280] leading-relaxed">
                    Clear all chats, messages, projects, scheduled tasks, auth logs, and guest
                    sessions, reset daily usage credits to 0, clear pause states, and refresh all
                    connected tabs. Registered accounts and staff passcodes are kept.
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
                  <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl space-y-3">
                    <p className="text-xs font-medium text-red-800">
                      Confirm full website reset? This deletes all chats, projects, tasks, auth
                      logs, and guest sessions.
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
                  ? 'Accounts, tiers, redeem codes, chats, auth logs, kick/ban states, and site controls are syncing online with Supabase.'
                  : 'To store accounts, tiers, auth logs, and site controls online in Supabase: (1) Run the SQL schema in your Supabase SQL Editor, then (2) add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Settings > Secrets.'}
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
        )}
      </main>
    </div>
  );
}
