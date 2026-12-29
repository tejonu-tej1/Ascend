import { getLLMProvider } from '../llm/index.js';
import { ExamAttemptRecord, InterviewReportRecord } from '../db/types.js';
import { findSkillLevel, SKILL_CATALOG } from './catalog.js';

export const PASS_THRESHOLD = 70;

export interface MCQGradeBreakdown {
  questionId: string;
  topic: string;
  correct: boolean;
  selectedIndex: number;
  correctIndex: number;
  revisionNote: string;
}

export interface ExamGradingResult {
  scorePercent: number;
  passed: boolean;
  correctCount: number;
  totalQuestions: number;
  weakTopics: string[];
  revisionNotes: { topic: string; note: string }[];
  breakdown: MCQGradeBreakdown[];
  openAnswerScore?: number; // 0..10
  openAnswerFeedback?: string;
  xpAwarded: number;
}

/**
 * Deterministic MCQ grading in pure code — NEVER delegates MCQ scoring to an LLM.
 */
export function gradeMCQDeterministic(
  skillId: string,
  level: number,
  answers: Record<string, number>
): Omit<ExamGradingResult, 'openAnswerScore' | 'openAnswerFeedback' | 'xpAwarded'> {
  const levelDef = findSkillLevel(skillId, level);
  if (!levelDef) {
    throw new Error(`Unknown skill level: ${skillId} L${level}`);
  }

  let correctCount = 0;
  const breakdown: MCQGradeBreakdown[] = [];
  const weakTopicSet = new Set<string>();
  const revisionMap = new Map<string, string>();

  for (const q of levelDef.questions) {
    const selectedIndex =
      typeof answers[q.id] === 'number' ? answers[q.id] : -1;
    const correct = selectedIndex === q.correctIndex;
    if (correct) {
      correctCount += 1;
    } else {
      weakTopicSet.add(q.topic);
      revisionMap.set(q.topic, q.revisionNote);
    }
    breakdown.push({
      questionId: q.id,
      topic: q.topic,
      correct,
      selectedIndex,
      correctIndex: q.correctIndex,
      revisionNote: q.revisionNote,
    });
  }

  const totalQuestions = levelDef.questions.length;
  const scorePercent =
    totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

  return {
    scorePercent,
    passed: scorePercent >= PASS_THRESHOLD,
    correctCount,
    totalQuestions,
    weakTopics: Array.from(weakTopicSet),
    revisionNotes: Array.from(revisionMap.entries()).map(([topic, note]) => ({
      topic,
      note,
    })),
    breakdown,
  };
}

/** Optional open-answer grading against a fixed 3-part rubric via the active LLM */
export async function gradeOpenAnswerRubric(
  skillId: string,
  level: number,
  answerText: string
): Promise<{ score: number; feedback: string } | null> {
  const trimmed = answerText.trim();
  if (!trimmed) return null;

  const provider = getLLMProvider();
  if (!provider.isConfigured()) {
    return null;
  }

  const levelDef = findSkillLevel(skillId, level);
  if (!levelDef) return null;

  const systemPrompt = [
    'Grade a student’s short open answer against a fixed rubric: Accuracy (0-4), Clarity (0-3), Completeness (0-3).',
    'Total score is 0 to 10.',
    'Respond STRICT JSON ONLY: {"score": 0, "feedback": "1-2 concise actionable sentences"}',
  ].join('\n');

  const userPrompt = [
    `Question: ${levelDef.openRubricQuestion}`,
    `Expected concepts: ${levelDef.openRubricFocus}`,
    `Student answer: ${trimmed}`,
  ].join('\n');

  let out = '';
  for await (const chunk of provider.streamChat({
    systemPrompt,
    messages: [{ role: 'user', content: userPrompt }],
    temperature: 0.2,
    maxOutputTokens: 250,
  })) {
    out += chunk;
  }

  try {
    const cleaned = out.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    const parsed = JSON.parse(cleaned) as { score?: number; feedback?: string };
    return {
      score: Math.min(10, Math.max(0, Math.round(Number(parsed.score ?? 0)))),
      feedback: (parsed.feedback || '').trim(),
    };
  } catch {
    return null;
  }
}

