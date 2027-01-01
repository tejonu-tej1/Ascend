import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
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

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export class PostgresStore implements DataStore {
  readonly mode = 'postgres' as const;
  private pool: pg.Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, connectionTimeoutMillis: 15000 });
  }

  async init(): Promise<void> {
    const client = await this.pool.connect();
    try {
      const candidates = [
        path.join(__dirname, 'schema.sql'),
        path.resolve(__dirname, '../src/db/schema.sql'),
        path.resolve(process.cwd(), 'server/src/db/schema.sql'),
        path.resolve(process.cwd(), 'server/dist/db/schema.sql'),
      ];
      let schemaSql: string | null = null;
      for (const candidate of candidates) {
        try {
          schemaSql = await fs.readFile(candidate, 'utf8');
          break;
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
        }
      }
      if (schemaSql === null) {
        throw new Error(`Could not locate schema.sql. Checked: ${candidates.join(', ')}`);
      }
      await client.query(schemaSql);
    } finally {
      client.release();
    }
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const res = await this.pool.query(
      `SELECT id, name, email, password_hash AS "passwordHash", created_at AS "createdAt"
       FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [email.trim()]
    );
    const row = res.rows[0];
    if (!row) return null;
    return { ...row, createdAt: new Date(row.createdAt).toISOString() };
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const res = await this.pool.query(
      `SELECT id, name, email, password_hash AS "passwordHash", created_at AS "createdAt"
       FROM users WHERE id = $1 LIMIT 1`,
      [id]
    );
    const row = res.rows[0];
    if (!row) return null;
    return { ...row, createdAt: new Date(row.createdAt).toISOString() };
  }

  async createUser(user: UserRecord): Promise<UserRecord> {
    await this.pool.query(
      `INSERT INTO users (id, name, email, password_hash, created_at)
       VALUES ($1, $2, LOWER($3), $4, $5)`,
      [user.id, user.name, user.email, user.passwordHash, user.createdAt]
    );
    return user;
  }

  async getProfile(userId: string): Promise<StudentProfileRecord> {
    const res = await this.pool.query(
      `SELECT user_id AS "userId", course, year, interests, skills, goal,
              onboarding_complete AS "onboardingComplete", updated_at AS "updatedAt"
       FROM student_profiles WHERE user_id = $1 LIMIT 1`,
      [userId]
    );
    const row = res.rows[0];
    if (!row) {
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
    return {
      ...row,
      interests: Array.isArray(row.interests) ? row.interests : [],
      skills: Array.isArray(row.skills) ? row.skills : [],
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  async saveProfile(profile: StudentProfileRecord): Promise<StudentProfileRecord> {
    await this.pool.query(
      `INSERT INTO student_profiles (user_id, course, year, interests, skills, goal, onboarding_complete, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8)
       ON CONFLICT (user_id) DO UPDATE SET
         course = EXCLUDED.course,
         year = EXCLUDED.year,
         interests = EXCLUDED.interests,
         skills = EXCLUDED.skills,
         goal = EXCLUDED.goal,
         onboarding_complete = EXCLUDED.onboarding_complete,
         updated_at = EXCLUDED.updated_at`,
      [
        profile.userId,
        profile.course,
        profile.year,
        JSON.stringify(profile.interests),
        JSON.stringify(profile.skills),
        profile.goal,
        profile.onboardingComplete,
        profile.updatedAt,
      ]
    );
    return profile;
  }

  async listMemories(userId: string): Promise<MemoryRecord[]> {
    const res = await this.pool.query(
      `SELECT id, user_id AS "userId", category, content, source,
              created_at AS "createdAt", updated_at AS "updatedAt"
       FROM memories WHERE user_id = $1 ORDER BY updated_at DESC`,
      [userId]
    );
    return res.rows.map((r) => ({
      ...r,
      createdAt: new Date(r.createdAt).toISOString(),
      updatedAt: new Date(r.updatedAt).toISOString(),
    }));
  }

  async createMemory(memory: MemoryRecord): Promise<MemoryRecord> {
    await this.pool.query(
      `INSERT INTO memories (id, user_id, category, content, source, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        memory.id,
        memory.userId,
        memory.category,
        memory.content,
        memory.source,
        memory.createdAt,
        memory.updatedAt,
      ]
    );
    return memory;
  }

  async updateMemory(
    userId: string,
    id: string,
    updates: { category?: MemoryCategory; content?: string }
  ): Promise<MemoryRecord | null> {
    const now = new Date().toISOString();
    const res = await this.pool.query(
      `UPDATE memories
       SET category = COALESCE($3, category),
           content = COALESCE($4, content),
           updated_at = $5
       WHERE user_id = $1 AND id = $2
       RETURNING id, user_id AS "userId", category, content, source,
                 created_at AS "createdAt", updated_at AS "updatedAt"`,
      [userId, id, updates.category ?? null, updates.content ?? null, now]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      ...row,
      createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  async deleteMemory(userId: string, id: string): Promise<boolean> {
    const res = await this.pool.query(`DELETE FROM memories WHERE user_id = $1 AND id = $2`, [
      userId,
      id,
    ]);
    return (res.rowCount ?? 0) > 0;
  }

  async clearMemories(userId: string): Promise<number> {
    const res = await this.pool.query(`DELETE FROM memories WHERE user_id = $1`, [userId]);
    return res.rowCount ?? 0;
  }

  async saveInterviewReport(report: InterviewReportRecord): Promise<InterviewReportRecord> {
    await this.pool.query(
      `INSERT INTO interview_reports
         (id, user_id, course, target_role, overall_score, summary, criteria, practise_next, transcript, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10)`,
      [
        report.id,
        report.userId,
        report.course,
        report.targetRole,
        report.overallScore,
        report.summary,
        JSON.stringify(report.criteria),
        JSON.stringify(report.practiseNext),
        JSON.stringify(report.transcript),
        report.createdAt,
      ]
    );
    return report;
  }

  async listInterviewReports(userId: string): Promise<InterviewReportRecord[]> {
    const res = await this.pool.query(
      `SELECT id, user_id AS "userId", course, target_role AS "targetRole",
              overall_score AS "overallScore", summary, criteria,
              practise_next AS "practiseNext", transcript, created_at AS "createdAt"
       FROM interview_reports WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
    return res.rows.map((r) => ({
      ...r,
      criteria: Array.isArray(r.criteria) ? r.criteria : [],
      practiseNext: Array.isArray(r.practiseNext) ? r.practiseNext : [],
      transcript: Array.isArray(r.transcript) ? r.transcript : [],
      createdAt: new Date(r.createdAt).toISOString(),
    }));
  }

  async getInterviewSession(id: string): Promise<InterviewSessionRecord | null> {
    const res = await this.pool.query(
      `SELECT id, user_id AS "userId", role, course, language, total, question,
              results, busy, created_at AS "createdAt", updated_at AS "updatedAt"
       FROM interview_sessions WHERE id = $1 LIMIT 1`,
      [id]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      ...row,
      userId: row.userId ?? null,
      results: Array.isArray(row.results) ? row.results : [],
      busy: Boolean(row.busy),
      createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  async saveInterviewSession(session: InterviewSessionRecord): Promise<InterviewSessionRecord> {
    await this.pool.query(
      `INSERT INTO interview_sessions
         (id, user_id, role, course, language, total, question, results, busy, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11)
       ON CONFLICT (id) DO UPDATE SET
         user_id = EXCLUDED.user_id,
         role = EXCLUDED.role,
         course = EXCLUDED.course,
         language = EXCLUDED.language,
         total = EXCLUDED.total,
         question = EXCLUDED.question,
         results = EXCLUDED.results,
         busy = EXCLUDED.busy,
         updated_at = EXCLUDED.updated_at`,
      [
        session.id,
        session.userId,
        session.role,
        session.course,
        session.language,
        session.total,
        session.question,
        JSON.stringify(session.results),
        session.busy,
        session.createdAt,
        session.updatedAt,
      ]
    );
    return session;
  }

  async acquireInterviewSessionLock(id: string): Promise<boolean> {
    // Allow stale locks (> 90s) to expire so a timed-out request cannot lock a session forever
    const res = await this.pool.query(
      `UPDATE interview_sessions
       SET busy = TRUE, updated_at = NOW()
       WHERE id = $1
         AND (busy = FALSE OR updated_at < NOW() - INTERVAL '90 seconds')`,
      [id]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async releaseInterviewSessionLock(id: string): Promise<void> {
    await this.pool.query(
      `UPDATE interview_sessions
       SET busy = FALSE, updated_at = NOW()
       WHERE id = $1`,
      [id]
    );
  }

  async deleteInterviewSession(id: string): Promise<boolean> {
    const res = await this.pool.query(`DELETE FROM interview_sessions WHERE id = $1`, [id]);
    return (res.rowCount ?? 0) > 0;
  }

  async saveExamAttempt(attempt: ExamAttemptRecord): Promise<ExamAttemptRecord> {
    await this.pool.query(
      `INSERT INTO exam_attempts
         (id, user_id, skill_id, level, score_percent, passed, weak_topics, xp_awarded, open_answer_score, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)`,
      [
        attempt.id,
        attempt.userId,
        attempt.skillId,
        attempt.level,
        attempt.scorePercent,
        attempt.passed,
        JSON.stringify(attempt.weakTopics),
        attempt.xpAwarded,
        attempt.openAnswerScore ?? null,
        attempt.createdAt,
      ]
    );
    return attempt;
  }

  async listExamAttempts(userId: string): Promise<ExamAttemptRecord[]> {
    const res = await this.pool.query(
      `SELECT id, user_id AS "userId", skill_id AS "skillId", level,
              score_percent AS "scorePercent", passed,
              weak_topics AS "weakTopics", xp_awarded AS "xpAwarded",
              open_answer_score AS "openAnswerScore", created_at AS "createdAt"
       FROM exam_attempts WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
    return res.rows.map((r) => ({
      ...r,
      weakTopics: Array.isArray(r.weakTopics) ? r.weakTopics : [],
      createdAt: new Date(r.createdAt).toISOString(),
    }));
  }

  async listConversations(userId: string): Promise<ChatConversationSummary[]> {
    const res = await this.pool.query(
      `SELECT c.id,
              c.user_id AS "userId",
              c.title,
              COUNT(m.id)::int AS "messageCount",
              c.created_at AS "createdAt",
              c.updated_at AS "updatedAt"
       FROM chat_conversations c
       LEFT JOIN chat_messages m ON m.conversation_id = c.id
       WHERE c.user_id = $1
       GROUP BY c.id
       ORDER BY c.updated_at DESC`,
      [userId]
    );
    return res.rows.map((r) => ({
      ...r,
      messageCount: Number(r.messageCount) || 0,
      createdAt: new Date(r.createdAt).toISOString(),
      updatedAt: new Date(r.updatedAt).toISOString(),
    }));
  }

  async getConversation(userId: string, id: string): Promise<ChatConversationRecord | null> {
    const cRes = await this.pool.query(
      `SELECT id, user_id AS "userId", title, created_at AS "createdAt", updated_at AS "updatedAt"
       FROM chat_conversations
       WHERE user_id = $1 AND id = $2
       LIMIT 1`,
      [userId, id]
    );
    const convo = cRes.rows[0];
    if (!convo) return null;

    const mRes = await this.pool.query(
      `SELECT id, role, content, language, created_at AS "createdAt"
       FROM chat_messages
       WHERE conversation_id = $1 AND user_id = $2
       ORDER BY position ASC, created_at ASC`,
      [id, userId]
    );

    return {
      id: convo.id,
      userId: convo.userId,
      title: convo.title,
      messages: mRes.rows.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        language: m.language ?? undefined,
        createdAt: new Date(m.createdAt).toISOString(),
      })),
      createdAt: new Date(convo.createdAt).toISOString(),
      updatedAt: new Date(convo.updatedAt).toISOString(),
    };
  }

  async saveConversation(convo: ChatConversationRecord): Promise<ChatConversationRecord> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO chat_conversations (id, user_id, title, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET
           title = EXCLUDED.title,
           updated_at = EXCLUDED.updated_at
         WHERE chat_conversations.user_id = EXCLUDED.user_id`,
        [convo.id, convo.userId, convo.title, convo.createdAt, convo.updatedAt]
      );

      // Verify ownership before touching messages
      const ownerCheck = await client.query(
        `SELECT user_id FROM chat_conversations WHERE id = $1 LIMIT 1`,
        [convo.id]
      );
      if (ownerCheck.rows[0]?.user_id !== convo.userId) {
        throw new Error('Forbidden conversation access');
      }

      await client.query(
        `DELETE FROM chat_messages WHERE conversation_id = $1 AND user_id = $2`,
        [convo.id, convo.userId]
      );

      for (let i = 0; i < convo.messages.length; i += 1) {
        const m = convo.messages[i];
        await client.query(
          `INSERT INTO chat_messages (id, conversation_id, user_id, role, content, language, position, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (conversation_id, id) DO UPDATE SET
             role = EXCLUDED.role,
             content = EXCLUDED.content,
             language = EXCLUDED.language,
             position = EXCLUDED.position,
             created_at = EXCLUDED.created_at`,
          [m.id, convo.id, convo.userId, m.role, m.content, m.language ?? null, i, m.createdAt]
        );
      }

      await client.query('COMMIT');
      return convo;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async deleteConversation(userId: string, id: string): Promise<boolean> {
    const res = await this.pool.query(
      `DELETE FROM chat_conversations WHERE user_id = $1 AND id = $2`,
      [userId, id]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async clearConversations(userId: string): Promise<number> {
    const res = await this.pool.query(
      `DELETE FROM chat_conversations WHERE user_id = $1`,
      [userId]
    );
    return res.rowCount ?? 0;
  }
}
