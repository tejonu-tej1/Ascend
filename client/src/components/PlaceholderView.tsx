import React from 'react';
import { Construction, ArrowRight } from 'lucide-react';
import { NavRoute } from '../types';

interface PlaceholderViewProps {
  title: string;
  stageLabel: string;
  description: string;
  bullets: string[];
  onOpenVoice: () => void;
  onNavigate?: (route: NavRoute) => void;
}

export const PlaceholderView: React.FC<PlaceholderViewProps> = ({
  title,
  stageLabel,
  description,
  bullets,
  onOpenVoice,
}) => {
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-1 flex-col justify-center py-6">
      <div className="glass-panel rounded-[24px] p-7">
        <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/30 bg-violet-500/15 px-3 py-1 text-[11.5px] font-medium text-violet-200">
          <Construction className="h-3.5 w-3.5" />
          <span>{stageLabel} · Planned module</span>
        </div>

        <h1 className="mt-4 text-[26px] font-bold tracking-[-0.02em] text-white">{title}</h1>
        <p className="mt-2 text-[14.5px] leading-relaxed text-[#b2b9d6]">{description}</p>

        <ul className="mt-5 space-y-2.5 text-[13.5px] text-[#d4d9f0]">
          {bullets.map((item) => (
            <li key={item} className="flex items-start gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-300" />
              <span>{item}</span>
            </li>
          ))}
        </ul>

        <div className="mt-7 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onOpenVoice}
            className="voice-orb-btn inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-[13.5px] font-semibold text-white"
          >
            <span>Try Voice Mentor now</span>
            <ArrowRight className="h-4 w-4" />
          </button>
          <span className="text-[12px] text-ascend-dim">
            No fabricated results are shown until this module is implemented.
          </span>
        </div>
      </div>
    </div>
  );
};