export interface ComputedSkillProgress {
  skillId: string;
  name: string;
  bestPercent: number;
  currentLevel: number;
  totalLevels: number;
  unlockedLevel: number;
  attemptsCount: number;
  weakTopics: string[];
}

export interface DashboardSnapshot {
  hasRealData: boolean;
  skills: ComputedSkillProgress[];
  totalXp: number;
  streakDays: number;
  badges: string[];
  nextBestStep: {
    action: string;
    reason: string;
    targetRoute: 'skills' | 'interview';
  };
  lastInterview: {
    targetRole: string;
    overallScore: number;
    practiseNext: string[];
  } | null;
}

export function computeDashboard(
  attempts: ExamAttemptRecord[],
  interviews: InterviewReportRecord[]
): DashboardSnapshot {
  const skills: ComputedSkillProgress[] = SKILL_CATALOG.map((track) => {
    const trackAttempts = attempts.filter((a) => a.skillId === track.id);
    const passedLevels = new Set(
      trackAttempts.filter((a) => a.passed).map((a) => a.level)
    );
    const highestPassed = passedLevels.size > 0 ? Math.max(...passedLevels) : 0;
    const unlockedLevel = Math.min(track.levels.length, highestPassed + 1);
    const bestPercent =
      trackAttempts.length > 0
        ? Math.max(...trackAttempts.map((a) => a.scorePercent))
        : 0;
    const latestAttempt = trackAttempts[0];

    return {
      skillId: track.id,
      name: track.name,
      bestPercent,
      currentLevel: unlockedLevel,
      totalLevels: track.levels.length,
      unlockedLevel,
      attemptsCount: trackAttempts.length,
      weakTopics: latestAttempt && !latestAttempt.passed ? latestAttempt.weakTopics : [],
    };
  });

  const totalXp = attempts.reduce((sum, a) => sum + a.xpAwarded, 0) + interviews.length * 40;

  // Real day streak computed from exam & interview timestamps
  const activeDays = new Set<string>();
  for (const a of attempts) activeDays.add(a.createdAt.slice(0, 10));
  for (const i of interviews) activeDays.add(i.createdAt.slice(0, 10));
  const streakDays = activeDays.size;

  const badges: string[] = [];
  if (attempts.some((a) => a.passed)) badges.push('First Pass (70%+)');
  if (attempts.some((a) => a.scorePercent === 100)) badges.push('Perfect Score');
  if (interviews.length >= 1) badges.push('Interview Ready');
  if (totalXp >= 150) badges.push('Rising Learner');

  // Dynamic Next Best Step + Reason
  const failedSkill = skills.find((s) => s.weakTopics.length > 0);
  const unstartedSkill = skills.find((s) => s.attemptsCount === 0);
  const latestInterview = interviews[0] ?? null;

  let nextBestStep: DashboardSnapshot['nextBestStep'];
  if (failedSkill) {
    nextBestStep = {
      action: `Revise ${failedSkill.name} (${failedSkill.weakTopics.join(', ')}) and retake Level ${failedSkill.currentLevel}.`,
      reason: `Your latest ${failedSkill.name} exam was below the 70% pass mark.`,
      targetRoute: 'skills',
    };
  } else if (unstartedSkill) {
    nextBestStep = {
      action: `Start ${unstartedSkill.name} Level 1 in Skill Quest.`,
      reason: `Completing your first real exam replaces sample progress and unlocks your roadmap.`,
      targetRoute: 'skills',
    };
  } else if (latestInterview) {
    nextBestStep = {
      action: latestInterview.practiseNext[0] || `Review your ${latestInterview.targetRole} interview report.`,
      reason: `Recommended from your latest mock interview score (${latestInterview.overallScore}/100).`,
      targetRoute: 'interview',
    };
  } else {
    nextBestStep = {
      action: 'Take a mock interview for your target role.',
      reason: 'You have real exam progress — now test explaining concepts in interview format.',
      targetRoute: 'interview',
    };
  }

  return {
    hasRealData: attempts.length > 0 || interviews.length > 0,
    skills,
    totalXp,
    streakDays,
    badges,
    nextBestStep,
    lastInterview: latestInterview
      ? {
          targetRole: latestInterview.targetRole,
          overallScore: latestInterview.overallScore,
          practiseNext: latestInterview.practiseNext,
        }
      : null,
  };
}
