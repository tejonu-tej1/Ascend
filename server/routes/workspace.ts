import { Router } from 'express';
import { z } from 'zod';
import { db } from '../lib/db.js';
import { generateToken, newId } from '../lib/crypto.js';
import { requireAuth, logUsage, getTodayUsageCount } from '../lib/auth.js';
import { runInSandbox } from '../lib/sandbox.js';
import { computeDatasetStats, cleanDatasetRows } from '../lib/data.js';
import { generateText, listModelsForUser } from '../lib/llm.js';
import { executeAutomation } from '../lib/scheduler.js';

export const workspaceRouter = Router();

// Public webhook receiver for automations (authenticated via per-automation webhook_secret)
workspaceRouter.post('/webhooks/:automationId/:secret', async (req, res) => {
  const auto = db
    .prepare('SELECT id, webhook_secret, enabled FROM automations WHERE id = ?')
    .get(req.params.automationId) as { id: string; webhook_secret: string | null; enabled: number } | undefined;
  if (!auto || !auto.enabled || !auto.webhook_secret || auto.webhook_secret !== req.params.secret) {
    res.status(401).json({ error: 'Invalid webhook credentials or automation disabled.' });
    return;
  }
  try {
    const result = await executeAutomation(auto.id, 'webhook');
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

workspaceRouter.use(requireAuth);

// ===== OVERVIEW / HOME =====
workspaceRouter.get('/overview', (req, res) => {
  const userId = req.user!.id;
  const count = (sql: string) => Number((db.prepare(sql).get(userId) as { c: number })?.c || 0);
  const models = listModelsForUser(userId);
  const configuredProviders = [...new Set(models.filter((m) => m.configured).map((m) => m.provider))];

  res.json({
    counts: {
      conversations: count('SELECT COUNT(*) as c FROM conversations WHERE user_id = ?'),
      projects: count('SELECT COUNT(*) as c FROM projects WHERE user_id = ?'),
      customAgents: count('SELECT COUNT(*) as c FROM agents WHERE user_id = ? AND is_builtin = 0'),
      documents: count('SELECT COUNT(*) as c FROM documents WHERE user_id = ?'),
      tasks: count('SELECT COUNT(*) as c FROM tasks WHERE user_id = ?'),
      activeTasks: count(`SELECT COUNT(*) as c FROM tasks WHERE user_id = ? AND status IN ('pending','planning','running','validating','awaiting_approval')`),
      research: count('SELECT COUNT(*) as c FROM research_sessions WHERE user_id = ?'),
      automations: count('SELECT COUNT(*) as c FROM automations WHERE user_id = ?'),
      memories: count('SELECT COUNT(*) as c FROM memories WHERE user_id = ? AND enabled = 1'),
    },
    usageToday: getTodayUsageCount(userId),
    dailyLimit: req.user!.daily_request_limit,
    configuredProviders,
    recentConversations: db
      .prepare(`SELECT id, title, agent_id, model, updated_at FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 5`)
      .all(userId),
    recentTasks: db
      .prepare(`SELECT id, title, status, updated_at FROM tasks WHERE user_id = ? ORDER BY updated_at DESC LIMIT 5`)
      .all(userId),
  });
});

// ===== SANDBOX CODING =====
workspaceRouter.post('/sandbox/run', async (req, res) => {
  const { language, code, timeoutMs } = req.body as {
    language?: 'javascript' | 'python';
    code?: string;
    timeoutMs?: number;
  };
  if (language !== 'javascript' && language !== 'python') {
    res.status(400).json({ error: 'Language must be "javascript" or "python".' });
    return;
  }
  if (!code || typeof code !== 'string' || code.length > 50000) {
    res.status(400).json({ error: 'Provide valid source code (max 50KB).' });
    return;
  }
  const result = await runInSandbox({ language, code, timeoutMs });
  logUsage({ userId: req.user!.id, operation: `sandbox_${language}`, status: result.exitCode === 0 ? 'ok' : 'error' });
  res.json(result);
});

// ===== DATA INTELLIGENCE =====
workspaceRouter.get('/datasets', (req, res) => {
  const rows = db
    .prepare(`SELECT id, document_id, project_id, name, columns_json, stats_json, cleaned_from_id, created_at, updated_at FROM datasets WHERE user_id = ? ORDER BY updated_at DESC`)
    .all(req.user!.id) as Array<Record<string, unknown>>;
  res.json({
    datasets: rows.map((d) => ({
      id: d.id,
      document_id: d.document_id,
      project_id: d.project_id,
      name: d.name,
      columns: JSON.parse(String(d.columns_json || '[]')),
      stats: JSON.parse(String(d.stats_json || '{}')),
      cleaned_from_id: d.cleaned_from_id,
      created_at: d.created_at,
      updated_at: d.updated_at,
    })),
  });
});

workspaceRouter.get('/datasets/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM datasets WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Dataset not found.' });
    return;
  }
  res.json({
    dataset: {
      id: row.id,
      name: row.name,
      document_id: row.document_id,
      columns: JSON.parse(String(row.columns_json || '[]')),
      rows: JSON.parse(String(row.rows_json || '[]')),
      stats: JSON.parse(String(row.stats_json || '{}')),
      created_at: row.created_at,
    },
  });
});

