/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { BotOff, Lock, PanelLeft, PauseCircle, RefreshCw } from 'lucide-react';
import { ChatView } from './components/ChatView';
import { ExploreView } from './components/ExploreView';
import { ImagesView } from './components/ImagesView';
import { ScheduledTasksView } from './components/ScheduledTasksView';
import { SecretPasswordPage } from './components/SecretPasswordPage';
import { Sidebar, type NavSection } from './components/Sidebar';
import { UpgradeModal } from './components/UpgradeModal';
import { VoiceView } from './components/VoiceView';
import { WelcomeScreen } from './components/WelcomeScreen';
import { apiFetch, readJsonSafe } from './lib/api';
import type {
  ChatMessage,
  ChatSession,
  GeneratedImageItem,
  Project,
  ScheduledTask,
  SiteSettings,
  UploadedImage,
  UserProfile,
} from './types';

export default function App() {
  const [routePath, setRoutePath] = useState<string>(() => window.location.pathname);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [hydrating, setHydrating] = useState<boolean>(true);
  const [welcomeMode, setWelcomeMode] = useState<'welcome' | 'login' | 'signup'>('welcome');

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [activeSection, setActiveSection] = useState<NavSection>('chat');
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [chats, setChats] = useState<ChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [generatedImages, setGeneratedImages] = useState<GeneratedImageItem[]>([]);

  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [siteSettings, setSiteSettings] = useState<SiteSettings>({
    sitePaused: false,
    aiPaused: false,
    pauseMessage: '',
    refreshVersion: 0,
  });
  const baselineRefreshVersionRef = useRef<number | null>(null);
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = token;

  useEffect(() => {
    function onPopState() {
      setRoutePath(window.location.pathname);
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  async function fetchSiteStatus() {
    try {
      const res = await apiFetch('/api/site-status', {}, tokenRef.current);
      if (!res.ok) return;
      const data = await readJsonSafe<
        SiteSettings & {
          sessionStatus?: 'none' | 'valid' | 'kicked' | 'banned';
          sessionNotice?: string;
        }
      >(res);
      if (
        tokenRef.current &&
        (data.sessionStatus === 'kicked' || data.sessionStatus === 'banned')
      ) {
        setToken(null);
        setUser(null);
        setProjects([]);
        setChats([]);
        setMessages([]);
        setTasks([]);
        setGeneratedImages([]);
        setActiveChatId(null);
        setActiveProjectId(null);
        setAuthNotice(
          data.sessionNotice ||
            (data.sessionStatus === 'banned'
              ? 'Your account has been banned by the owner.'
              : 'You were kicked by staff. Please sign in again.')
        );
      }
      if (typeof data.refreshVersion === 'number') {
        const isStaffRoute =
          window.location.pathname === '/staff-access' || window.location.pathname === '/admin';
        if (baselineRefreshVersionRef.current === null) {
          baselineRefreshVersionRef.current = data.refreshVersion;
        } else if (data.refreshVersion > baselineRefreshVersionRef.current) {
          baselineRefreshVersionRef.current = data.refreshVersion;
          if (!isStaffRoute) {
            window.location.reload();
            return;
          }
        }
      }
      setSiteSettings({
        sitePaused: Boolean(data.sitePaused),
        aiPaused: Boolean(data.aiPaused),
        pauseMessage: typeof data.pauseMessage === 'string' ? data.pauseMessage : '',
        refreshVersion: typeof data.refreshVersion === 'number' ? data.refreshVersion : 0,
      });
    } catch {
      // Ignore transient polling failures
    }
  }

  useEffect(() => {
    void fetchSiteStatus();
    const interval = window.setInterval(() => {
      void fetchSiteStatus();
    }, 12000);
    const onFocus = () => {
      void fetchSiteStatus();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function hydrateSession() {
      try {
        const res = await apiFetch('/api/auth/me');
        if (!res.ok) return;
        const data = await readJsonSafe<{ user?: UserProfile; token?: string }>(res);
        if (cancelled) return;
        if (data.user && data.token) {
          setUser(data.user);
          setToken(data.token);
          await loadWorkspace(data.token);
        }
      } catch {
        // Not signed in yet
      } finally {
        if (!cancelled) setHydrating(false);
      }
    }
    void hydrateSession();
    return () => {
      cancelled = true;
    };
  }, []);

  function navigateTo(nextPath: string) {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
      setRoutePath(nextPath);
    }
  }

  function getLastChatKey(userId: string) {
    return `nas_active_chat_${userId}`;
  }

  function rememberActiveChat(userId: string | undefined, chatId: string | null) {
    if (!userId) return;
    try {
      if (chatId) {
        localStorage.setItem(getLastChatKey(userId), chatId);
      } else {
        localStorage.removeItem(getLastChatKey(userId));
      }
    } catch {
      // Ignore storage errors
    }
  }

  async function loadWorkspace(authToken: string) {
    try {
      const res = await apiFetch('/api/workspace', {}, authToken);
      if (!res.ok) return;
      const data = await readJsonSafe<{
        user?: UserProfile;
        projects?: Project[];
        chats?: ChatSession[];
        tasks?: ScheduledTask[];
        generatedImages?: GeneratedImageItem[];
      }>(res);
      const loadedUser: UserProfile | undefined = data.user;
      if (loadedUser) setUser(loadedUser);
      const loadedChats: ChatSession[] = data.chats || [];
      setProjects(data.projects || []);
      setChats(loadedChats);
      setTasks(data.tasks || []);
      setGeneratedImages(data.generatedImages || []);

      if (loadedUser && loadedChats.length > 0) {
        let savedChatId: string | null = null;
        try {
          savedChatId = localStorage.getItem(getLastChatKey(loadedUser.id));
        } catch {
          savedChatId = null;
        }
        const targetChat = loadedChats.find((c) => c.id === savedChatId);
        if (targetChat) {
          setActiveChatId(targetChat.id);
          const msgRes = await apiFetch(`/api/chats/${targetChat.id}/messages`, {}, authToken);
          if (msgRes.ok) {
            const msgData = await readJsonSafe<{ messages?: ChatMessage[] }>(msgRes);
            setMessages(msgData.messages || []);
          }
        }
      }
    } catch {
      // Ignore network load errors
    }
  }

  function handleAuthenticated(nextUser: UserProfile, nextToken: string) {
    setAuthNotice(null);
    setUser(nextUser);
    setToken(nextToken);
    setChatError(null);
    setActiveChatId(null);
    setMessages([]);
    void loadWorkspace(nextToken);
  }

  function handleLogout() {
    void apiFetch('/api/auth/logout', { method: 'POST' }, token).catch(() => {});
    setAuthNotice(null);
    setToken(null);
    setUser(null);
    setProjects([]);
    setChats([]);
    setMessages([]);
    setTasks([]);
    setGeneratedImages([]);
    setActiveChatId(null);
    setActiveProjectId(null);
    setWelcomeMode('welcome');
  }

  function handleSwitchToLogin() {
    handleLogout();
    setWelcomeMode('login');
    navigateTo('/');
  }

  async function handleSelectChat(chatId: string) {
    if (!token) return;
    setActiveSection('chat');
    setActiveChatId(chatId);
    rememberActiveChat(user?.id, chatId);
    setChatError(null);
    try {
      const res = await apiFetch(`/api/chats/${chatId}/messages`, {}, token);
      const data = await readJsonSafe<{ messages?: ChatMessage[] }>(res);
      if (res.ok) {
        setMessages(data.messages || []);
      }
    } catch {
      setMessages([]);
    }
  }

  function handleNewChat() {
    setActiveSection('chat');
    setActiveChatId(null);
    rememberActiveChat(user?.id, null);
    setMessages([]);
    setChatError(null);
  }

  async function handleCreateProject(name: string) {
    if (!token) return;
    const res = await apiFetch(
      '/api/projects',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      },
      token
    );
    const data = await readJsonSafe<{ project?: Project }>(res);
    const createdProject = data.project;
    if (res.ok && createdProject) {
      setProjects((prev) => [createdProject, ...prev]);
      setActiveProjectId(createdProject.id);
    }
  }

  async function handleDeleteProject(projectId: string) {
    if (!token) return;
    await apiFetch(`/api/projects/${projectId}`, { method: 'DELETE' }, token);
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    if (activeProjectId === projectId) setActiveProjectId(null);
  }

  async function handleDeleteChat(chatId: string) {
    if (!token) return;
    await apiFetch(`/api/chats/${chatId}`, { method: 'DELETE' }, token);
    setChats((prev) => prev.filter((c) => c.id !== chatId));
    if (activeChatId === chatId) {
      setActiveChatId(null);
      rememberActiveChat(user?.id, null);
      setMessages([]);
    }
  }

  async function handleSendMessage(payload: { text: string; images: UploadedImage[] }) {
    if (!token) return;
    setChatError(null);
    setSending(true);

    const tempId = `temp_${Date.now()}`;
    const optimisticUserMsg: ChatMessage = {
      id: tempId,
      chatId: activeChatId || 'pending',
      role: 'user',
      content: payload.text,
      images: payload.images.length > 0 ? payload.images : undefined,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    try {
      const res = await apiFetch(
        '/api/chat/send',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chatId: activeChatId,
            projectId: activeProjectId,
            message: payload.text,
            images: payload.images,
          }),
        },
        token
      );
      const data = await readJsonSafe<{
        error?: string;
        user?: UserProfile;
        chat?: ChatSession;
        userMessage: ChatMessage;
        assistantMessage: ChatMessage;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Could not send message.');
      }

      if (data.user) setUser(data.user);
      const updatedChat = data.chat;
      if (updatedChat) {
        setActiveChatId(updatedChat.id);
        rememberActiveChat(user?.id, updatedChat.id);
        setChats((prev) => {
          const exists = prev.some((c) => c.id === updatedChat.id);
          if (exists) {
            return [updatedChat, ...prev.filter((c) => c.id !== updatedChat.id)];
          }
          return [updatedChat, ...prev];
        });
      }

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== tempId),
        data.userMessage,
        data.assistantMessage,
      ]);

      const genImgUrl = data.assistantMessage?.generatedImage;
      if (genImgUrl) {
        setGeneratedImages((prev) => [
          {
            id: data.assistantMessage.id,
            chatId: updatedChat?.id || activeChatId || '',
            prompt: payload.text || 'Generated image',
            dataUrl: genImgUrl,
            createdAt: data.assistantMessage.createdAt,
          },
          ...prev,
        ]);
      }
    } catch (err) {
      // Refresh saved chats/messages in case user message was saved before an AI error
      if (token) {
        void loadWorkspace(token);
      }
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setChatError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSending(false);
    }
  }

  if (hydrating) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] flex flex-col items-center justify-center gap-2 text-[#141414]">
        <div className="text-xl font-bold tracking-tight font-['Plus_Jakarta_Sans']">
          Independent.
        </div>
        <div className="text-xs text-[#6B7280]">Restoring your session...</div>
      </div>
    );
  }

  if (routePath === '/staff-access' || routePath === '/admin') {
    return (
      <SecretPasswordPage
        onBack={() => {
          setActiveSection('explore');
          navigateTo('/');
        }}
        onSiteSettingsChanged={(next) => {
          baselineRefreshVersionRef.current = next.refreshVersion;
          setSiteSettings(next);
        }}
      />
    );
  }

  if (siteSettings.sitePaused) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-black/10 rounded-2xl p-8 text-center space-y-5 shadow-xs">
          <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center mx-auto text-red-600">
            <PauseCircle className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold tracking-tight text-[#141414]">
              Website Temporarily Paused
            </h1>
            <p className="text-sm text-[#4B5563] leading-relaxed">
              {siteSettings.pauseMessage ||
                'Independent. is currently paused by the owner. Please check back shortly.'}
            </p>
          </div>
          <div className="flex flex-col items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => void fetchSiteStatus()}
              className="px-4 py-2 rounded-xl bg-[#141414] hover:bg-[#262626] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Check Again</span>
            </button>
            <button
              type="button"
              onClick={() => navigateTo('/staff-access')}
              className="text-xs text-[#9CA3AF] hover:text-[#4B5563] inline-flex items-center gap-1 cursor-pointer"
            >
              <Lock className="w-3 h-3" />
              <span>Owner / Staff Access</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!user || !token) {
    return (
      <WelcomeScreen
        onAuthenticated={handleAuthenticated}
        initialMode={welcomeMode}
        notice={authNotice}
      />
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-white text-[#141414]">
      <Sidebar
        open={sidebarOpen}
        onCloseMobile={() => {
          if (window.innerWidth < 1024) setSidebarOpen(false);
        }}
        activeSection={activeSection}
        onSelectSection={(section) => setActiveSection(section)}
        onNewChat={handleNewChat}
        projects={projects}
        activeProjectId={activeProjectId}
        onSelectProject={setActiveProjectId}
        onCreateProject={handleCreateProject}
        onDeleteProject={handleDeleteProject}
        chats={chats}
        activeChatId={activeChatId}
        onSelectChat={(id) => void handleSelectChat(id)}
        onDeleteChat={handleDeleteChat}
        user={user}
        onOpenUpgrade={() => setUpgradeOpen(true)}
        onLogout={handleLogout}
        onSwitchToLogin={handleSwitchToLogin}
      />

      <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-white">
        {/* Header */}
        <header className="h-14 shrink-0 px-4 sm:px-6 border-b border-black/8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label="Toggle sidebar"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-[#4B5563] hover:text-[#141414] hover:bg-black/5 transition-colors cursor-pointer shrink-0"
            >
              <PanelLeft className="w-5 h-5" />
            </button>

            <div className="flex items-baseline gap-2.5 min-w-0">
              <span className="text-lg font-bold tracking-tight text-[#141414] whitespace-nowrap shrink-0 font-['Plus_Jakarta_Sans']">
                Independent.
              </span>
              <span className="text-xs text-[#6B7280] truncate hidden sm:inline">
                Sees your photos · makes new ones
              </span>
            </div>
          </div>

          <div className="text-xs font-mono text-[#6B7280] whitespace-nowrap shrink-0">
            vision.nas
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 flex flex-col min-h-0 overflow-y-auto">
          {siteSettings.aiPaused && (
            <div className="px-4 sm:px-6 py-2.5 bg-orange-50 border-b border-orange-200 text-xs text-[#9A3412] flex items-center justify-center gap-2 shrink-0">
              <BotOff className="w-4 h-4 shrink-0 text-[#EA580C]" />
              <span>
                All AI features (chat, photo analysis, image generation, scheduled AI runs, and
                voice) are temporarily paused by the owner.
              </span>
            </div>
          )}
          {activeSection === 'chat' && (
            <ChatView
              activeChatId={activeChatId}
              messages={messages}
              sending={sending}
              error={chatError}
              onDismissError={() => setChatError(null)}
              onSendMessage={handleSendMessage}
              user={user}
              onSwitchToLogin={handleSwitchToLogin}
            />
          )}

          {activeSection === 'images' && (
            <ImagesView
              images={generatedImages}
              token={token}
              user={user}
              onImageCreated={(img, updatedUser) => {
                setGeneratedImages((prev) => [img, ...prev]);
                setUser(updatedUser);
              }}
              onSwitchToLogin={handleSwitchToLogin}
            />
          )}

          {activeSection === 'tasks' && (
            <ScheduledTasksView
              tasks={tasks}
              token={token}
              onTaskCreated={(task) => setTasks((prev) => [task, ...prev])}
              onTaskUpdated={(task, updatedUser) => {
                setTasks((prev) => prev.map((t) => (t.id === task.id ? task : t)));
                setUser(updatedUser);
              }}
              onTaskDeleted={(taskId) =>
                setTasks((prev) => prev.filter((t) => t.id !== taskId))
              }
            />
          )}

          {activeSection === 'voice' && (
            <VoiceView
              token={token}
              user={user}
              onUserUpdated={setUser}
              onSwitchToLogin={handleSwitchToLogin}
            />
          )}

          {activeSection === 'apps' && <div className="flex-1 bg-white" />}

          {activeSection === 'explore' && (
            <ExploreView
              onStartPrompt={(prompt) => {
                setActiveSection('chat');
                setActiveChatId(null);
                setMessages([]);
                void handleSendMessage({ text: prompt, images: [] });
              }}
              onOpenSecretDoor={() => navigateTo('/staff-access')}
            />
          )}
        </main>
      </div>

      <UpgradeModal
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        user={user}
        token={token}
        onUserUpdated={setUser}
        onSwitchToLogin={handleSwitchToLogin}
      />
    </div>
  );
}
