import React, { useState } from 'react';
import {
  CalendarClock,
  Compass,
  Folder,
  Grid2x2,
  Image as ImageIcon,
  LifeBuoy,
  LogOut,
  MessageSquare,
  Mic,
  Plus,
  Shield,
  SquarePen,
  Trash2,
  Zap,
} from 'lucide-react';
import type { ChatSession, Project, UserProfile } from '../types';

export type NavSection = 'chat' | 'images' | 'tasks' | 'voice' | 'apps' | 'explore';

interface SidebarProps {
  open: boolean;
  onCloseMobile: () => void;
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  onNewChat: () => void;
  projects: Project[];
  activeProjectId: string | null;
  onSelectProject: (projectId: string | null) => void;
  onCreateProject: (name: string) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  chats: ChatSession[];
  activeChatId: string | null;
  onSelectChat: (chatId: string) => void;
  onDeleteChat: (chatId: string) => Promise<void>;
  user: UserProfile;
  onOpenUpgrade: () => void;
  onLogout: () => void;
  onOpenAdmin: () => void;
  onSwitchToLogin: () => void;
}

export function Sidebar({
  open,
  onCloseMobile,
  activeSection,
  onSelectSection,
  onNewChat,
  projects,
  activeProjectId,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  chats,
  activeChatId,
  onSelectChat,
  onDeleteChat,
  user,
  onOpenUpgrade,
  onLogout,
  onOpenAdmin,
  onSwitchToLogin,
}: SidebarProps) {
  const [creatingProject, setCreatingProject] = useState(false);
  const [projectName, setProjectName] = useState('');

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    if (!projectName.trim()) return;
    await onCreateProject(projectName.trim());
    setProjectName('');
    setCreatingProject(false);
  }

  const tierLabel =
    user.tier === 'guest'
      ? 'Guest tier'
      : user.tier === 'free'
      ? 'Free tier'
      : user.tier === 'pro'
      ? 'Pro tier'
      : 'Premium tier';

  const initial = (user.name || user.email || 'A').trim().charAt(0).toUpperCase() || 'A';

  const visibleChats = activeProjectId
    ? chats.filter((c) => c.projectId === activeProjectId)
    : chats;

  if (!open) return null;

  return (
    <>
      <div
        onClick={onCloseMobile}
        className="fixed inset-0 bg-black/25 z-30 lg:hidden"
        aria-hidden="true"
      />
      <aside className="fixed lg:static inset-y-0 left-0 z-40 w-[264px] shrink-0 bg-[#F7F7F7] border-r border-black/8 flex flex-col h-full select-none">
        {/* Main Menu */}
        <div className="p-3 space-y-0.5">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onCloseMobile();
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeSection === 'chat' && !activeChatId
                ? 'bg-black/6 text-[#141414]'
                : 'text-[#374151] hover:bg-black/5 hover:text-[#141414]'
            }`}
          >
            <SquarePen className="w-4 h-4 shrink-0" />
            <span>New chat</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectSection('images');
              onCloseMobile();
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeSection === 'images'
                ? 'bg-black/6 text-[#141414]'
                : 'text-[#374151] hover:bg-black/5 hover:text-[#141414]'
            }`}
          >
            <ImageIcon className="w-4 h-4 shrink-0" />
            <span>Images</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectSection('tasks');
              onCloseMobile();
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeSection === 'tasks'
                ? 'bg-black/6 text-[#141414]'
                : 'text-[#374151] hover:bg-black/5 hover:text-[#141414]'
            }`}
          >
            <CalendarClock className="w-4 h-4 shrink-0" />
            <span>Scheduled tasks</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectSection('voice');
              onCloseMobile();
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeSection === 'voice'
                ? 'bg-black/6 text-[#141414]'
                : 'text-[#374151] hover:bg-black/5 hover:text-[#141414]'
            }`}
          >
            <Mic className="w-4 h-4 shrink-0" />
            <span>Voice</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectSection('apps');
              onCloseMobile();
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeSection === 'apps'
                ? 'bg-black/6 text-[#141414]'
                : 'text-[#374151] hover:bg-black/5 hover:text-[#141414]'
            }`}
          >
            <Grid2x2 className="w-4 h-4 shrink-0" />
            <span>Apps</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectSection('explore');
              onCloseMobile();
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeSection === 'explore'
                ? 'bg-black/6 text-[#141414]'
                : 'text-[#374151] hover:bg-black/5 hover:text-[#141414]'
            }`}
          >
            <Compass className="w-4 h-4 shrink-0" />
            <span>Explore</span>
          </button>

          <a
            href="https://nasforyou.lovable.app/"
            target="_blank"
            rel="noreferrer"
            onClick={onCloseMobile}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-[#374151] hover:bg-black/5 hover:text-[#141414] transition-colors cursor-pointer whitespace-nowrap"
          >
            <LifeBuoy className="w-4 h-4 shrink-0" />
            <span>Support</span>
          </a>
        </div>

        {/* Scrollable Projects + Recents */}
        <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-5">
          {/* Projects */}
          <div>
            <div className="flex items-center justify-between px-3 py-1.5">
              <span className="text-xs font-medium text-[#6B7280]">Projects</span>
              <button
                type="button"
                onClick={() => setCreatingProject((v) => !v)}
                aria-label="Create project"
                className="p-1 rounded-md text-[#6B7280] hover:text-[#141414] hover:bg-black/5 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {creatingProject && (
              <form onSubmit={handleCreateProject} className="px-2 pb-2 flex gap-1.5">
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="Project name..."
                  autoFocus
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-black/15 rounded-md focus:outline-none focus:border-[#EA580C]"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1.5 text-xs font-medium bg-[#141414] text-white rounded-md hover:bg-[#262626] cursor-pointer shrink-0"
                >
                  Add
                </button>
              </form>
            )}

            {projects.length === 0 ? (
              <div className="px-3 py-1.5 text-xs text-[#9CA3AF]">No projects yet</div>
            ) : (
              <div className="space-y-0.5">
                {activeProjectId && (
                  <button
                    type="button"
                    onClick={() => onSelectProject(null)}
                    className="w-full text-left px-3 py-1.5 text-xs text-[#EA580C] hover:underline cursor-pointer"
                  >
                    Show all chats
                  </button>
                )}
                {projects.map((proj) => (
                  <div
                    key={proj.id}
                    className={`group flex items-center justify-between px-3 py-1.5 rounded-lg text-sm transition-colors ${
                      activeProjectId === proj.id
                        ? 'bg-black/6 text-[#141414] font-medium'
                        : 'text-[#374151] hover:bg-black/5'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onSelectProject(activeProjectId === proj.id ? null : proj.id)
                      }
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <Folder className="w-3.5 h-3.5 shrink-0 text-[#6B7280]" />
                      <span className="truncate">{proj.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteProject(proj.id)}
                      aria-label={`Delete project ${proj.name}`}
                      className="opacity-0 group-hover:opacity-100 p-1 text-[#9CA3AF] hover:text-red-600 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recents */}
          <div>
            <div className="px-3 py-1.5 text-xs font-medium text-[#6B7280]">Recents</div>
            {visibleChats.length === 0 ? (
              <div className="px-3 py-1.5 text-xs text-[#9CA3AF]">
                {activeProjectId ? 'No chats in this project' : 'No recent chats yet'}
              </div>
            ) : (
              <div className="space-y-0.5">
                {visibleChats.map((chat) => (
                  <div
                    key={chat.id}
                    className={`group flex items-center justify-between px-3 py-1.5 rounded-lg text-sm transition-colors ${
                      activeSection === 'chat' && activeChatId === chat.id
                        ? 'bg-black/7 text-[#141414] font-medium'
                        : 'text-[#374151] hover:bg-black/5'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectChat(chat.id);
                        onCloseMobile();
                      }}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5 shrink-0 text-[#9CA3AF]" />
                      <span className="truncate">{chat.title}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteChat(chat.id)}
                      aria-label={`Delete chat ${chat.title}`}
                      className="opacity-0 group-hover:opacity-100 p-1 text-[#9CA3AF] hover:text-red-600 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Account Profile (Bottom Left) */}
        <div className="p-3 border-t border-black/8 bg-[#F7F7F7] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenUpgrade}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left p-1.5 rounded-lg hover:bg-black/5 transition-colors cursor-pointer"
            >
              <div className="w-8 h-8 rounded-full bg-[#141414] text-white text-xs font-semibold flex items-center justify-center shrink-0">
                {initial}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-[#141414] truncate">
                  {user.name || 'account user'}
                </div>
                <div className="text-xs text-[#6B7280] truncate">{tierLabel}</div>
              </div>
            </button>

            <button
              type="button"
              onClick={onLogout}
              title={user.isGuest ? 'Exit guest session' : 'Log out'}
              aria-label="Log out"
              className="p-2 rounded-lg text-[#6B7280] hover:text-[#141414] hover:bg-black/5 transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {user.isGuest ? (
              <button
                type="button"
                onClick={onSwitchToLogin}
                className="flex-1 px-3 py-1.5 text-xs font-medium bg-[#141414] text-white rounded-lg hover:bg-[#262626] transition-colors cursor-pointer whitespace-nowrap"
              >
                Log In / Sign Up
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenUpgrade}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-black/12 text-[#141414] rounded-lg hover:bg-[#FAFAFA] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5 text-[#EA580C]" />
                <span>Upgrade · Redeem</span>
              </button>
            )}

            {user.isAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="px-2.5 py-1.5 text-xs font-medium bg-white border border-black/12 text-[#141414] rounded-lg hover:bg-[#FAFAFA] transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap"
                title="Admin console"
              >
                <Shield className="w-3.5 h-3.5 text-[#EA580C]" />
                <span>Admin</span>
              </button>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}