workspaceRouter.post('/datasets/:id/clean', (req, res) => {
  const row = db.prepare('SELECT * FROM datasets WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Dataset not found.' });
    return;
  }
  const columns = JSON.parse(String(row.columns_json || '[]')) as string[];
  const rows = JSON.parse(String(row.rows_json || '[]')) as Array<Record<string, unknown>>;
  const { rows: cleaned, summary } = cleanDatasetRows(columns, rows, req.body || {});
  const stats = computeDatasetStats(columns, cleaned);
  const newDsId = newId('ds');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO datasets (id, user_id, document_id, project_id, name, columns_json, rows_json, stats_json, cleaned_from_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    newDsId,
    req.user!.id,
    (row.document_id as string | null) || null,
    (row.project_id as string | null) || null,
    `${String(row.name)} (Cleaned)`,
    JSON.stringify(columns),
    JSON.stringify(cleaned),
    JSON.stringify(stats),
    req.params.id,
    now,
    now
  );
  res.status(201).json({ datasetId: newDsId, summary, stats });
});

workspaceRouter.post('/datasets/:id/interpret', async (req, res) => {
  const row = db.prepare('SELECT name, stats_json FROM datasets WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
    | { name: string; stats_json: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Dataset not found.' });
    return;
  }
  const model = typeof req.body?.model === 'string' ? req.body.model : 'auto';
  try {
    const out = await generateText({
      userId: req.user!.id,
      modelId: model,
      messages: [
        {
          role: 'system',
          content:
            'You are ASCEND Data Analysis Agent. Interpret ONLY the actual computed statistics provided. Cite exact figures, flag data quality issues, strong correlations, and recommend concrete next analyses.',
        },
        {
          role: 'user',
          content: `Dataset: ${row.name}\n\nComputed Statistical Summary:\n${row.stats_json.slice(0, 18000)}`,
        },
      ],
      temperature: 0.2,
      maxTokens: 2048,
    });
    logUsage({
      userId: req.user!.id,
      provider: out.provider,
      model: out.model,
      operation: 'data_interpret',
      inputTokens: out.inputTokens,
      outputTokens: out.outputTokens,
      status: 'ok',
    });
    res.json({ report: out.text });
  } catch (err) {
    res.status(503).json({
      error: err instanceof Error ? err.message : String(err),
      code: (err as { code?: string }).code || 'MODEL_ERROR',
    });
  }
});

// ===== PROJECTS =====
const projectSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).default(''),
  instructions: z.string().max(4000).default(''),
  color: z.string().max(20).default('#7c3aed'),
});

workspaceRouter.get('/projects', (req, res) => {
  const projects = db
    .prepare(`
      SELECT p.*,
             (SELECT COUNT(*) FROM conversations c WHERE c.project_id = p.id) as conversation_count,
             (SELECT COUNT(*) FROM documents d WHERE d.project_id = p.id) as document_count,
             (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) as task_count
      FROM projects p WHERE p.user_id = ? ORDER BY p.updated_at DESC
    `)
    .all(req.user!.id);
  res.json({ projects });
});

