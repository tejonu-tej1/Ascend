import React, { useEffect, useState } from 'react';
import { CheckCircle2, Compass, ExternalLink, Lock, Sparkles } from 'lucide-react';
import { AuthUser, NavRoute } from '../types';

interface Milestone {
  id: string;
  skillId: string;
  skillName: string;
  level: number;
  title: string;
  status: 'completed' | 'active' | 'locked';
  projectIdea: string;
  resourceLabel: string;
  resourceUrl: string;
  weakTopics: string[];
}

interface RoadmapPayload {
  hasRealData: boolean;
  nextBestStep: {
    action: string;
    reason: string;
    targetRoute: 'skills' | 'interview';
  };
  milestones: Milestone[];
}

interface RoadmapViewProps {
  user: AuthUser | null;
  refreshToken: number;
  onNavigate: (route: NavRoute) => void;
}

export const RoadmapView: React.FC<RoadmapViewProps> = ({
  user,
  refreshToken,
  onNavigate,
}) => {
  const [data, setData] = useState<RoadmapPayload | null>(null);

  useEffect(() => {
    fetch('/api/roadmap')
      .then((r) => (r.ok ? r.json() : null))
      .then((json: RoadmapPayload | null) => {
        if (json) setData(json);
      })
      .catch(() => {});
  }, [user, refreshToken]);

  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-1 flex-col gap-5 py-3">
      <div>
        <h1 className="text-[24px] font-bold text-white">Career Roadmap</h1>
        <p className="text-[13.5px] text-ascend-muted">
          Milestones, projects, and resources updated automatically after each exam and mock interview.
        </p>
      </div>

      {data && (
        <>
          {/* Recommended Next Best Step */}
          <div className="glass-panel rounded-[24px] border border-violet-400/30 p-6">
            <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-sky-300">
              <Compass className="h-4 w-4" />
              <span>Recommended Next Action</span>
            </div>
            <h2 className="mt-2 text-[19px] font-bold text-white">{data.nextBestStep.action}</h2>
            <p className="mt-1.5 text-[13.5px] text-[#c5cce6]">
              <span className="font-semibold text-violet-300">Why: </span>
              {data.nextBestStep.reason}
            </p>
            <button
              type="button"
              onClick={() => onNavigate(data.nextBestStep.targetRoute)}
              className="voice-orb-btn mt-4 rounded-full px-5 py-2 text-[13px] font-semibold text-white"
            >
              Go to {data.nextBestStep.targetRoute === 'skills' ? 'Skill Quest' : 'Mock Interview'}
            </button>
          </div>

          {/* Milestones */}
          <div className="space-y-3">
            {data.milestones.map((m) => (
              <div
                key={m.id}
                className={`glass-panel rounded-[20px] p-5 ${
                  m.status === 'locked' ? 'opacity-65' : ''
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {m.status === 'completed' ? (
                      <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                    ) : m.status === 'active' ? (
                      <Sparkles className="h-5 w-5 text-sky-300" />
                    ) : (
                      <Lock className="h-5 w-5 text-ascend-dim" />
                    )}
                    <div>
                      <p className="text-[11.5px] font-medium uppercase tracking-wider text-violet-300">
                        {m.skillName} · Level {m.level}
                      </p>
                      <h3 className="text-[16px] font-semibold text-white">{m.title}</h3>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-3 py-0.5 text-[11px] font-medium capitalize ${
                      m.status === 'completed'
                        ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/25'
                        : m.status === 'active'
                          ? 'bg-sky-500/15 text-sky-200 border border-sky-400/25'
                          : 'bg-white/[0.05] text-ascend-dim border border-white/10'
                    }`}
                  >
                    {m.status}
                  </span>
                </div>

                {m.weakTopics.length > 0 && (
                  <p className="mt-2.5 rounded-xl bg-amber-500/10 px-3 py-1.5 text-[12.5px] text-amber-200">
                    Revise weak topics: {m.weakTopics.join(', ')}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#c5cce6]">
                  <span>
                    <span className="font-medium text-white">Project:</span> {m.projectIdea}
                  </span>
                  <a
                    href={m.resourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-sky-300 hover:underline"
                  >
                    <span>{m.resourceLabel}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
