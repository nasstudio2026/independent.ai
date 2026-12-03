import React, { useState } from 'react';
import { ArrowRight, Check, Eye, Sparkles } from 'lucide-react';
import { apiFetch, readJsonSafe } from '../lib/api';
import type { UserProfile } from '../types';

interface WelcomeScreenProps {
  onAuthenticated: (user: UserProfile, token: string) => void;
  initialMode?: 'welcome' | 'login' | 'signup';
  notice?: string | null;
}

export function WelcomeScreen({
  onAuthenticated,
  initialMode = 'welcome',
  notice = null,
}: WelcomeScreenProps) {
  const [mode, setMode] = useState<'welcome' | 'login' | 'signup'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(notice);

  async function handleGuest() {
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/guest', { method: 'POST' });
      const data = await readJsonSafe<{ user: UserProfile; token: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not start guest session.');
      onAuthenticated(data.user, data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'signup' ? '/api/auth/register' : '/api/auth/login';
      const res = await apiFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, name }),
      });
      const data = await readJsonSafe<{ user: UserProfile; token: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Authentication failed.');
      onAuthenticated(data.user, data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#141414] flex flex-col justify-between px-6 py-8">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between gap-8">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <span className="text-xl font-bold tracking-tight font-['Plus_Jakarta_Sans']">
            Independent.
          </span>
          <span className="text-sm text-[#6B7280] hidden sm:inline">
            Sees your photos · makes new ones
          </span>
        </div>
        <div className="text-xs font-mono text-[#6B7280] whitespace-nowrap shrink-0">
          vision.nas
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto my-auto py-12 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 space-y-6">
          <div className="text-xs font-medium text-[#EA580C] tracking-wide">
            Official Nas Studio AI
          </div>
          <h1 className="text-5xl sm:text-6xl font-bold tracking-tight leading-[1.05] text-[#141414] [text-wrap:balance]">
            independent.
          </h1>
          <p className="text-lg text-[#4B5563] max-w-xl leading-relaxed">
            Upload or drop any photo to ask questions, generate new images, read web links
            automatically, and talk in real time with Nas Studio AI.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 max-w-xl">
            <div className="p-4 bg-white border border-black/8 rounded-xl">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#141414]">
                <Eye className="w-4 h-4 text-[#EA580C]" />
                <span>Free Account</span>
              </div>
              <p className="mt-1.5 text-xs text-[#6B7280] tabular-nums leading-relaxed">
                40 texts · 10 photos sent · 20 generated · 20 voice calls daily
              </p>
            </div>
            <div className="p-4 bg-white border border-black/8 rounded-xl">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#141414]">
                <Sparkles className="w-4 h-4 text-[#6B7280]" />
                <span>Guest Access</span>
              </div>
              <p className="mt-1.5 text-xs text-[#6B7280] tabular-nums leading-relaxed">
                10 daily texts · photos and voice require a free account
              </p>
            </div>
          </div>

          <div className="pt-2 text-xs text-[#6B7280] flex flex-wrap items-center gap-x-4 gap-y-2">
            <span>
              Made by{' '}
              <a
                href="https://l1nk.dev/tzII4xA"
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-[#141414]"
              >
                Nas Studio
              </a>
            </span>
            <span aria-hidden="true">·</span>
            <a
              href="https://duo-arcade.lovable.app/"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#141414] underline"
            >
              Duo Arcade
            </a>
            <span aria-hidden="true">·</span>
            <a
              href="https://nookcall.base44.app/"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#141414] underline"
            >
              NookCall
            </a>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="bg-white border border-black/10 rounded-2xl p-6 sm:p-8 shadow-sm">
            {mode === 'welcome' ? (
              <div className="space-y-5">
                <div>
                  <h2 className="text-xl font-semibold text-[#141414]">Get started</h2>
                  <p className="mt-1 text-sm text-[#6B7280]">
                    Save your chats, projects, and daily limits online or try a quick guest session.
                  </p>
                </div>

                {error && (
                  <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                    {error}
                  </div>
                )}

                <div className="space-y-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setMode('login');
                    }}
                    disabled={loading}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#141414] hover:bg-[#262626] text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>Log In / Sign Up</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={handleGuest}
                    disabled={loading}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-[#F5F5F5] text-[#141414] border border-black/15 text-sm font-medium transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {loading ? 'Starting session...' : 'Try as Guest'}
                  </button>
                </div>

                <div className="pt-3 border-t border-black/8 space-y-2 text-xs text-[#6B7280]">
                  <div className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
                    <span>Daily usage resets automatically every 24 hours</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
                    <span>Instant link reading and real-time voice mode</span>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleAuthSubmit} className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-semibold text-[#141414]">
                    {mode === 'login' ? 'Log In' : 'Create Account'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setMode('welcome');
                    }}
                    className="text-xs text-[#6B7280] hover:text-[#141414] cursor-pointer"
                  >
                    Back
                  </button>
                </div>

                <div className="flex gap-1 p-1 bg-[#F3F4F6] rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setMode('login');
                    }}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      mode === 'login'
                        ? 'bg-white text-[#141414] shadow-xs'
                        : 'text-[#6B7280] hover:text-[#141414]'
                    }`}
                  >
                    Log In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setMode('signup');
                    }}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      mode === 'signup'
                        ? 'bg-white text-[#141414] shadow-xs'
                        : 'text-[#6B7280] hover:text-[#141414]'
                    }`}
                  >
                    Sign Up
                  </button>
                </div>

                {error && (
                  <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                    {error}
                  </div>
                )}

                {mode === 'signup' && (
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">
                      Display Name
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name"
                      className="w-full px-3 py-2 text-sm bg-white border border-black/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EA580C]/30 focus:border-[#EA580C]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3 py-2 text-sm bg-white border border-black/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EA580C]/30 focus:border-[#EA580C]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full px-3 py-2 text-sm bg-white border border-black/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EA580C]/30 focus:border-[#EA580C]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-60"
                >
                  {loading
                    ? 'Please wait...'
                    : mode === 'login'
                    ? 'Log In'
                    : 'Create Free Account'}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>

      <footer className="max-w-5xl w-full mx-auto text-xs text-[#6B7280] flex flex-wrap items-center justify-between gap-4 border-t border-black/8 pt-4">
        <span>Nas Studio AI · Instagram: nas studio</span>
        <span>Support: independent.nasstudio@gmail.com · nasstudio.support@gmail.com</span>
      </footer>
    </div>
  );
}
