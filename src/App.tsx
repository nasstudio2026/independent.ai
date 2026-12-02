/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { PanelLeft } from 'lucide-react';
import { AdminPage } from './components/AdminPage';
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
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  useEffect(() => {
    function onPopState() {
      setRoutePath(window.location.pathname);
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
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
    setUser(nextUser);
    setToken(nextToken);
    setChatError(null);
    setActiveChatId(null);
    setMessages([]);
    void loadWorkspace(nextToken);
  }

  function handleLogout() {
    void apiFetch('/api/auth/logout', { method: 'POST' }, token).catch(() => {});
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

  if (routePath === '/admin') {
    return (
      <AdminPage
        user={user}
        token={token}
        onAuthenticated={handleAuthenticated}
        onExitAdmin={() => navigateTo('/')}
      />
    );
  }

  if (routePath === '/staff-access') {
    return (
      <SecretPasswordPage
        onBack={() => {
          setActiveSection('explore');
          navigateTo('/');
        }}
      />
    );
  }

  if (!user || !token) {
    return (
      <WelcomeScreen
        onAuthenticated={handleAuthenticated}
        initialMode={welcomeMode}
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
        onOpenAdmin={() => navigateTo('/admin')}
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
