import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

export const ROOT_DIR = process.cwd();
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const BRAND_DIR = path.join(DATA_DIR, 'brand');
export const DB_PATH = path.join(DATA_DIR, 'ascend.db');
export const SECRET_PATH = path.join(DATA_DIR, '.ascend-secret');

for (const dir of [DATA_DIR, UPLOADS_DIR, BRAND_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

function loadOrCreateSecret(): string {
  const envSecret = process.env.ASCEND_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;
  if (fs.existsSync(SECRET_PATH)) {
    const existing = fs.readFileSync(SECRET_PATH, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_PATH, generated, { mode: 0o600 });
  return generated;
}

export const CONFIG = {
  port: Number(process.env.PORT || 3001),
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  secret: loadOrCreateSecret(),
  defaultDailyLimit: Number(process.env.DEFAULT_DAILY_REQUEST_LIMIT || 250),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 25),
  sandboxTimeoutMs: Number(process.env.SANDBOX_TIMEOUT_MS || 8000),
  sessionDays: 14,
  envKeys: {
    gemini: process.env.GEMINI_API_KEY?.trim() || '',
    openai: process.env.OPENAI_API_KEY?.trim() || '',
    anthropic: process.env.ANTHROPIC_API_KEY?.trim() || '',
    openrouter: process.env.OPENROUTER_API_KEY?.trim() || '',
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL?.trim() || 'http://localhost:11434',
    tavily: process.env.TAVILY_API_KEY?.trim() || '',
    brave: process.env.BRAVE_SEARCH_API_KEY?.trim() || '',
  },
};
