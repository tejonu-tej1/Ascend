import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Mic,
  Play,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import {
  AuthUser,
  InterviewQAPair,
  InterviewReport,
  LANGUAGE_OPTIONS,
  StudentProfile,
  SupportedLanguage,
} from '../types';

interface MockInterviewViewProps {
  user: AuthUser | null;
  language: SupportedLanguage;
  onViewReports: () => void;
}

export const MockInterviewView: React.FC<MockInterviewViewProps> = ({
  user,
  language,
  onViewReports,
}) => {
  const [phase, setPhase] = useState<'setup' | 'active' | 'evaluating' | 'report'>('setup');
  const [course, setCourse] = useState('');
  const [targetRole, setTargetRole] = useState('');
  const [difficulty, setDifficulty] = useState<'beginner' | 'intermediate' | 'advanced'>(
    'intermediate'
  );
  const [totalQuestions, setTotalQuestions] = useState(4);

  const [currentQuestion, setCurrentQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [history, setHistory] = useState<InterviewQAPair[]>([]);
  const [loadingQuestion, setLoadingQuestion] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<InterviewReport | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  // Prefill from student profile when signed in
  useEffect(() => {
    if (!user) return;
    fetch('/api/profile')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { profile?: StudentProfile } | null) => {
        if (!data?.profile) return;
        if (data.profile.course) setCourse((prev) => prev || data.profile!.course);
        if (data.profile.goal) setTargetRole((prev) => prev || data.profile!.goal);
      })
      .catch(() => {});
  }, [user]);

  const fetchNextQuestion = async (existingHistory: InterviewQAPair[]) => {
    setLoadingQuestion(true);
    setError(null);
    try {
      const res = await fetch('/api/interview/question', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          course,
          targetRole,
          difficulty,
          questionIndex: existingHistory.length,
          totalQuestions,
          history: existingHistory,
          language,
        }),
      });
      const data = (await res.json()) as { question?: string; error?: string };
      if (!res.ok || !data.question) {
        throw new Error(data.error || 'Could not generate interview question.');
      }
      setCurrentQuestion(data.question);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch question.');
    } finally {
      setLoadingQuestion(false);
    }
  };

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetRole.trim()) return;
    setHistory([]);
    setReport(null);
    setAnswer('');
    setPhase('active');
    await fetchNextQuestion([]);
  };

  const handleSubmitAnswer = async () => {
    const trimmed = answer.trim();
    if (!trimmed || !currentQuestion) return;

    const updatedHistory = [...history, { question: currentQuestion, answer: trimmed }];
    setHistory(updatedHistory);
    setAnswer('');

    if (updatedHistory.length >= totalQuestions) {
      setPhase('evaluating');
      setError(null);
      try {
        const res = await fetch('/api/interview/report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            course,
            targetRole,
            transcript: updatedHistory,
          }),
        });
        const data = (await res.json()) as {
          report?: InterviewReport;
          saved?: boolean;
          error?: string;
        };
        if (!res.ok || !data.report) {
          throw new Error(data.error || 'Could not evaluate interview.');
        }
        setReport(data.report);
        setSavedNotice(Boolean(data.saved));
        setPhase('report');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Evaluation failed.');
        setPhase('active');
      }
    } else {
      await fetchNextQuestion(updatedHistory);
    }
  };

  const handleVoiceInput = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        onend: (() => void) | null;
        onerror: (() => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        onend: (() => void) | null;
        onerror: (() => void) | null;
        start: () => void;
      };
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setError('Speech recognition is unavailable in this browser. Type your answer below.');
      return;
    }

    const langOpt = LANGUAGE_OPTIONS.find((l) => l.code === language) ?? LANGUAGE_OPTIONS[0];
    const rec = new Ctor();
    rec.lang = langOpt.speechCode;
    rec.interimResults = false;
    setListening(true);

    rec.onresult = (ev) => {
      const text = ev.results[0]?.[0]?.transcript || '';
      if (text) setAnswer((prev) => (prev ? `${prev} ${text}` : text));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  if (phase === 'setup') {
    return (
      <div className="mx-auto flex w-full max-w-[740px] flex-1 flex-col justify-center py-4">
        <div className="glass-panel rounded-[26px] p-7">
          <h1 className="text-[26px] font-bold text-white">Mock Interview</h1>
          <p className="mt-1.5 text-[14px] text-ascend-muted">
            Adaptive questions tailored to your course and target role, followed by a rubric-based
            report with direct evidence from your answers.
          </p>

          <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-400/20 bg-emerald-500/10 px-3.5 py-2.5 text-[12.5px] text-emerald-200">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              Fair evaluation: scores are based only on answer content — never confidence or
              personality from voice.
            </span>
          </div>

          <form onSubmit={handleStart} className="mt-6 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[12.5px] text-[#c8cde3]">Course / Degree</label>
                <input
                  type="text"
                  value={course}
                  onChange={(e) => setCourse(e.target.value)}
                  placeholder="e.g. B.Tech CSE"
                  className="w-full rounded-xl border border-white/12 bg-white/[0.045] px-3.5 py-2.5 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[12.5px] text-[#c8cde3]">Target role *</label>
                <input
                  type="text"
                  required
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value)}
                  placeholder="e.g. Software Engineer Intern"
                  className="w-full rounded-xl border border-white/12 bg-white/[0.045] px-3.5 py-2.5 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[12.5px] text-[#c8cde3]">Difficulty</label>
                <select
                  value={difficulty}
                  onChange={(e) =>
                    setDifficulty(e.target.value as 'beginner' | 'intermediate' | 'advanced')
                  }
                  className="w-full rounded-xl border border-white/12 bg-[#14152b] px-3.5 py-2.5 text-[14px] text-white focus:border-violet-400/60 focus:outline-none"
                >
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[12.5px] text-[#c8cde3]">Questions</label>
                <select
                  value={totalQuestions}
                  onChange={(e) => setTotalQuestions(Number(e.target.value))}
                  className="w-full rounded-xl border border-white/12 bg-[#14152b] px-3.5 py-2.5 text-[14px] text-white focus:border-violet-400/60 focus:outline-none"
                >
                  <option value={3}>3 questions (quick)</option>
                  <option value={4}>4 questions (standard)</option>
                  <option value={5}>5 questions (deep)</option>
                </select>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-[13px] text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              className="voice-orb-btn inline-flex items-center gap-2 rounded-full px-6 py-2.5 text-[14px] font-semibold text-white"
            >
              <Play className="h-4 w-4" />
              <span>Start interview</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (phase === 'evaluating') {
    return (
      <div className="mx-auto flex w-full max-w-[680px] flex-1 flex-col items-center justify-center py-8">
        <div className="glass-panel flex flex-col items-center rounded-[26px] p-10 text-center">
          <Loader2 className="h-9 w-9 animate-spin text-sky-300" />
          <h2 className="mt-4 text-[20px] font-semibold text-white">
            Scoring your answers against the rubric…
          </h2>
          <p className="mt-2 max-w-[400px] text-[13.5px] text-ascend-muted">
            Checking relevance, clarity, structure, technical accuracy, and communication using
            direct evidence from your responses.
          </p>
        </div>
      </div>
    );
  }

  if (phase === 'report' && report) {
    return (
      <div className="mx-auto flex w-full max-w-[860px] flex-1 flex-col gap-5 py-3">
        <div className="glass-panel rounded-[24px] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-[12px] font-medium uppercase tracking-wider text-sky-300">
                Mock Interview Report · {report.targetRole}
              </p>
              <h1 className="mt-1 text-[26px] font-bold text-white">
                Overall score: {report.overallScore}/100
              </h1>
              <p className="mt-2 max-w-[580px] text-[14px] leading-relaxed text-[#cfd4eb]">
                {report.summary}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setPhase('setup');
                  setHistory([]);
                  setReport(null);
                }}
                className="glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>New interview</span>
              </button>
              <button
                type="button"
                onClick={onViewReports}
                className="voice-orb-btn inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold text-white"
              >
                <span>All reports</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {savedNotice && (
            <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3 py-1 text-[12px] text-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Saved to Reports & Memory</span>
            </div>
          )}

          <p className="mt-3 text-[12px] text-ascend-dim">
            Evaluated on written answer content only. Voice confidence and personality are not
            scored.
          </p>
        </div>

        {/* 5 Rubric Criteria */}
        <div className="grid grid-cols-1 gap-4">
          {report.criteria.map((c) => (
            <div key={c.name} className="glass-panel rounded-[22px] p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[16px] font-semibold text-white">{c.name}</h2>
                <span className="text-[15px] font-bold text-sky-300">{c.score}/10</span>
              </div>
              <div className="mt-2 h-[6px] w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${c.score * 10}%`,
                    background: 'linear-gradient(90deg, #8b5cf6 0%, #38bdf8 100%)',
                  }}
                />
              </div>
              <div className="mt-3.5 space-y-2 text-[13.5px] leading-relaxed">
                <p className="text-[#dce0f5]">
                  <span className="font-semibold text-violet-300">Evidence: </span>
                  {c.evidence}
                </p>
                <p className="text-[#c5cce6]">
                  <span className="font-semibold text-amber-300">What to improve: </span>
                  {c.whatToImprove}
                </p>
                <p className="text-[#c5cce6]">
                  <span className="font-semibold text-emerald-300">How to improve: </span>
                  {c.howToImprove}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Practise Next */}
        <div className="glass-panel rounded-[22px] p-5">
          <h2 className="text-[16px] font-semibold text-white">What to practise next</h2>
          <ul className="mt-2.5 space-y-2 text-[13.5px] text-[#d4d9f0]">
            {report.practiseNext.map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-300" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  // Active interview
  return (
    <div className="mx-auto flex w-full max-w-[780px] flex-1 flex-col gap-4 py-3">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[12px] font-medium uppercase tracking-wider text-sky-300">
            Question {Math.min(history.length + 1, totalQuestions)} of {totalQuestions}
          </p>
          <h1 className="text-[20px] font-bold text-white">{targetRole}</h1>
        </div>
        <button
          type="button"
          onClick={() => setPhase('setup')}
          className="glass-pill rounded-full px-3.5 py-1.5 text-[12px] text-ascend-muted hover:text-white"
        >
          End session
        </button>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${(history.length / totalQuestions) * 100}%`,
            background: 'linear-gradient(90deg, #8b5cf6 0%, #38bdf8 100%)',
          }}
        />
      </div>

      <div className="glass-panel rounded-[24px] p-6">
        <p className="text-[12px] text-ascend-muted">Interviewer</p>
        {loadingQuestion ? (
          <div className="mt-3 flex items-center gap-2 text-sky-300">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Preparing adaptive question…</span>
          </div>
        ) : (
          <p className="mt-2 text-[17.5px] font-medium leading-relaxed text-white">
            {currentQuestion}
          </p>
        )}
      </div>

      <div className="glass-panel flex flex-col gap-3 rounded-[24px] p-5">
        <textarea
          rows={5}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder="Type or speak your answer clearly. Mention examples where relevant…"
          className="w-full resize-none bg-transparent text-[14.5px] leading-relaxed text-white placeholder-[#7d84a6] focus:outline-none"
        />

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-[12.5px] text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3">
          <button
            type="button"
            onClick={handleVoiceInput}
            className={`glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] ${
              listening ? 'border-cyan-400/50 text-cyan-200' : 'text-[#dce0f5]'
            }`}
          >
            <Mic className="h-4 w-4" />
            <span>{listening ? 'Listening…' : 'Dictate answer'}</span>
          </button>

          <button
            type="button"
            disabled={!answer.trim() || loadingQuestion}
            onClick={() => void handleSubmitAnswer()}
            className="voice-orb-btn inline-flex items-center gap-2 rounded-full px-5 py-2 text-[13.5px] font-semibold text-white disabled:opacity-45"
          >
            <span>
              {history.length + 1 >= totalQuestions ? 'Finish & get report' : 'Next question'}
            </span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