workspaceRouter.post('/projects', (req, res) => {
  const parsed = projectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid project.' });
    return;
  }
  const now = new Date().toISOString();
  const id = newId('prj');
  db.prepare(`
    INSERT INTO projects (id, user_id, name, description, instructions, color, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.user!.id, parsed.data.name, parsed.data.description, parsed.data.instructions, parsed.data.color, now, now);
  res.status(201).json({ project: db.prepare('SELECT * FROM projects WHERE id = ?').get(id) });
});

workspaceRouter.put('/projects/:id', (req, res) => {
  const parsed = projectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid project data.' });
    return;
  }
  const info = db
    .prepare(`UPDATE projects SET name = ?, description = ?, instructions = ?, color = ?, updated_at = ? WHERE id = ? AND user_id = ?`)
    .run(parsed.data.name, parsed.data.description, parsed.data.instructions, parsed.data.color, new Date().toISOString(), req.params.id, req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.json({ project: db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id) });
});

workspaceRouter.delete('/projects/:id', (req, res) => {
  const info = db.prepare('DELETE FROM projects WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.json({ ok: true });
});

// ===== PERSISTENT MEMORY (USER-CONTROLLED) =====
const memorySchema = z.object({
  category: z.enum(['preference', 'fact', 'workflow', 'constraint', 'goal']).default('preference'),
  title: z.string().min(1).max(120),
  content: z.string().min(1).max(2000),
  enabled: z.boolean().default(true),
});

workspaceRouter.get('/memories', (req, res) => {
  const memories = db
    .prepare('SELECT * FROM memories WHERE user_id = ? ORDER BY updated_at DESC')
    .all(req.user!.id);
  res.json({ memoryEnabled: Boolean(req.user!.memory_enabled), memories });
});

workspaceRouter.post('/memories', (req, res) => {
  const parsed = memorySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid memory item.' });
    return;
  }
  const now = new Date().toISOString();
  const id = newId('mem');
  db.prepare(`
    INSERT INTO memories (id, user_id, category, title, content, source, enabled, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'manual', ?, ?, ?)
  `).run(id, req.user!.id, parsed.data.category, parsed.data.title, parsed.data.content, parsed.data.enabled ? 1 : 0, now, now);
  res.status(201).json({ memory: db.prepare('SELECT * FROM memories WHERE id = ?').get(id) });
});

workspaceRouter.patch('/memories/:id', (req, res) => {
  const { enabled, title, content, category } = req.body as {
    enabled?: boolean;
    title?: string;
    content?: string;
    category?: string;
  };
  const updates: string[] = ['updated_at = ?'];
  const vals: (string | number)[] = [new Date().toISOString()];
  if (enabled !== undefined) {
    updates.push('enabled = ?');
    vals.push(enabled ? 1 : 0);
  }
  if (title !== undefined) {
    updates.push('title = ?');
    vals.push(title.slice(0, 120));
  }
  if (content !== undefined) {
    updates.push('content = ?');
    vals.push(content.slice(0, 2000));
  }
  if (category !== undefined) {
    updates.push('category = ?');
    vals.push(category);
  }
  vals.push(req.params.id, req.user!.id);
  db.prepare(`UPDATE memories SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`).run(...vals);
  res.json({ ok: true });
});

workspaceRouter.delete('/memories/:id', (req, res) => {
  db.prepare('DELETE FROM memories WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
  res.json({ ok: true });
});

workspaceRouter.delete('/memories', (req, res) => {
  const info = db.prepare('DELETE FROM memories WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true, deleted: info.changes });
});

// ===== AUTOMATIONS =====
const autoSchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().max(400).default(''),
  trigger_type: z.enum(['manual', 'interval', 'webhook']).default('manual'),
  interval_minutes: z.number().int().min(1).max(10080).nullable().optional(),
  action_type: z.enum(['agent_prompt', 'autonomous_task']).default('agent_prompt'),
  agent_id: z.string().default('builtin_automation'),
  prompt: z.string().min(5).max(4000),
  model: z.string().default('auto'),
  project_id: z.string().nullable().optional(),
  enabled: z.boolean().default(true),
});

workspaceRouter.get('/automations', (req, res) => {
  const automations = db
    .prepare(`
      SELECT a.*, (SELECT COUNT(*) FROM automation_runs r WHERE r.automation_id = a.id) as run_count
      FROM automations a WHERE a.user_id = ? ORDER BY a.updated_at DESC
    `)
    .all(req.user!.id);
  const runs = db
    .prepare(`
      SELECT r.*, a.name as automation_name
      FROM automation_runs r
      JOIN automations a ON a.id = r.automation_id
      WHERE r.user_id = ?
      ORDER BY r.started_at DESC
      LIMIT 40
    `)
    .all(req.user!.id);
  res.json({ automations, runs });
});

workspaceRouter.post('/automations', (req, res) => {
  const parsed = autoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid automation.' });
    return;
  }
  const d = parsed.data;
  const now = new Date();
  const id = newId('aut');
  const webhookSecret = d.trigger_type === 'webhook' ? generateToken(16) : null;
  const nextRun =
    d.trigger_type === 'interval' && d.interval_minutes && d.enabled
      ? new Date(now.getTime() + d.interval_minutes * 60 * 1000).toISOString()
      : null;

  db.prepare(`
    INSERT INTO automations (
      id, user_id, project_id, name, description, trigger_type, interval_minutes, action_type,
      agent_id, prompt, model, enabled, webhook_secret, next_run_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    req.user!.id,
    d.project_id || null,
    d.name,
    d.description,
    d.trigger_type,
    d.interval_minutes || null,
    d.action_type,
    d.agent_id,
    d.prompt,
    d.model,
    d.enabled ? 1 : 0,
    webhookSecret,
    nextRun,
    now.toISOString(),
    now.toISOString()
  );
  res.status(201).json({ automation: db.prepare('SELECT * FROM automations WHERE id = ?').get(id) });
});

