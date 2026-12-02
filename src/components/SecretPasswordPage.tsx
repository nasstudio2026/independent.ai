import React, { useState } from 'react';
import { ArrowLeft, Lock } from 'lucide-react';

interface SecretPasswordPageProps {
  onBack: () => void;
}

export function SecretPasswordPage({ onBack }: SecretPasswordPageProps) {
  const [password, setPassword] = useState('');

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
      <div className="max-w-sm w-full bg-white border border-black/10 rounded-2xl p-6 sm:p-8 space-y-5 shadow-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-base font-bold text-[#141414]">
            <Lock className="w-4 h-4 text-[#EA580C]" />
            <span>Restricted Access</span>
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

        <p className="text-sm text-[#6B7280]">
          Enter the staff password to continue.
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter password"
            autoFocus
            className="w-full px-3.5 py-2.5 text-sm border border-black/15 rounded-xl focus:outline-none focus:border-[#EA580C]"
          />
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-[#141414] hover:bg-[#262626] text-white text-sm font-medium transition-colors cursor-pointer"
          >
            Continue
          </button>
        </form>
      </div>
    </div>
  );
}
