import { getLLMProvider, SupportedLanguage } from '../llm/index.js';
import { InterviewCriterionScore, InterviewQAPair } from '../db/types.js';

async function collectText(
  systemPrompt: string,
  userPrompt: string,
  temperature = 0.5,
  maxOutputTokens = 1024
): Promise<string> {
  const provider = getLLMProvider();
  let output = '';
  const stream = provider.streamChat({
    systemPrompt,
    messages: [{ role: 'user', content: userPrompt }],
    temperature,
    maxOutputTokens,
  });
  for await (const chunk of stream) {
    output += chunk;
  }
  return output.trim();
}

export async function generateInterviewQuestion(params: {
  course: string;
  targetRole: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  questionIndex: number;
  totalQuestions: number;
  history: InterviewQAPair[];
  language?: SupportedLanguage;
}): Promise<string> {
  const systemPrompt = [
    'You are ASCEND, conducting a realistic, supportive mock interview for a student.',
    'Ask ONLY ONE clear interview question at a time — no preamble, no bullet lists, no feedback yet.',
    'If previous answers exist, make the next question an adaptive follow-up that probes depth, reasoning, or a real project example.',
    'Base the question strictly on the student’s course, target role, and level.',
    'Do not judge confidence or personality.',
  ].join('\n');

  const historyBlock = params.history.length
    ? params.history
        .map((qa, i) => `Q${i + 1}: ${qa.question}\nA${i + 1}: ${qa.answer}`)
        .join('\n\n')
    : 'No questions asked yet — ask the opening question.';

  const userPrompt = [
    `Course: ${params.course || 'General undergraduate'}`,
    `Target Role: ${params.targetRole}`,
    `Level: ${params.difficulty}`,
    `Question ${params.questionIndex + 1} of ${params.totalQuestions}`,
    params.language && params.language !== 'en'
      ? `Language preference: ${params.language}`
      : 'Language: English',
    '',
    'Conversation so far:',
    historyBlock,
    '',
    'Output ONLY the next interview question.',
  ].join('\n');

  return collectText(systemPrompt, userPrompt, 0.6, 220);
}

export interface EvaluatedInterview {
  overallScore: number;
  summary: string;
  criteria: InterviewCriterionScore[];
  practiseNext: string[];
}

export async function evaluateInterviewTranscript(params: {
  course: string;
  targetRole: string;
  transcript: InterviewQAPair[];
}): Promise<EvaluatedInterview> {
  const systemPrompt = [
    'You are an objective interview evaluator using a FIXED 5-criterion rubric.',
    'Criteria (exact names):',
    '1. Relevance',
    '2. Clarity',
    '3. Structure',
    '4. Technical Accuracy',
    '5. Communication',
    '',
    'CRITICAL RULES:',
    '- Score ONLY based on the written content of the student’s answers.',
    '- DO NOT judge confidence, personality, tone, or nervousness from voice.',
    '- Every criterion must quote or cite concrete evidence from the student’s actual answers.',
    '- Never invent skills or projects the student did not mention.',
    '- Respond with STRICT JSON ONLY (no markdown fences, no commentary).',
    '',
    'Exact JSON shape:',
    '{',
    '  "summary": "2 concise sentences summarizing performance",',
    '  "criteria": [',
    '    {',
    '      "name": "Relevance",',
    '      "score": 0,',
    '      "evidence": "specific reference/quote from answers",',
    '      "whatToImprove": "what gap was observed",',
    '      "howToImprove": "concrete action to fix it"',
    '    }',
    '  ],',
    '  "practiseNext": ["specific drill 1", "specific drill 2", "specific drill 3"]',
    '}',
  ].join('\n');

  const qaBlock = params.transcript
    .map((qa, i) => `Q${i + 1}: ${qa.question}\nA${i + 1}: ${qa.answer}`)
    .join('\n\n');

  const userPrompt = [
    `Course: ${params.course || 'Not specified'}`,
    `Target Role: ${params.targetRole}`,
    '',
    'Interview Transcript:',
    qaBlock,
    '',
    'Evaluate strictly against the 5 criteria (score each 0 to 10) and return JSON only.',
  ].join('\n');

  const raw = await collectText(systemPrompt, userPrompt, 0.2, 1600);
  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();

  let parsed: {
    summary?: string;
    criteria?: Array<{
      name?: string;
      score?: number;
      evidence?: string;
      whatToImprove?: string;
      howToImprove?: string;
    }>;
    practiseNext?: string[];
  };

  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('AI returned an invalid rubric JSON format. Please try evaluating again.');
  }

  const requiredNames: InterviewCriterionScore['name'][] = [
    'Relevance',
    'Clarity',
    'Structure',
    'Technical Accuracy',
    'Communication',
  ];

  const criteria: InterviewCriterionScore[] = requiredNames.map((name) => {
    const found = parsed.criteria?.find(
      (c) => (c.name || '').toLowerCase() === name.toLowerCase()
    );
    const score = Math.min(10, Math.max(0, Math.round(Number(found?.score ?? 0))));
    return {
      name,
      score,
      evidence: found?.evidence?.trim() || 'No direct evidence recorded.',
      whatToImprove: found?.whatToImprove?.trim() || 'Add more specific detail.',
      howToImprove: found?.howToImprove?.trim() || 'Practice structured examples.',
    };
  });

  const avgOutOfTen =
    criteria.reduce((sum, c) => sum + c.score, 0) / Math.max(1, criteria.length);
  const overallScore = Math.round(avgOutOfTen * 10);

  return {
    overallScore,
    summary:
      parsed.summary?.trim() ||
      'Evaluation completed using the 5-criterion content rubric.',
    criteria,
    practiseNext: Array.isArray(parsed.practiseNext) && parsed.practiseNext.length > 0
      ? parsed.practiseNext.map((s) => String(s).trim()).filter(Boolean)
      : ['Practise structuring answers with Context, Action, and Result.'],
  };
}
