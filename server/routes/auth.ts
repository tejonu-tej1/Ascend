import { Router } from 'express';
import { z } from 'zod';
import { db } from '../lib/db.js';
import { hashPassword, verifyPassword, newId } from '../lib/crypto.js';
import { createSession, setSessionCookie, clearSessionCookie, requireAuth } from '../lib/auth.js';
import { CONFIG } from '../lib/config.js';

export const authRouter = Router();

const registerSchema = z.object({
  email: z.string().email().max(180),
  name: z.string().min(1).max(100),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post('/register', (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const now = new Date().toISOString();
  const userId = newId('usr');
  const passwordHash = hashPassword(parsed.data.password);

  db.prepare(`
    INSERT INTO users (id, email, name, password_hash, role, daily_request_limit, memory_enabled, default_model, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'user', ?, 1, 'auto', ?, ?)
  `).run(userId, email, parsed.data.name.trim(), passwordHash, CONFIG.defaultDailyLimit, now, now);

  const { token, expiresAt } = createSession(userId, req.headers['user-agent']);
  setSessionCookie(res, token, expiresAt);

  res.status(201).json({
    user: {
      id: userId,
      email,
      name: parsed.data.name.trim(),
      role: 'user',
      daily_request_limit: CONFIG.defaultDailyLimit,
      memory_enabled: 1,
      default_model: 'auto',
      created_at: now,
    },
  });
});

authRouter.post('/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid email and password.' });
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  const user = db
    .prepare(`SELECT id, email, name, password_hash, role, daily_request_limit, memory_enabled, default_model, created_at FROM users WHERE email = ?`)
    .get(email) as
    | {
        id: string;
        email: string;
        name: string;
        password_hash: string;
        role: string;
        daily_request_limit: number;
        memory_enabled: number;
        default_model: string;
        created_at: string;
      }
    | undefined;

  if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const { token, expiresAt } = createSession(user.id, req.headers['user-agent']);
  setSessionCookie(res, token, expiresAt);

  const { password_hash: _omit, ...safeUser } = user;
  res.json({ user: safeUser });
});

authRouter.post('/logout', requireAuth, (req, res) => {
  if (req.sessionId) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(req.sessionId);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});
