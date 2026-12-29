import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Award,
  BookOpen,
  CheckCircle2,
  Flame,
  Lock,
  RotateCcw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { AuthUser } from '../types';

interface MCQItem {
  id: string;
  topic: string;
  question: string;
  options: string[];
}

interface SkillLevelClient {
  level: number;
  title: string;
  lessonSummary: string;
  keyPoints: string[];
  practicePrompt: string;
  openRubricQuestion: string;
  projectIdea: string;
  resourceLabel: string;
  resourceUrl: string;
  questions: MCQItem[];
}

interface SkillTrackClient {
  id: string;
  name: string;
  description: string;
  levels: SkillLevelClient[];
}

interface ExamResult {
  scorePercent: number;
  passed: boolean;
  correctCount: number;
  totalQuestions: number;
  weakTopics: string[];
  revisionNotes: { topic: string; note: string }[];
  openAnswerScore?: number;
  openAnswerFeedback?: string;
  xpAwarded: number;
}

interface DashboardMini {
  totalXp: number;
  streakDays: number;
  badges: string[];
  skills: {
    skillId: string;
    unlockedLevel: number;
    bestPercent: number;
    weakTopics: string[];
  }[];
}

interface SkillQuestViewProps {
  user: AuthUser | null;
  onProgressChanged: () => void;
}

