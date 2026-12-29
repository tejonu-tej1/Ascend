import React, { useEffect, useState } from 'react';
import { AuthUser, NavRoute } from '../types';

interface RightPanelProps {
  user: AuthUser | null;
  refreshToken: number;
  onNavigate: (route: NavRoute) => void;
}

interface DashboardData {
  hasRealData: boolean;
  skills: { name: string; bestPercent: number; currentLevel: number }[];
  totalXp: number;
  streakDays: number;
  nextBestStep: { action: string; reason: string; targetRoute: 'skills' | 'interview' };
  lastInterview: {
    targetRole: string;
    overallScore: number;
    practiseNext: string[];
  } | null;
}

const SAMPLE_SKILLS = [
  { name: 'Python', bestPercent: 72, currentLevel: 3 },
  { name: 'SQL', bestPercent: 55, currentLevel: 3 },
  { name: 'Communication', bestPercent: 64, currentLevel: 2 },
];

export const RightPanel: React.FC<RightPanelProps> = ({
  user,
  refreshToken,
  onNavigate,
}) => {
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);

  useEffect(() => {
    if (!user) {
      setDashboard(null);
      return;
    }
    fetch('/api/dashboard')
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { dashboard?: DashboardData } | null) => {
        if (json?.dashboard) setDashboard(json.dashboard);
      })
      .catch(() => {});
  }, [user, refreshToken]);

  const hasReal = Boolean(dashboard?.hasRealData);
  const skillsToShow = hasReal && dashboard ? dashboard.skills : SAMPLE_SKILLS;

  return (
    <aside
      className="flex w-full flex-col gap-4 xl:w-[272px] xl:shrink-0"
      aria-label="Progress and next steps"
    >
      {/* Your progress */}
      <section className="glass-panel rounded-[22px] p-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-semibold text-white">Your progress</h2>
            <p className="mt-0.5 text-[12px] text-ascend-muted">
              {hasReal ? 'Live exam results' : 'Sample data'}
            </p>
          </div>
          {!hasReal && (
            <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 text-[10px] font-medium text-amber-200">
              Demo
            </span>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-3.5">
          {skillsToShow.map((skill) => (
            <div key={skill.name}>
              <div className="mb-1.5 flex items-center justify-between text-[13px]">
                <span className="text-[#dce0f5]">{skill.name}</span>
                <span className="font-medium text-[#b5bcda]">{skill.bestPercent}%</span>
              </div>
              <div className="h-[6px] w-full overflow-hidden rounded-full bg-white/[0.1]">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${skill.bestPercent}%`,
                    background: 'linear-gradient(90deg, #8b5cf6 0%, #38bdf8 100%)',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Next best step */}
      <section
        onClick={() => onNavigate(hasReal && dashboard ? dashboard.nextBestStep.targetRoute : 'skills')}
        className="glass-card cursor-pointer rounded-[22px] p-5"
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            onNavigate(hasReal && dashboard ? dashboard.nextBestStep.targetRoute : 'skills');
          }
        }}
      >
        <h2 className="text-[15.5px] font-semibold text-white">Next best step</h2>
        <p className="mt-2 text-[13px] leading-relaxed text-[#b2b9d6]">
          {hasReal && dashboard
            ? dashboard.nextBestStep.action
            : 'Revise SQL joins, then retake the level 3 exam. You need 70% to pass.'}
        </p>
      </section>

      {/* Last interview */}
      <section
        onClick={() => onNavigate('reports')}
        className="glass-card cursor-pointer rounded-[22px] p-5"
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') onNavigate('reports');
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15.5px] font-semibold text-white">Last interview</h2>
          {!dashboard?.lastInterview && <span className="text-[10px] text-ascend-dim">Sample</span>}
        </div>
        {dashboard?.lastInterview ? (
          <ul className="mt-2 space-y-1 text-[13px] leading-relaxed text-[#b2b9d6]">
            <li>Role: {dashboard.lastInterview.targetRole}</li>
            <li>Score: {dashboard.lastInterview.overallScore}/100</li>
            <li>Next: {dashboard.lastInterview.practiseNext[0] || 'Review report'}</li>
          </ul>
        ) : (
          <ul className="mt-2 space-y-1 text-[13px] leading-relaxed text-[#b2b9d6]">
            <li>Strong: clear answers</li>
            <li>Improve: give a project example</li>
            <li>Practise: STAR method</li>
          </ul>
        )}
      </section>

      {/* Streak */}
      <section className="glass-panel rounded-[22px] p-5">
        <h2 className="text-[15.5px] font-semibold text-white">
          {hasReal && dashboard ? `${dashboard.streakDays}-day streak` : '5-day streak'}
        </h2>
        <p className="mt-1.5 text-[13px] text-[#b2b9d6]">
          {hasReal && dashboard
            ? `${dashboard.totalXp} XP earned`
            : '240 XP earned this week'}
        </p>
        {!hasReal && (
          <p className="mt-1 text-[11px] text-ascend-dim">Sample data until real exams are taken</p>
        )}
      </section>
    </aside>
  );
};
