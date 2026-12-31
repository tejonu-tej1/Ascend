import type { NextFunction, Response } from 'express';
import type { AuthedRequest } from '../auth/security.js';

interface Bucket {
  count: number;
  resetAt: number;
}

interface RateLimitOptions {
  windowMs: number;
  max: number;
  keyPrefix: string;
}

const buckets = new Map<string, Bucket>();

function getClientKey(req: AuthedRequest, prefix: string): string {
  if (req.userId) {
    return `${prefix}:user:${req.userId}`;
  }
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = forwarded || req.ip || req.socket.remoteAddress || 'unknown';
  return `${prefix}:ip:${ip}`;
}

export function createRateLimiter({ windowMs, max, keyPrefix }: RateLimitOptions) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const now = Date.now();
    // Opportunistic cleanup to keep map bounded on warm instances
    if (buckets.size > 2000) {
      for (const [k, v] of buckets) {
        if (v.resetAt <= now) buckets.delete(k);
      }
    }

    const key = getClientKey(req, keyPrefix);
    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (current.count >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
      });
      return;
    }

    current.count += 1;
    next();
  };
}