export const SkillQuestView: React.FC<SkillQuestViewProps> = ({
  user,
  onProgressChanged,
}) => {
  const [tracks, setTracks] = useState<SkillTrackClient[]>([]);
  const [dashboard, setDashboard] = useState<DashboardMini | null>(null);
  const [selectedTrackId, setSelectedTrackId] = useState<string>('python');
  const [activeLevel, setActiveLevel] = useState<SkillLevelClient | null>(null);
  const [step, setStep] = useState<'map' | 'lesson' | 'practice' | 'exam' | 'result'>('map');
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [openAnswer, setOpenAnswer] = useState('');
  const [examQuestions, setExamQuestions] = useState<MCQItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ExamResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [cRes, dRes] = await Promise.all([
        fetch('/api/skills/catalog'),
        fetch('/api/dashboard'),
      ]);
      if (cRes.ok) {
        const cData = (await cRes.json()) as { tracks: SkillTrackClient[] };
        setTracks(cData.tracks || []);
      }
      if (dRes.ok) {
        const dData = (await dRes.json()) as { dashboard: DashboardMini };
        setDashboard(dData.dashboard);
      }
    } catch {
      setError('Could not load Skill Quest catalog. Make sure the backend server is running.');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, user]);

  const currentTrack = tracks.find((t) => t.id === selectedTrackId) ?? tracks[0];
  const currentSkillState = dashboard?.skills.find((s) => s.skillId === currentTrack?.id);

  const startLevel = (lvl: SkillLevelClient, targetStep: 'lesson' | 'exam' = 'lesson') => {
    setActiveLevel(lvl);
    setAnswers({});
    setOpenAnswer('');
    setResult(null);
    setError(null);
    // Shuffle order for a fresh exam experience
    setExamQuestions([...lvl.questions].sort(() => Math.random() - 0.5));
    setStep(targetStep);
  };

  const handleSubmitExam = async () => {
    if (!currentTrack || !activeLevel) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/skills/exam/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillId: currentTrack.id,
          level: activeLevel.level,
          answers,
          openAnswer,
        }),
      });
      const data = (await res.json()) as { result?: ExamResult; error?: string };
      if (!res.ok || !data.result) {
        throw new Error(data.error || 'Could not grade exam.');
      }
      setResult(data.result);
      setStep('result');
      await loadData();
      onProgressChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Exam submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[880px] flex-1 flex-col gap-5 py-3">
      {/* Header with XP, Streak & Badges */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-bold text-white">Skill Quest</h1>
          <p className="text-[13.5px] text-ascend-muted">
            Lesson → Practice → Exam (70% to unlock next level). MCQs graded deterministically in code.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] text-amber-200">
            <Sparkles className="h-3.5 w-3.5" />
            <span>{dashboard?.totalXp ?? 0} XP</span>
          </div>
          <div className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] text-orange-200">
            <Flame className="h-3.5 w-3.5" />
            <span>{dashboard?.streakDays ?? 0}-day streak</span>
          </div>
          {dashboard && dashboard.badges.length > 0 && (
            <div className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] text-sky-200">
              <Award className="h-3.5 w-3.5" />
              <span>{dashboard.badges.length} badges</span>
            </div>
          )}
        </div>
      </div>

      {!user && (
        <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 px-4 py-2.5 text-[12.5px] text-amber-100">
          Sign in to permanently save your XP, streaks, unlocked levels, and exam results.
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-400/30 bg-rose-500/10 p-3.5 text-[13px] text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Track selector */}
      {step === 'map' && (
        <>
          <div className="flex flex-wrap gap-2">
            {tracks.map((track) => (
              <button
                key={track.id}
                type="button"
                onClick={() => setSelectedTrackId(track.id)}
                className={`rounded-full px-4 py-2 text-[13.5px] font-medium transition ${
                  selectedTrackId === track.id
                    ? 'nav-item-active text-white'
                    : 'glass-pill text-ascend-muted hover:text-white'
                }`}
              >
                {track.name}
              </button>
            ))}
          </div>

          {currentTrack && (
            <div className="glass-panel rounded-[24px] p-6">
              <h2 className="text-[19px] font-bold text-white">{currentTrack.name} Track</h2>
              <p className="mt-1 text-[13.5px] text-ascend-muted">{currentTrack.description}</p>

              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                {currentTrack.levels.map((lvl) => {
                  const unlocked = (currentSkillState?.unlockedLevel ?? 1) >= lvl.level;
                  const passed =
                    (currentSkillState?.unlockedLevel ?? 1) > lvl.level ||
                    (currentSkillState?.bestPercent ?? 0) >= 70 &&
                      currentTrack.levels.length === lvl.level;
                  return (
                    <div
                      key={lvl.level}
                      className={`rounded-2xl border p-5 ${
                        unlocked
                          ? 'border-violet-400/30 bg-white/[0.045]'
                          : 'border-white/[0.08] bg-white/[0.02] opacity-65'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11.5px] font-semibold uppercase tracking-wider text-sky-300">
                          Level {lvl.level}
                        </span>
                        {passed ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        ) : !unlocked ? (
                          <Lock className="h-4 w-4 text-ascend-dim" />
                        ) : (
                          <Trophy className="h-4 w-4 text-violet-300" />
                        )}
                      </div>
                      <h3 className="mt-2 text-[16.5px] font-semibold text-white">{lvl.title}</h3>
                      <p className="mt-1.5 text-[13px] text-[#b4bdd8]">{lvl.lessonSummary}</p>
                      <button
                        type="button"
                        disabled={!unlocked}
                        onClick={() => startLevel(lvl, 'lesson')}
                        className="voice-orb-btn mt-4 rounded-full px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-40"
                      >
                        {passed ? 'Review / Retake' : unlocked ? 'Start level' : 'Locked'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {dashboard && dashboard.badges.length > 0 && (
            <div className="glass-panel rounded-[22px] p-5">
              <h3 className="text-[15px] font-semibold text-white">Earned Badges</h3>
              <div className="mt-3 flex flex-wrap gap-2">
                {dashboard.badges.map((b) => (
                  <span
                    key={b}
                    className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/30 bg-violet-500/15 px-3 py-1 text-[12px] font-medium text-violet-200"
                  >
                    <Award className="h-3.5 w-3.5" />
                    <span>{b}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Lesson View */}
      {step === 'lesson' && activeLevel && (
        <div className="glass-panel rounded-[24px] p-6">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-sky-300">
              <BookOpen className="h-4 w-4" />
              Lesson · Level {activeLevel.level}
            </span>
            <button
              type="button"
              onClick={() => setStep('map')}
              className="text-[12.5px] text-ascend-muted hover:text-white"
            >
              Back to map
            </button>
          </div>
          <h2 className="mt-2 text-[22px] font-bold text-white">{activeLevel.title}</h2>
          <p className="mt-3 text-[14.5px] leading-relaxed text-[#d7dcf2]">
            {activeLevel.lessonSummary}
          </p>
          <ul className="mt-4 space-y-2 text-[13.5px] text-[#c5cce6]">
            {activeLevel.keyPoints.map((pt) => (
              <li key={pt} className="flex items-start gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-violet-300" />
                <span>{pt}</span>
              </li>
            ))}
          </ul>

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setStep('practice')}
              className="voice-orb-btn rounded-full px-5 py-2 text-[13.5px] font-semibold text-white"
            >
              Go to Practice
            </button>
            <button
              type="button"
              onClick={() => setStep('exam')}
              className="glass-pill rounded-full px-5 py-2 text-[13.5px] text-[#dce0f5]"
            >
              Skip to Exam
            </button>
          </div>
        </div>
      )}

      {/* Practice View */}
      {step === 'practice' && activeLevel && (
        <div className="glass-panel rounded-[24px] p-6">
          <p className="text-[12px] font-semibold uppercase tracking-wider text-sky-300">
            Practice Task · Level {activeLevel.level}
          </p>
          <h2 className="mt-2 text-[20px] font-bold text-white">{activeLevel.practicePrompt}</h2>
          <p className="mt-2 text-[13.5px] text-ascend-muted">
            Mini project idea for your portfolio: <span className="text-[#e5e8f8]">{activeLevel.projectIdea}</span>
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setStep('exam')}
              className="voice-orb-btn rounded-full px-5 py-2 text-[13.5px] font-semibold text-white"
            >
              Take the Exam (70% to pass)
            </button>
            <button
              type="button"
              onClick={() => setStep('lesson')}
              className="glass-pill rounded-full px-4 py-2 text-[13.5px] text-ascend-muted"
            >
              Back to Lesson
            </button>
          </div>
        </div>
      )}

      {/* Exam View */}
      {step === 'exam' && activeLevel && (
        <div className="glass-panel space-y-5 rounded-[24px] p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-wider text-sky-300">
                Exam · Pass mark 70%
              </p>
              <h2 className="mt-1 text-[20px] font-bold text-white">{activeLevel.title}</h2>
            </div>
            <button
              type="button"
              onClick={() => setStep('map')}
              className="text-[12.5px] text-ascend-muted hover:text-white"
            >
              Exit
            </button>
          </div>

          {examQuestions.map((q, qi) => (
            <div
              key={q.id}
              className="rounded-2xl border border-white/[0.09] bg-white/[0.03] p-4"
            >
              <p className="text-[11px] font-medium uppercase tracking-wider text-violet-300">
                {q.topic}
              </p>
              <p className="mt-1 text-[14.5px] font-medium text-white">
                {qi + 1}. {q.question}
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {q.options.map((opt, idx) => {
                  const chosen = answers[q.id] === idx;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: idx }))}
                      className={`rounded-xl border px-3.5 py-2.5 text-left text-[13.5px] transition ${
                        chosen
                          ? 'border-sky-400/60 bg-sky-500/20 text-white'
                          : 'border-white/10 bg-white/[0.03] text-[#c8cde3] hover:border-violet-400/35'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Optional open answer graded against fixed rubric */}
          <div className="rounded-2xl border border-white/[0.09] bg-white/[0.03] p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-sky-300">
              Optional Open Answer (Rubric-graded)
            </p>
            <p className="mt-1 text-[14px] text-white">{activeLevel.openRubricQuestion}</p>
            <textarea
              rows={3}
              value={openAnswer}
              onChange={(e) => setOpenAnswer(e.target.value)}
              placeholder="Write a concise explanation (optional)…"
              className="mt-2.5 w-full rounded-xl border border-white/12 bg-[#121329]/80 px-3 py-2 text-[13.5px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
            />
          </div>

          <button
            type="button"
            disabled={
              submitting || Object.keys(answers).length < examQuestions.length
            }
            onClick={() => void handleSubmitExam()}
            className="voice-orb-btn rounded-full px-6 py-2.5 text-[14px] font-semibold text-white disabled:opacity-45"
          >
            {submitting ? 'Grading…' : 'Submit Exam'}
          </button>
        </div>
      )}

      {/* Result View */}
      {step === 'result' && activeLevel && result && (
        <div className="glass-panel rounded-[24px] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p
                className={`text-[12px] font-semibold uppercase tracking-wider ${
                  result.passed ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {result.passed ? 'Passed — Next Level Unlocked' : 'Below 70% — Revision Needed'}
              </p>
              <h2 className="mt-1 text-[28px] font-bold text-white">
                {result.scorePercent}% ({result.correctCount}/{result.totalQuestions})
              </h2>
            </div>
            <span className="rounded-full border border-violet-400/30 bg-violet-500/20 px-4 py-1.5 text-[13.5px] font-semibold text-violet-200">
              +{result.xpAwarded} XP
            </span>
          </div>

          {!result.passed && result.revisionNotes.length > 0 && (
            <div className="mt-5 rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4">
              <h3 className="text-[14.5px] font-semibold text-amber-200">
                Weak topics & short revision
              </h3>
              <ul className="mt-2.5 space-y-2 text-[13.5px] text-[#f3ead8]">
                {result.revisionNotes.map((item) => (
                  <li key={item.topic}>
                    <span className="font-semibold text-amber-300">{item.topic}: </span>
                    {item.note}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {result.openAnswerScore !== undefined && (
            <div className="mt-4 rounded-2xl border border-sky-400/25 bg-sky-500/10 p-4 text-[13.5px]">
              <p className="font-semibold text-sky-200">
                Open Answer Rubric Score: {result.openAnswerScore}/10
              </p>
              <p className="mt-1 text-[#dce0f5]">{result.openAnswerFeedback}</p>
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            {!result.passed && (
              <button
                type="button"
                onClick={() => startLevel(activeLevel, 'exam')}
                className="voice-orb-btn inline-flex items-center gap-2 rounded-full px-5 py-2 text-[13.5px] font-semibold text-white"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Retake fresh exam</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setStep('map')}
              className="glass-pill rounded-full px-5 py-2 text-[13.5px] text-white"
            >
              Back to Skill Map
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