workspaceRouter.patch('/automations/:id', (req, res) => {
  const { enabled } = req.body as { enabled?: boolean };
  const auto = db.prepare('SELECT id, trigger_type, interval_minutes FROM automations WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
    | { id: string; trigger_type: string; interval_minutes: number | null }
    | undefined;
  if (!auto) {
    res.status(404).json({ error: 'Automation not found.' });
    return;
  }
  const isEnabled = enabled ? 1 : 0;
  const nextRun =
    isEnabled && auto.trigger_type === 'interval' && auto.interval_minutes
      ? new Date(Date.now() + auto.interval_minutes * 60 * 1000).toISOString()
      : null;
  db.prepare('UPDATE automations SET enabled = ?, next_run_at = ?, updated_at = ? WHERE id = ?').run(
    isEnabled,
    nextRun,
    new Date().toISOString(),
    auto.id
  );
  res.json({ ok: true });
});

workspaceRouter.post('/automations/:id/run', async (req, res) => {
  const existing = db.prepare('SELECT id FROM automations WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id);
  if (!existing) {
    res.status(404).json({ error: 'Automation not found.' });
    return;
  }
  const result = await executeAutomation(req.params.id, 'manual');
  res.json(result);
});

workspaceRouter.delete('/automations/:id', (req, res) => {
  db.prepare('DELETE FROM automations WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
  res.json({ ok: true });
});

// ===== UNIFIED HISTORY =====
workspaceRouter.get('/history', (req, res) => {
  const q = typeof req.query.q === 'string' ? `%${req.query.q.trim()}%` : '%';
  const userId = req.user!.id;
  res.json({
    conversations: db
      .prepare(`SELECT id, title, agent_id, model, updated_at, 'conversation' as kind FROM conversations WHERE user_id = ? AND title LIKE ? ORDER BY updated_at DESC LIMIT 50`)
      .all(userId, q),
    tasks: db
      .prepare(`SELECT id, title, status, updated_at, 'task' as kind FROM tasks WHERE user_id = ? AND (title LIKE ? OR objective LIKE ?) ORDER BY updated_at DESC LIMIT 50`)
      .all(userId, q, q),
    research: db
      .prepare(`SELECT id, query as title, status, updated_at, 'research' as kind FROM research_sessions WHERE user_id = ? AND query LIKE ? ORDER BY updated_at DESC LIMIT 50`)
      .all(userId, q),
    talkback: db
      .prepare(`SELECT id, title, active_persona, language, updated_at, 'talkback' as kind FROM talkback_sessions WHERE user_id = ? AND title LIKE ? ORDER BY updated_at DESC LIMIT 50`)
      .all(userId, q),
  });
});
