export type NavRoute =
  | 'home'
  | 'voice'
  | 'interview'
  | 'skills'
  | 'roadmap'
  | 'reports'
  | 'memory'
  | 'settings';

export type SphereState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error';

export type SupportedLanguage = 'en' | 'te' | 'hi' | 'mixed';

export interface LanguageOption {
  code: SupportedLanguage;
  label: string;
  nativeLabel: string;
  speechCode: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: 'en', label: 'English', nativeLabel: 'English', speechCode: 'en-IN' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు', speechCode: 'te-IN' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', speechCode: 'hi-IN' },
  { code: 'mixed', label: 'Mixed', nativeLabel: 'Eng · తె · हि', speechCode: 'en-IN' },
];

export interface SarvamVoiceOption {
  id: string;
  name: string;
  gender: 'female' | 'male';
  tone: string;
}

/** Curated subset of official Sarvam bulbul:v3 speaker IDs (docs.sarvam.ai) */
export const SARVAM_VOICES: SarvamVoiceOption[] = [
  { id: 'priya', name: 'Priya', gender: 'female', tone: 'Warm & friendly' },
  { id: 'kavya', name: 'Kavya', gender: 'female', tone: 'Clear & encouraging' },
  { id: 'ishita', name: 'Ishita', gender: 'female', tone: 'Calm & articulate' },
  { id: 'shreya', name: 'Shreya', gender: 'female', tone: 'Bright & expressive' },
  { id: 'shubh', name: 'Shubh', gender: 'male', tone: 'Balanced & steady' },
  { id: 'aditya', name: 'Aditya', gender: 'male', tone: 'Confident & crisp' },
  { id: 'rohan', name: 'Rohan', gender: 'male', tone: 'Relaxed & approachable' },
  { id: 'kabir', name: 'Kabir', gender: 'male', tone: 'Deep & reassuring' },
];

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  language?: SupportedLanguage;
}

export interface StudentProfile {
  userId?: string;
  course: string;
  year: string;
  interests: string[];
  skills: string[];
  goal: string;
  onboardingComplete?: boolean;
  updatedAt?: string;
}

export type MemoryCategory = 'goal' | 'skill' | 'preference' | 'conversation' | 'result';

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  content: string;
  source: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProgressSkill {
  name: string;
  percent: number;
  level: number;
  isSample?: boolean;
}

export interface InterviewCriterionScore {
  name: 'Relevance' | 'Clarity' | 'Structure' | 'Technical Accuracy' | 'Communication';
  score: number;
  evidence: string;
  whatToImprove: string;
  howToImprove: string;
}

export interface InterviewQAPair {
  question: string;
  answer: string;
}

export interface InterviewReport {
  id: string;
  course: string;
  targetRole: string;
  overallScore: number;
  summary: string;
  criteria: InterviewCriterionScore[];
  practiseNext: string[];
  transcript: InterviewQAPair[];
  createdAt: string;
}
