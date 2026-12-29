import React, { useRef, useState } from 'react';
import { AudioLines, Paperclip, Send, Globe } from 'lucide-react';
import {
  LANGUAGE_OPTIONS,
  NavRoute,
  SphereState,
  SupportedLanguage,
} from '../types';
import { WaveSphere } from './WaveSphere';

interface HomeViewProps {
  language: SupportedLanguage;
  onLanguageChange: (lang: SupportedLanguage) => void;
  onNavigate: (route: NavRoute) => void;
  onStartPrompt: (prompt: string, openVoice?: boolean) => void;
  sphereState: SphereState;
}

export const HomeView: React.FC<HomeViewProps> = ({
  language,
  onLanguageChange,
  onNavigate,
  onStartPrompt,
  sphereState,
}) => {
  const [query, setQuery] = useState('');
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [attachedName, setAttachedName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const currentLang =
    LANGUAGE_OPTIONS.find((l) => l.code === language) ?? LANGUAGE_OPTIONS[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      onNavigate('voice');
      return;
    }
    onStartPrompt(trimmed, false);
    setQuery('');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) setAttachedName(file.name);
  };

  return (
    <div className="mx-auto flex w-full max-w-[780px] flex-1 flex-col items-center justify-center py-4 lg:py-2">
      {/* Particle-wave sphere avatar */}
      <div className="mb-3">
        <WaveSphere
          state={sphereState}
          size={235}
          onClick={() => onNavigate('voice')}
          ariaLabel="Talk to Ascend"
        />
      </div>

      {/* Hero greeting */}
      <h1 className="text-center text-[30px] font-bold tracking-[-0.025em] text-white sm:text-[38px]">
        Where do you want to grow today?
      </h1>
      <p className="mt-2 text-center text-[15px] text-ascend-muted">
        Speak in English, తెలుగు or हिन्दी
      </p>

      {/* Central composer bar */}
      <form
        onSubmit={handleSubmit}
        className="glass-panel relative mt-7 w-full rounded-[22px] p-4 transition-colors focus-within:border-violet-400/45"
      >
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ask Ascend about your career..."
          aria-label="Ask Ascend about your career"
          className="w-full bg-transparent px-1 pb-5 pt-1 text-[15.5px] text-white placeholder-[#8e95b5] focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Attach resume */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.doc,.docx,.txt"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium text-[#d4d9f0]"
            >
              <Paperclip className="h-3.5 w-3.5 text-ascend-muted" />
              <span>{attachedName ? attachedName : 'Attach resume'}</span>
            </button>

            {/* Language selector */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setLangMenuOpen((prev) => !prev)}
                className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium text-[#d4d9f0]"
                aria-expanded={langMenuOpen}
                aria-haspopup="listbox"
              >
                <Globe className="h-3.5 w-3.5 text-sky-300" />
                <span>{currentLang.label}</span>
              </button>

              {langMenuOpen && (
                <div
                  role="listbox"
                  className="glass-panel absolute bottom-full left-0 z-20 mb-2 w-44 rounded-2xl p-1.5"
                >
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <button
                      key={opt.code}
                      type="button"
                      role="option"
                      aria-selected={opt.code === language}
                      onClick={() => {
                        onLanguageChange(opt.code);
                        setLangMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[13px] transition-colors ${
                        opt.code === language
                          ? 'bg-violet-500/25 text-white'
                          : 'text-[#c8cde3] hover:bg-white/[0.08] hover:text-white'
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span className="text-[11px] text-ascend-muted">{opt.nativeLabel}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {query.trim().length > 0 && (
              <button
                type="submit"
                aria-label="Send message"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-violet-400/40 bg-violet-500/25 text-white transition hover:bg-violet-500/40"
              >
                <Send className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => onStartPrompt(query.trim(), true)}
              aria-label="Talk to Ascend"
              title="Talk to Ascend"
              className="voice-orb-btn inline-flex h-10 w-10 items-center justify-center rounded-full text-white"
            >
              <AudioLines className="h-5 w-5" />
            </button>
          </div>
        </div>
      </form>

      {/* Feature cards (Interview, Skills, Roadmap) */}
      <div className="mt-5 grid w-full grid-cols-1 gap-4 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => onNavigate('interview')}
          className="glass-card flex flex-col items-start rounded-[20px] p-5 text-left"
        >
          <h3 className="text-[16px] font-semibold text-white">Mock Interview</h3>
          <p className="mt-2 text-[13px] leading-relaxed text-[#a8b0cf]">
            Practise questions for your course and target role.
          </p>
          <span className="mt-5 text-[13px] font-medium text-sky-300">Start interview</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('skills')}
          className="glass-card flex flex-col items-start rounded-[20px] p-5 text-left"
        >
          <h3 className="text-[16px] font-semibold text-white">Skill Quest</h3>
          <p className="mt-2 text-[13px] leading-relaxed text-[#a8b0cf]">
            Learn, take the exam and unlock the next level.
          </p>
          <span className="mt-5 text-[13px] font-medium text-sky-300">Continue level 3</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('roadmap')}
          className="glass-card flex flex-col items-start rounded-[20px] p-5 text-left"
        >
          <h3 className="text-[16px] font-semibold text-white">Career Roadmap</h3>
          <p className="mt-2 text-[13px] leading-relaxed text-[#a8b0cf]">
            See your milestones and what to improve next.
          </p>
          <span className="mt-5 text-[13px] font-medium text-sky-300">View roadmap</span>
        </button>
      </div>
    </div>
  );
};
