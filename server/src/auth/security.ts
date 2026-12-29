import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Request, Response, NextFunction } from 'express';

const SESSION_COOKIE = 'ascend_session';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEV_SECRET_FILE = path.resolve(__dirname, '../../.data/.jwt-secret');

let devSecretFallback: string | null = null;

function getSessionSecret(): string {
  const configured = (process.env.JWT_SECRET || '').trim();
  if (configured && configured !== 'change-this-to-a-long-random-string') {
    return configured;
  }
  if (devSecretFallback) return devSecretFallback;

  // Persist a local dev secret so server restarts don't invalidate signed-in cookies
  if (!process.env.VERCEL && process.env.NODE_ENV !== 'production') {
    try {
      const existing = fs.readFileSync(DEV_SECRET_FILE, 'utf8').trim();
      if (existing.length >= 32) {
        devSecretFallback = existing;
        return devSecretFallback;
      }
    } catch {
      // File doesn't exist yet — create below
    }
    devSecretFallback = crypto.randomBytes(32).toString('hex');
    try {
      fs.mkdirSync(path.dirname(DEV_SECRET_FILE), { recursive: true });
      fs.writeFileSync(DEV_SECRET_FILE, devSecretFallback, { mode: 0o600 });
    } catch {
      // Fallback to in-memory only if filesystem is read-only
    }
    return devSecretFallback;
  }

  console.warn(
    '[ASCEND auth] JWT_SECRET is missing or still set to the placeholder value. Set a strong random JWT_SECRET in your production environment.'
  );
  devSecretFallback = crypto.randomBytes(32).toString('hex');
  return devSecretFallback;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

interface SessionPayload {
  sub: string;
  email: string;
  exp: number;
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function signSessionToken(userId: string, email: string): string {
  const payload: SessionPayload = {
    sub: userId,
    email,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
  };
  const body = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(body)) as SessionPayload;
    if (!payload.sub || !payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 1000 * 60 * 60 * 24 * 7,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

export interface AuthedRequest extends Request {
  userId?: string;
  userEmail?: string;
}

export function attachOptionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (token) {
    const payload = verifySessionToken(token);
    if (payload) {
      req.userId = payload.sub;
      req.userEmail = payload.email;
    }
  }
  next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  attachOptionalAuth(req, res, () => {
    if (!req.userId) {
      res.status(401).json({ error: 'Please sign in to continue.' });
      return;
    }
    next();
  });
}
