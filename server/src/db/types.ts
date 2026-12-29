export type MemoryCategory = 'goal' | 'skill' | 'preference' | 'conversation' | 'result';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: string;
}

export interface StudentProfileRecord {
  userId: string;
  course: string;
  year: string;
  interests: string[];
  skills: string[];
  goal: string;
  onboardingComplete: boolean;
  updatedAt: string;
}

export interface MemoryRecord {
  id: string;
  userId: string;
  category: MemoryCategory;
  content: string;
  source: string;
  createdAt: string;
  updatedAt: string;
}

export interface InterviewCriterionScore {
  name: 'Relevance' | 'Clarity' | 'Structure' | 'Technical Accuracy' | 'Communication';
  score: number; // 0..10
  evidence: string;
  whatToImprove: string;
  howToImprove: string;
}

export interface InterviewQAPair {
  question: string;
  answer: string;
}

export interface InterviewReportRecord {
  id: string;
  userId: string;
  course: string;
  targetRole: string;
  overallScore: number; // 0..100
  summary: string;
  criteria: InterviewCriterionScore[];
  practiseNext: string[];
  transcript: InterviewQAPair[];
  createdAt: string;
}

export interface ExamAttemptRecord {
  id: string;
  userId: string;
  skillId: string;
  level: number;
  scorePercent: number;
  passed: boolean;
  weakTopics: string[];
  xpAwarded: number;
  openAnswerScore?: number;
  createdAt: string;
}

export interface InterviewSessionResult {
  question: string;
  answer: string;
  score: number;
  sufficient: boolean;
  feedback: string;
  betterAnswer: string;
}

export interface InterviewSessionRecord {
  id: string;
  userId: string | null;
  role: string;
  course: string;
  language: string;
  total: number;
  question: string;
  results: InterviewSessionResult[];
  busy: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  language?: string;
  createdAt: string;
}

export interface ChatConversationSummary {
  id: string;
  userId: string;
  title: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChatConversationRecord {
  id: string;
  userId: string;
  title: string;
  messages: ChatMessageRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface DataStore {
  readonly mode: 'postgres' | 'local-json-dev';
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  createUser(user: UserRecord): Promise<UserRecord>;
  getProfile(userId: string): Promise<StudentProfileRecord>;
  saveProfile(profile: StudentProfileRecord): Promise<StudentProfileRecord>;
  listMemories(userId: string): Promise<MemoryRecord[]>;
  createMemory(memory: MemoryRecord): Promise<MemoryRecord>;
  updateMemory(
    userId: string,
    id: string,
    updates: { category?: MemoryCategory; content?: string }
  ): Promise<MemoryRecord | null>;
  deleteMemory(userId: string, id: string): Promise<boolean>;
  clearMemories(userId: string): Promise<number>;
  saveInterviewReport(report: InterviewReportRecord): Promise<InterviewReportRecord>;
  listInterviewReports(userId: string): Promise<InterviewReportRecord[]>;
  getInterviewSession(id: string): Promise<InterviewSessionRecord | null>;
  saveInterviewSession(session: InterviewSessionRecord): Promise<InterviewSessionRecord>;
  acquireInterviewSessionLock(id: string): Promise<boolean>;
  releaseInterviewSessionLock(id: string): Promise<void>;
  deleteInterviewSession(id: string): Promise<boolean>;
  saveExamAttempt(attempt: ExamAttemptRecord): Promise<ExamAttemptRecord>;
  listExamAttempts(userId: string): Promise<ExamAttemptRecord[]>;
  listConversations(userId: string): Promise<ChatConversationSummary[]>;
  getConversation(userId: string, id: string): Promise<ChatConversationRecord | null>;
  saveConversation(convo: ChatConversationRecord): Promise<ChatConversationRecord>;
  deleteConversation(userId: string, id: string): Promise<boolean>;
  clearConversations(userId: string): Promise<number>;
}
