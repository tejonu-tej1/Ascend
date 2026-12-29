import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../lib/db.js';
import { encryptSecret, maskSecret, newId } from '../lib/crypto.js';
import { requireAuth, getTodayUsageCount } from '../lib/auth.js';
import { listModelsForUser, resolveProviderCredential, testProviderConnection, type ProviderId } from '../lib/llm.js';
import { BRAND_DIR, CONFIG } from '../lib/config.js';

export const settingsRouter = Router();

const logoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/png', 'image/svg+xml', 'image/jpeg', 'image/webp'];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Only PNG, SVG, JPEG, or WebP logo files are supported.'));
  },
});

const ALL_PROVIDERS = ['gemini', 'openai', 'anthropic', 'openrouter', 'ollama', 'tavily', 'brave'] as const;

settingsRouter.get('/brand', (_req, res) => {
  const row = db.prepare(`SELECT value FROM app_settings WHERE key = 'brand_logo_file'`).get() as { value: string } | undefined;
  if (row?.value && fs.existsSync(path.join(BRAND_DIR, row.value))) {
    res.json({ hasCustomLogo: true, logoUrl: `/api/settings/brand/logo?v=${encodeURIComponent(row.value)}` });
    return;
  }
  res.json({ hasCustomLogo: false, logoUrl: null });
});

settingsRouter.get('/brand/logo', (_req, res) => {
  const row = db.prepare(`SELECT value FROM app_settings WHERE key = 'brand_logo_file'`).get() as { value: string } | undefined;
  if (!row?.value) {
    res.status(404).end();
    return;
  }
  const safeName = path.basename(row.value);
  const fullPath = path.join(BRAND_DIR, safeName);
  if (!fs.existsSync(fullPath)) {
    res.status(404).end();
    return;
  }
  res.sendFile(fullPath);
});

settingsRouter.use(requireAuth);

settingsRouter.post('/brand/logo', logoUpload.single('logo'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No logo file uploaded.' });
    return;
  }
  const extMap: Record<string, string> = {
    'image/png': 'png',
    'image/svg+xml': 'svg',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
  };
  const ext = extMap[req.file.mimetype] || 'png';
  const fileName = `ascend-logo-${Date.now()}.${ext}`;
  const fullPath = path.join(BRAND_DIR, fileName);
  // Store exact original bytes untouched
  fs.writeFileSync(fullPath, req.file.buffer);
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_at) VALUES ('brand_logo_file', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(fileName, new Date().toISOString());

  res.json({ hasCustomLogo: true, logoUrl: `/api/settings/brand/logo?v=${encodeURIComponent(fileName)}` });
});

settingsRouter.delete('/brand/logo', (_req, res) => {
  db.prepare(`DELETE FROM app_settings WHERE key = 'brand_logo_file'`).run();
  res.json({ ok: true });
});

settingsRouter.get('/providers', (req, res) => {
  const userId = req.user!.id;
  const providers = ALL_PROVIDERS.map((p) => {
    const cred = resolveProviderCredential(userId, p);
    return {
      provider: p,
      configured: p === 'ollama' ? cred.source === 'user' : Boolean(cred.key),
      source: cred.source,
      maskedKey: p === 'ollama' ? '' : cred.key ? maskSecret(cred.key) : '',
      baseUrl: cred.baseUrl || (p === 'ollama' ? CONFIG.envKeys.ollamaBaseUrl : ''),
    };
  });
  res.json({ providers, models: listModelsForUser(userId) });
});

const saveKeySchema = z.object({
  provider: z.enum(ALL_PROVIDERS),
  apiKey: z.string().max(400).optional(),
  baseUrl: z.string().max(300).optional(),
});

