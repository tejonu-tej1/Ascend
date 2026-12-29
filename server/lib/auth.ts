import type { Request, Response, NextFunction } from 'express';
import { db } from './db.js';
import { sha256, generateToken, newId } from './crypto.js';
import { CONFIG } from './config.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
  daily_request_limit: number;
  memory_enabled: number;
  default_model: string;
  created_at: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionId?: string;
    }
  }
}

export const SESSION_COOKIE = 'ascend_session';

export function createSession(userId: string, userAgent?: string): { token: string; expiresAt: string } {
  const token = generateToken(32);
  const tokenHash = sha256(token);
  const now = new Date();
  const expires = new Date(now.getTime() + CONFIG.sessionDays * 24 * 60 * 60 * 1000);
  const id = newId('ses');
  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, expires_at, user_agent, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, userId, tokenHash, expires.toISOString(), (userAgent || '').slice(0, 250), now.toISOString());
  return { token, expiresAt: expires.toISOString() };
}

export function setSessionCookie(res: Response, token: string, expiresAt: string) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: CONFIG.isProd,
    expires: new Date(expiresAt),
    path: '/',
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

export function getTokenFromRequest(req: Request): string | null {
  const cookieToken = req.cookies?.[SESSION_COOKIE];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) return cookieToken;
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  return null;
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = getTokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required', code: 'UNAUTHENTICATED' });
    return;
  }
  const tokenHash = sha256(token);
  const row = db
    .prepare(`
      SELECT s.id as session_id, s.expires_at,
             u.id, u.email, u.name, u.role, u.daily_request_limit, u.memory_enabled, u.default_model, u.created_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash) as (AuthUser & { session_id: string; expires_at: string }) | undefined;

  if (!row) {
    clearSessionCookie(res);
    res.status(401).json({ error: 'Invalid or expired session', code: 'UNAUTHENTICATED' });
    return;
  }

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id);
    clearSessionCookie(res);
    res.status(401).json({ error: 'Session expired', code: 'UNAUTHENTICATED' });
    return;
  }

  req.sessionId = row.session_id;
  req.user = {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    daily_request_limit: row.daily_request_limit,
    memory_enabled: row.memory_enabled,
    default_model: row.default_model,
    created_at: row.created_at,
  };
  next();
}

export function getTodayUsageCount(userId: string): number {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const row = db
    .prepare(`SELECT COUNT(*) as cnt FROM usage_logs WHERE user_id = ? AND created_at >= ? AND status != 'blocked'`)
    .get(userId, startOfDay.toISOString()) as { cnt: number } | undefined;
  return Number(row?.cnt || 0);
}

export function checkDailyLimit(user: AuthUser): { allowed: boolean; used: number; limit: number } {
  const used = getTodayUsageCount(user.id);
  const limit = Math.max(1, Number(user.daily_request_limit || CONFIG.defaultDailyLimit));
  return { allowed: used < limit, used, limit };
}

export function logUsage(params: {
  userId: string;
  provider?: string;
  model?: string;
  operation: string;
  inputTokens?: number;
  outputTokens?: number;
  status: 'ok' | 'error' | 'blocked';
  error?: string;
}) {
  db.prepare(`
    INSERT INTO usage_logs (id, user_id, provider, model, operation, input_tokens, output_tokens, status, error, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    newId('usg'),
    params.userId,
    params.provider || null,
    params.model || null,
    params.operation,
    Math.round(params.inputTokens || 0),
    Math.round(params.outputTokens || 0),
    params.status,
    params.error ? params.error.slice(0, 500) : null,
    new Date().toISOString()
  );
}

export function buildUserContextBlocks(params: {
  userId: string;
  projectId?: string | null;
  documentIds?: string[];
  memoryEnabled: boolean;
  includeMemories?: boolean;
}): { projectContext: string; memoryContext: string; documentContext: string; docNames: string[] } {
  let projectContext = '';
  if (params.projectId) {
    const project = db
      .prepare('SELECT name, description, instructions FROM projects WHERE id = ? AND user_id = ?')
      .get(params.projectId, params.userId) as { name: string; description: string; instructions: string } | undefined;
    if (project) {
      projectContext = [
        `Active Project: ${project.name}`,
        project.description ? `Description: ${project.description}` : '',
        project.instructions ? `Project Instructions: ${project.instructions}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    }
  }

  let memoryContext = '';
  if (params.memoryEnabled && params.includeMemories !== false) {
    const memories = db
      .prepare(`SELECT category, title, content FROM memories WHERE user_id = ? AND enabled = 1 ORDER BY updated_at DESC LIMIT 20`)
      .all(params.userId) as Array<{ category: string; title: string; content: string }>;
    if (memories.length > 0) {
      memoryContext = memories.map((m) => `- [${m.category}] ${m.title}: ${m.content}`).join('\n');
    }
  }

  let documentContext = '';
  const docNames: string[] = [];
  const docIds = [...new Set((params.documentIds || []).filter(Boolean))];
  if (docIds.length > 0) {
    const placeholders = docIds.map(() => '?').join(',');
    const docs = db
      .prepare(`SELECT id, original_name, ext, extracted_text, tables_json FROM documents WHERE user_id = ? AND id IN (${placeholders})`)
      .all(params.userId, ...docIds) as Array<{
      id: string;
      original_name: string;
      ext: string;
      extracted_text: string;
      tables_json: string;
    }>;

    const perDocBudget = Math.max(4000, Math.floor(24000 / Math.max(1, docs.length)));
    const blocks: string[] = [];
    for (const d of docs) {
      docNames.push(d.original_name);
      const excerpt = d.extracted_text.slice(0, perDocBudget);
      const truncated = d.extracted_text.length > perDocBudget ? `\n...[truncated ${d.extracted_text.length - perDocBudget} chars]` : '';
      let tableNote = '';
      try {
        const tables = JSON.parse(d.tables_json || '[]') as Array<{ name: string; rows: unknown[] }>;
        if (tables.length > 0) {
          tableNote = `\nExtracted tables: ${tables.map((t) => `${t.name} (${t.rows?.length || 0} rows)`).join(', ')}`;
        }
      } catch {
        // ignore parse errors
      }
      blocks.push(`### Document: ${d.original_name} (${d.ext.toUpperCase()})${tableNote}\n${excerpt}${truncated}`);
    }
    documentContext = blocks.join('\n\n---\n\n');
  }

  return { projectContext, memoryContext, documentContext, docNames };
}
