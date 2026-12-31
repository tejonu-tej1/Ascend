import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ChatConversationRecord,
  ChatConversationSummary,
  DataStore,
  ExamAttemptRecord,
  InterviewReportRecord,
  InterviewSessionRecord,
  MemoryCategory,
  MemoryRecord,
  StudentProfileRecord,
  UserRecord,
} from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../.data');
const DATA_FILE = path.join(DATA_DIR, 'ascend-dev.json');

interface StoreSnapshot {
  users: UserRecord[];
  profiles: StudentProfileRecord[];
  memories: MemoryRecord[];
  interviewReports: InterviewReportRecord[];
  interviewSessions: InterviewSessionRecord[];
  examAttempts: ExamAttemptRecord[];
  conversations: ChatConversationRecord[];
}

export class LocalJsonStore implements DataStore {
  readonly mode = 'local-json-dev' as const;
  private cache: StoreSnapshot | null = null;

  private async load(): Promise<StoreSnapshot> {
    if (this.cache) return this.cache;
    try {
      const raw = await fs.readFile(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreSnapshot>;
      this.cache = {
        users: parsed.users ?? [],
        profiles: parsed.profiles ?? [],
        memories: parsed.memories ?? [],
        interviewReports: parsed.interviewReports ?? [],
        interviewSessions: parsed.interviewSessions ?? [],
        examAttempts: parsed.examAttempts ?? [],
        conversations: parsed.conversations ?? [],
      };
    } catch {
      this.cache = {
        users: [],
        profiles: [],
        memories: [],
        interviewReports: [],
        interviewSessions: [],
        examAttempts: [],
        conversations: [],
      };
    }
    return this.cache;
  }

  private async persist(): Promise<void> {
    if (!this.cache) return;
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(DATA_FILE, JSON.stringify(this.cache, null, 2), 'utf8');
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const db = await this.load();
    const norm = email.trim().toLowerCase();
    return db.users.find((u) => u.email.toLowerCase() === norm) ?? null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const db = await this.load();
    return db.users.find((u) => u.id === id) ?? null;
  }

  async createUser(user: UserRecord): Promise<UserRecord> {
    const db = await this.load();
    db.users.push(user);
    await this.persist();
    return user;
  }

  async getProfile(userId: string): Promise<StudentProfileRecord> {
    const db = await this.load();
    const existing = db.profiles.find((p) => p.userId === userId);
    if (existing) return existing;
    return {
      userId,
      course: '',
      year: '',
      interests: [],
      skills: [],
      goal: '',
      onboardingComplete: false,
      updatedAt: new Date().toISOString(),
    };
  }

  async saveProfile(profile: StudentProfileRecord): Promise<StudentProfileRecord> {
    const db = await this.load();
    const idx = db.profiles.findIndex((p) => p.userId === profile.userId);
    if (idx >= 0) {
      db.profiles[idx] = profile;
    } else {
      db.profiles.push(profile);
    }
    await this.persist();
    return profile;
  }

  async listMemories(userId: string): Promise<MemoryRecord[]> {
    const db = await this.load();
    return db.memories
      .filter((m) => m.userId === userId)
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  }

  async createMemory(memory: MemoryRecord): Promise<MemoryRecord> {
    const db = await this.load();
    db.memories.unshift(memory);
    await this.persist();
    return memory;
  }

  async updateMemory(
    userId: string,
    id: string,
    updates: { category?: MemoryCategory; content?: string }
  ): Promise<MemoryRecord | null> {
    const db = await this.load();
    const idx = db.memories.findIndex((m) => m.userId === userId && m.id === id);
    if (idx < 0) return null;
    const current = db.memories[idx];
    const next: MemoryRecord = {
      ...current,
      category: updates.category ?? current.category,
      content: updates.content ?? current.content,
      updatedAt: new Date().toISOString(),
    };
    db.memories[idx] = next;
    await this.persist();
    return next;
  }

  async deleteMemory(userId: string, id: string): Promise<boolean> {
    const db = await this.load();
    const before = db.memories.length;
    db.memories = db.memories.filter((m) => !(m.userId === userId && m.id === id));
    if (db.memories.length === before) return false;
    await this.persist();
    return true;
  }

  async clearMemories(userId: string): Promise<number> {
    const db = await this.load();
    const before = db.memories.length;
    db.memories = db.memories.filter((m) => m.userId !== userId);
    const removed = before - db.memories.length;
    await this.persist();
    return removed;
  }

  async saveInterviewReport(report: InterviewReportRecord): Promise<InterviewReportRecord> {
    const db = await this.load();
    db.interviewReports.unshift(report);
    await this.persist();
    return report;
  }

  async listInterviewReports(userId: string): Promise<InterviewReportRecord[]> {
    const db = await this.load();
    return db.interviewReports
      .filter((r) => r.userId === userId)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  async getInterviewSession(id: string): Promise<InterviewSessionRecord | null> {
    const db = await this.load();
    return db.interviewSessions.find((s) => s.id === id) ?? null;
  }

  async saveInterviewSession(session: InterviewSessionRecord): Promise<InterviewSessionRecord> {
    const db = await this.load();
    const idx = db.interviewSessions.findIndex((s) => s.id === session.id);
    if (idx >= 0) {
      db.interviewSessions[idx] = session;
    } else {
      db.interviewSessions.push(session);
    }
    await this.persist();
    return session;
  }

  async acquireInterviewSessionLock(id: string): Promise<boolean> {
    const db = await this.load();
    const session = db.interviewSessions.find((s) => s.id === id);
    if (!session) return false;
    const lockAgeMs = Date.now() - Date.parse(session.updatedAt);
    if (session.busy && Number.isFinite(lockAgeMs) && lockAgeMs < 90_000) {
      return false;
    }
    session.busy = true;
    session.updatedAt = new Date().toISOString();
    await this.persist();
    return true;
  }

  async releaseInterviewSessionLock(id: string): Promise<void> {
    const db = await this.load();
    const session = db.interviewSessions.find((s) => s.id === id);
    if (!session) return;
    session.busy = false;
    session.updatedAt = new Date().toISOString();
    await this.persist();
  }

  async deleteInterviewSession(id: string): Promise<boolean> {
    const db = await this.load();
    const before = db.interviewSessions.length;
    db.interviewSessions = db.interviewSessions.filter((s) => s.id !== id);
    if (db.interviewSessions.length === before) return false;
    await this.persist();
    return true;
  }

  async saveExamAttempt(attempt: ExamAttemptRecord): Promise<ExamAttemptRecord> {
    const db = await this.load();
    db.examAttempts.unshift(attempt);
    await this.persist();
    return attempt;
  }

  async listExamAttempts(userId: string): Promise<ExamAttemptRecord[]> {
    const db = await this.load();
    return db.examAttempts
      .filter((a) => a.userId === userId)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  async listConversations(userId: string): Promise<ChatConversationSummary[]> {
    const db = await this.load();
    return db.conversations
      .filter((c) => c.userId === userId)
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
      .map((c) => ({
        id: c.id,
        userId: c.userId,
        title: c.title,
        messageCount: c.messages.length,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      }));
  }

  async getConversation(userId: string, id: string): Promise<ChatConversationRecord | null> {
    const db = await this.load();
    return db.conversations.find((c) => c.userId === userId && c.id === id) ?? null;
  }

  async saveConversation(convo: ChatConversationRecord): Promise<ChatConversationRecord> {
    const db = await this.load();
    const existingIdx = db.conversations.findIndex((c) => c.id === convo.id);
    if (existingIdx >= 0) {
      if (db.conversations[existingIdx].userId !== convo.userId) {
        throw new Error('Forbidden conversation access');
      }
      db.conversations[existingIdx] = convo;
    } else {
      db.conversations.unshift(convo);
    }
    await this.persist();
    return convo;
  }

  async deleteConversation(userId: string, id: string): Promise<boolean> {
    const db = await this.load();
    const before = db.conversations.length;
    db.conversations = db.conversations.filter((c) => !(c.userId === userId && c.id === id));
    if (db.conversations.length === before) return false;
    await this.persist();
    return true;
  }

  async clearConversations(userId: string): Promise<number> {
    const db = await this.load();
    const before = db.conversations.length;
    db.conversations = db.conversations.filter((c) => c.userId !== userId);
    const removed = before - db.conversations.length;
    await this.persist();
    return removed;
  }
}
