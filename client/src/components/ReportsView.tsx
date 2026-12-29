import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, FileBarChart2, Lock, Play } from 'lucide-react';
import { AuthUser, InterviewReport } from '../types';

interface ReportsViewProps {
  user: AuthUser | null;
  onRequestSignIn: () => void;
  onStartInterview: () => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  user,
  onRequestSignIn,
  onStartInterview,
}) => {
  const [reports, setReports] = useState<InterviewReport[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    fetch('/api/reports/interviews')
      .then((r) => (r.ok ? r.json() : { reports: [] }))
      .then((data: { reports?: InterviewReport[] }) => {
        const list = data.reports || [];
        setReports(list);
        if (list.length > 0) setExpandedId(list[0].id);
      })
      .finally(() => setLoading(false));
  }, [user]);

  if (!user) {
    return (
      <div className="mx-auto flex w-full max-w-[680px] flex-1 flex-col justify-center py-8">
        <div className="glass-panel rounded-[26px] p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-violet-400/30 bg-violet-500/15">
            <Lock className="h-6 w-6 text-violet-300" />
          </div>
          <h1 className="mt-4 text-[24px] font-bold text-white">Sign in to view saved reports</h1>
          <p className="mx-auto mt-2 max-w-[460px] text-[14px] text-ascend-muted">
            Your real mock interview evaluations and rubric feedback are stored privately under your
            account.
          </p>
          <button
            type="button"
            onClick={onRequestSignIn}
            className="voice-orb-btn mt-6 rounded-full px-6 py-2.5 text-[14px] font-semibold text-white"
          >
            Sign in or create account
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-1 flex-col gap-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[24px] font-bold text-white">Reports</h1>
          <p className="text-[13.5px] text-ascend-muted">
            Real mock interview reports graded on answer content (never voice confidence).
          </p>
        </div>
        <button
          type="button"
          onClick={onStartInterview}
          className="voice-orb-btn inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-semibold text-white"
        >
          <Play className="h-3.5 w-3.5" />
          <span>New mock interview</span>
        </button>
      </div>

      {loading ? (
        <div className="glass-panel rounded-[22px] p-6 text-center text-[13.5px] text-ascend-muted">
          Loading reports…
        </div>
      ) : reports.length === 0 ? (
        <div className="glass-panel flex flex-col items-center rounded-[24px] p-10 text-center">
          <FileBarChart2 className="h-8 w-8 text-ascend-dim" />
          <h2 className="mt-3 text-[18px] font-semibold text-white">No reports yet</h2>
          <p className="mt-1.5 max-w-[420px] text-[13.5px] text-ascend-muted">
            Complete a real mock interview to see rubric scores, direct evidence, and next practice
            steps. No fabricated data is shown here.
          </p>
        </div>
      ) : (
        reports.map((rep) => {
          const isOpen = expandedId === rep.id;
          return (
            <div key={rep.id} className="glass-panel rounded-[22px] p-5">
              <button
                type="button"
                onClick={() => setExpandedId(isOpen ? null : rep.id)}
                className="flex w-full items-center justify-between gap-3 text-left"
              >
                <div>
                  <h2 className="text-[16.5px] font-semibold text-white">{rep.targetRole}</h2>
                  <p className="mt-0.5 text-[12px] text-ascend-muted">
                    {new Date(rep.createdAt).toLocaleString()} · {rep.transcript.length} questions
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="rounded-full border border-sky-400/30 bg-sky-500/15 px-3 py-1 text-[13.5px] font-bold text-sky-200">
                    {rep.overallScore}/100
                  </span>
                  {isOpen ? (
                    <ChevronUp className="h-4 w-4 text-ascend-muted" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-ascend-muted" />
                  )}
                </div>
              </button>

              {isOpen && (
                <div className="mt-4 space-y-4 border-t border-white/[0.08] pt-4">
                  <p className="text-[13.5px] text-[#cfd4eb]">{rep.summary}</p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {rep.criteria.map((c) => (
                      <div
                        key={c.name}
                        className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5 text-[12.5px]"
                      >
                        <div className="flex items-center justify-between font-semibold text-white">
                          <span>{c.name}</span>
                          <span className="text-sky-300">{c.score}/10</span>
                        </div>
                        <p className="mt-1.5 text-[#c5cce6]">
                          <span className="text-violet-300">Evidence:</span> {c.evidence}
                        </p>
                        <p className="mt-1 text-[#c5cce6]">
                          <span className="text-amber-300">Improve:</span> {c.whatToImprove}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
};
