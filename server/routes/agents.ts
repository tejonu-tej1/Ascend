import { Router } from 'express';
import { z } from 'zod';
import { db } from '../lib/db.js';
import { newId } from '../lib/crypto.js';
import { requireAuth } from '../lib/auth.js';
import { TOOL_REGISTRY } from '../lib/seed.js';

export const agentsRouter = Router();
agentsRouter.use(requireAuth);

function formatAgent(row: Record<string, unknown>) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    category: row.category,
    system_instructions: row.system_instructions,
    model: row.model,
    tools: JSON.parse(String(row.tools_json || '[]')),
    capabilities: JSON.parse(String(row.capabilities_json || '[]')),
    knowledge_doc_ids: JSON.parse(String(row.knowledge_doc_ids_json || '[]')),
    permissions: JSON.parse(String(row.permissions_json || '{}')),
    constraints: JSON.parse(String(row.constraints_json || '{}')),
    is_builtin: Boolean(row.is_builtin),
    accent: row.accent,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

agentsRouter.get('/tools', (_req, res) => {
  res.json({ tools: TOOL_REGISTRY });
});

agentsRouter.get('/', (req, res) => {
  const rows = db
    .prepare('SELECT * FROM agents WHERE is_builtin = 1 OR user_id = ? ORDER BY is_builtin DESC, name ASC')
    .all(req.user!.id) as Array<Record<string, unknown>>;
  res.json({ agents: rows.map(formatAgent) });
});

const agentSchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().min(2).max(400),
  category: z.string().max(40).default('Custom'),
  system_instructions: z.string().min(10).max(8000),
  model: z.string().max(120).default('auto'),
  tools: z.array(z.string()).default([]),
  capabilities: z.array(z.string()).default([]),
  knowledge_doc_ids: z.array(z.string()).default([]),
  permissions: z.record(z.unknown()).default({}),
  constraints: z.record(z.unknown()).default({ maxSteps: 6, temperature: 0.3 }),
  accent: z.string().max(20).default('#7c3aed'),
});

agentsRouter.post('/', (req, res) => {
  const parsed = agentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid agent definition.' });
    return;
  }
  const d = parsed.data;
  const now = new Date().toISOString();
  const id = newId('agt');
  const slug = d.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50);

  db.prepare(`
    INSERT INTO agents (
      id, user_id, slug, name, description, category, system_instructions, model,
      tools_json, capabilities_json, knowledge_doc_ids_json, permissions_json,
      constraints_json, is_builtin, accent, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
  `).run(
    id,
    req.user!.id,
    slug || id,
    d.name,
    d.description,
    d.category,
    d.system_instructions,
    d.model,
    JSON.stringify(d.tools),
    JSON.stringify(d.capabilities),
    JSON.stringify(d.knowledge_doc_ids),
    JSON.stringify(d.permissions),
    JSON.stringify(d.constraints),
    d.accent,
    now,
    now
  );

  const row = db.prepare('SELECT * FROM agents WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({ agent: formatAgent(row) });
});

agentsRouter.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT id, is_builtin FROM agents WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
    | { id: string; is_builtin: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Custom agent not found.' });
    return;
  }
  const parsed = agentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid agent definition.' });
    return;
  }
  const d = parsed.data;
  db.prepare(`
    UPDATE agents SET
      name = ?, description = ?, category = ?, system_instructions = ?, model = ?,
      tools_json = ?, capabilities_json = ?, knowledge_doc_ids_json = ?,
      permissions_json = ?, constraints_json = ?, accent = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    d.name,
    d.description,
    d.category,
    d.system_instructions,
    d.model,
    JSON.stringify(d.tools),
    JSON.stringify(d.capabilities),
    JSON.stringify(d.knowledge_doc_ids),
    JSON.stringify(d.permissions),
    JSON.stringify(d.constraints),
    d.accent,
    new Date().toISOString(),
    req.params.id,
    req.user!.id
  );
  const row = db.prepare('SELECT * FROM agents WHERE id = ?').get(req.params.id) as Record<string, unknown>;
  res.json({ agent: formatAgent(row) });
});

agentsRouter.delete('/:id', (req, res) => {
  const info = db.prepare('DELETE FROM agents WHERE id = ? AND user_id = ? AND is_builtin = 0').run(req.params.id, req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Custom agent not found or cannot delete built-in agent.' });
    return;
  }
  res.json({ ok: true });
});