settingsRouter.post('/providers', (req, res) => {
  const parsed = saveKeySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid provider configuration.' });
    return;
  }
  const { provider, apiKey, baseUrl } = parsed.data;
  const valueToEncrypt = provider === 'ollama' ? baseUrl?.trim() || 'http://localhost:11434' : apiKey?.trim() || '';
  if (!valueToEncrypt) {
    res.status(400).json({ error: provider === 'ollama' ? 'Please enter an Ollama base URL.' : 'Please enter an API key.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO provider_keys (id, user_id, provider, encrypted_value, base_url, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, provider) DO UPDATE SET
      encrypted_value = excluded.encrypted_value,
      base_url = excluded.base_url,
      updated_at = excluded.updated_at
  `).run(newId('pkey'), req.user!.id, provider, encryptSecret(valueToEncrypt), baseUrl?.trim() || null, now, now);

  res.json({ ok: true, provider, maskedKey: provider === 'ollama' ? '' : maskSecret(valueToEncrypt) });
});

settingsRouter.delete('/providers/:provider', (req, res) => {
  const provider = req.params.provider;
  db.prepare('DELETE FROM provider_keys WHERE user_id = ? AND provider = ?').run(req.user!.id, provider);
  res.json({ ok: true });
});

settingsRouter.post('/providers/test', async (req, res) => {
  const { provider, apiKey, baseUrl } = req.body as { provider: ProviderId; apiKey?: string; baseUrl?: string };
  if (!['gemini', 'openai', 'anthropic', 'openrouter', 'ollama'].includes(provider)) {
    res.status(400).json({ error: 'Unsupported provider test target.' });
    return;
  }
  const result = await testProviderConnection(req.user!.id, provider, apiKey, baseUrl);
  res.json(result);
});

const profileSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  default_model: z.string().max(120).optional(),
  daily_request_limit: z.number().int().min(1).max(10000).optional(),
  memory_enabled: z.boolean().optional(),
});

settingsRouter.patch('/profile', (req, res) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile settings.' });
    return;
  }
  const updates: string[] = ['updated_at = ?'];
  const vals: (string | number)[] = [new Date().toISOString()];
  if (parsed.data.name !== undefined) {
    updates.push('name = ?');
    vals.push(parsed.data.name.trim());
  }
  if (parsed.data.default_model !== undefined) {
    updates.push('default_model = ?');
    vals.push(parsed.data.default_model);
  }
  if (parsed.data.daily_request_limit !== undefined) {
    updates.push('daily_request_limit = ?');
    vals.push(parsed.data.daily_request_limit);
  }
  if (parsed.data.memory_enabled !== undefined) {
    updates.push('memory_enabled = ?');
    vals.push(parsed.data.memory_enabled ? 1 : 0);
  }
  vals.push(req.user!.id);
  db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...vals);

  const updated = db
    .prepare('SELECT id, email, name, role, daily_request_limit, memory_enabled, default_model, created_at FROM users WHERE id = ?')
    .get(req.user!.id);
  res.json({ user: updated });
});

settingsRouter.get('/usage', (req, res) => {
  const userId = req.user!.id;
  const usedToday = getTodayUsageCount(userId);
  const recent = db
    .prepare(`SELECT id, provider, model, operation, input_tokens, output_tokens, status, error, created_at FROM usage_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 40`)
    .all(userId);
  const totals = db
    .prepare(`
      SELECT COUNT(*) as total_requests,
             COALESCE(SUM(input_tokens), 0) as total_input_tokens,
             COALESCE(SUM(output_tokens), 0) as total_output_tokens
      FROM usage_logs WHERE user_id = ?
    `)
    .get(userId);
  const byDay = db
    .prepare(`
      SELECT substr(created_at, 1, 10) as day,
             COUNT(*) as requests,
             COALESCE(SUM(input_tokens + output_tokens), 0) as tokens
      FROM usage_logs
      WHERE user_id = ?
      GROUP BY substr(created_at, 1, 10)
      ORDER BY day DESC
      LIMIT 14
    `)
    .all(userId) as Array<{ day: string; requests: number; tokens: number }>;

  res.json({
    usedToday,
    dailyLimit: req.user!.daily_request_limit,
    totals,
    byDay: byDay.reverse(),
    recent,
    sandboxTimeoutMs: CONFIG.sandboxTimeoutMs,
    maxUploadMb: CONFIG.maxUploadMb,
  });
});

settingsRouter.get('/export', (req, res) => {
  const userId = req.user!.id;
  const payload = {
    exportedAt: new Date().toISOString(),
    user: req.user,
    projects: db.prepare('SELECT * FROM projects WHERE user_id = ?').all(userId),
    agents: db.prepare('SELECT * FROM agents WHERE user_id = ?').all(userId),
    conversations: db.prepare('SELECT * FROM conversations WHERE user_id = ?').all(userId),
    messages: db.prepare('SELECT * FROM messages WHERE user_id = ?').all(userId),
    memories: db.prepare('SELECT * FROM memories WHERE user_id = ?').all(userId),
    tasks: db.prepare('SELECT * FROM tasks WHERE user_id = ?').all(userId),
    research: db.prepare('SELECT * FROM research_sessions WHERE user_id = ?').all(userId),
  };
  res.setHeader('Content-Disposition', 'attachment; filename="ascend-user-export.json"');
  res.json(payload);
});
