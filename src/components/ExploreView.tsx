import React from 'react';
import { ArrowUpRight, Gamepad2, PhoneCall, Sparkles } from 'lucide-react';

interface ExploreViewProps {
  onStartPrompt: (prompt: string) => void;
  onOpenSecretDoor: () => void;
}

export function ExploreView({ onStartPrompt, onOpenSecretDoor }: ExploreViewProps) {
  const starterPrompts = [
    {
      title: 'Introduce Nas Studio',
      prompt: 'Tell me about Nas Studio, who made it, and your games and apps.',
    },
    {
      title: 'Fox in the snow',
      prompt: 'Make a picture of a fox in the snow.',
    },
    {
      title: 'Read a web link',
      prompt: 'Summarize what this site is about: https://duo-arcade.lovable.app/',
    },
  ];

  return (
    <div className="max-w-4xl mx-auto px-6 py-10 space-y-10">
      <section className="space-y-3">
        <h1 className="text-3xl font-bold tracking-tight text-[#141414]">
          Explore Nas Studio
        </h1>
        <p className="text-base text-[#4B5563] max-w-2xl leading-relaxed">
          Nas Studio is a dev group that makes fun games and apps to bring people and their loved
          ones together. Find out more of us in{' '}
          <a
            href="https://l1nk.dev/tzII4xA"
            target="_blank"
            rel="noreferrer"
            className="text-[#EA580C] underline font-medium"
          >
            https://l1nk.dev/tzII4xA
          </a>
        </p>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <a
          href="https://duo-arcade.lovable.app/"
          target="_blank"
          rel="noreferrer"
          className="group p-6 bg-white border border-black/10 rounded-2xl hover:border-black/25 transition-colors flex flex-col justify-between gap-4"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-base font-semibold text-[#141414]">
                <Gamepad2 className="w-5 h-5 text-[#EA580C]" />
                <span>Duo Arcade</span>
              </div>
              <ArrowUpRight className="w-4 h-4 text-[#9CA3AF] group-hover:text-[#141414]" />
            </div>
            <p className="text-sm text-[#4B5563] leading-relaxed">
              A 2-player game built to play together with your loved one.
            </p>
          </div>
          <span className="text-xs font-mono text-[#6B7280]">duo-arcade.lovable.app</span>
        </a>

        <a
          href="https://nookcall.base44.app/"
          target="_blank"
          rel="noreferrer"
          className="group p-6 bg-white border border-black/10 rounded-2xl hover:border-black/25 transition-colors flex flex-col justify-between gap-4"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-base font-semibold text-[#141414]">
                <PhoneCall className="w-5 h-5 text-[#EA580C]" />
                <span>NookCall</span>
              </div>
              <ArrowUpRight className="w-4 h-4 text-[#9CA3AF] group-hover:text-[#141414]" />
            </div>
            <p className="text-sm text-[#4B5563] leading-relaxed">
              A call app where you can call people immediately without logging in.
            </p>
          </div>
          <span className="text-xs font-mono text-[#6B7280]">nookcall.base44.app</span>
        </a>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[#141414]">
          <button
            type="button"
            onClick={onOpenSecretDoor}
            className="text-left font-semibold text-[#141414] bg-transparent border-0 p-0 cursor-default focus:outline-none"
          >
            Try with Independent.
          </button>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {starterPrompts.map((item) => (
            <button
              key={item.title}
              type="button"
              onClick={() => onStartPrompt(item.prompt)}
              className="text-left p-4 bg-[#FAFAFA] hover:bg-[#F3F4F6] border border-black/8 rounded-xl transition-colors cursor-pointer space-y-1.5"
            >
              <div className="flex items-center gap-1.5 text-sm font-medium text-[#141414]">
                <Sparkles className="w-3.5 h-3.5 text-[#EA580C]" />
                <span>{item.title}</span>
              </div>
              <p className="text-xs text-[#6B7280] line-clamp-2">{item.prompt}</p>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
