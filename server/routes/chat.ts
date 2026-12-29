import { Router } from 'express';
import { z } from 'zod';
import { db } from '../lib/db.js';
import { newId } from '../lib/crypto.js';
import { requireAuth, checkDailyLimit, logUsage, buildUserContextBlocks } from '../lib/auth.js';
import { streamChatCompletion, listModelsForUser, ProviderNotConfiguredError } from '../lib/llm.js';

export const chatRouter = Router();
chatRouter.use(requireAuth);

chatRouter.get('/models', (req, res) => {
  res.json({ models: listModelsForUser(req.user!.id) });
});

chatRouter.get('/conversations', (req, res) => {
  const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
  const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';

  let sql = `
    SELECT c.*, a.name as agent_name, a.accent as agent_accent, p.name as project_name,
           (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) as message_count
    FROM conversations c
    LEFT JOIN agents a ON a.id = c.agent_id
    LEFT JOIN projects p ON p.id = c.project_id
    WHERE c.user_id = ?
  `;
  const params: (string | number)[] = [req.user!.id];
  if (projectId) {
    sql += ' AND c.project_id = ?';
    params.push(projectId);
  }
  if (search) {
    sql += ' AND c.title LIKE ?';
    params.push(`%${search}%`);
  }
  sql += ' ORDER BY c.updated_at DESC LIMIT 100';
  res.json({ conversations: db.prepare(sql).all(...params) });
});

chatRouter.post('/conversations', (req, res) => {
  const { title, agentId, model, projectId } = req.body as {
    title?: string;
    agentId?: string;
    model?: string;
    projectId?: string | null;
  };
  const now = new Date().toISOString();
  const id = newId('cnv');
  db.prepare(`
    INSERT INTO conversations (id, user_id, project_id, agent_id, title, model, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    req.user!.id,
    projectId || null,
    agentId || 'builtin_general',
    (title || 'New Conversation').slice(0, 120),
    model || req.user!.default_model || 'auto',
    now,
    now
  );
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
  res.status(201).json({ conversation: conv });
});

chatRouter.get('/conversations/:id', (req, res) => {
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const messages = db
    .prepare('SELECT * FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC')
    .all(req.params.id, req.user!.id) as Array<Record<string, unknown>>;

  res.json({
    conversation: conv,
    messages: messages.map((m) => ({
      ...m,
      attachments: JSON.parse(String(m.attachments_json || '[]')),
      metadata: JSON.parse(String(m.metadata_json || '{}')),
    })),
  });
});

chatRouter.patch('/conversations/:id', (req, res) => {
  const { title, projectId, agentId, model } = req.body as {
    title?: string;
    projectId?: string | null;
    agentId?: string;
    model?: string;
  };
  const existing = db.prepare('SELECT id FROM conversations WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id);
  if (!existing) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const updates: string[] = ['updated_at = ?'];
  const vals: (string | null)[] = [new Date().toISOString()];
  if (title !== undefined) {
    updates.push('title = ?');
    vals.push(title.slice(0, 120));
  }
  if (projectId !== undefined) {
    updates.push('project_id = ?');
    vals.push(projectId || null);
  }
  if (agentId !== undefined) {
    updates.push('agent_id = ?');
    vals.push(agentId);
  }
  if (model !== undefined) {
    updates.push('model = ?');
    vals.push(model);
  }
  vals.push(req.params.id, req.user!.id);
  db.prepare(`UPDATE conversations SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`).run(...vals);
  res.json({ conversation: db.prepare('SELECT * FROM conversations WHERE id = ?').get(req.params.id) });
});

chatRouter.delete('/conversations/:id', (req, res) => {
  const info = db.prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json({ ok: true });
});

const streamSchema = z.object({
  conversationId: z.string().optional(),
  message: z.string().min(1).max(32000),
  agentId: z.string().optional(),
  model: z.string().optional(),
  projectId: z.string().nullable().optional(),
  documentIds: z.array(z.string()).optional(),
  useMemory: z.boolean().optional(),
});

chatRouter.post('/stream', async (req, res) => {
  const parsed = streamSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid chat request.' });
    return;
  }

  const user = req.user!;
  const quota = checkDailyLimit(user);
  if (!quota.allowed) {
    logUsage({ userId: user.id, operation: 'chat', status: 'blocked', error: 'Daily limit reached' });
    res.status(429).json({
      error: `Daily request limit reached (${quota.used}/${quota.limit}). Adjust limit in Settings -> Usage.`,
      code: 'RATE_LIMIT',
    });
    return;
  }

  const { message, documentIds = [], useMemory = true } = parsed.data;
  const now = new Date().toISOString();
  let conversationId = parsed.data.conversationId;
  let agentId = parsed.data.agentId || 'builtin_general';
  let modelId = parsed.data.model || user.default_model || 'auto';
  let projectId: string | null = parsed.data.projectId ?? null;

  if (conversationId) {
    const existing = db
      .prepare('SELECT id, agent_id, model, project_id FROM conversations WHERE id = ? AND user_id = ?')
      .get(conversationId, user.id) as { id: string; agent_id: string; model: string; project_id: string | null } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (!parsed.data.agentId) agentId = existing.agent_id;
    if (!parsed.data.model) modelId = existing.model;
    if (parsed.data.projectId === undefined) projectId = existing.project_id;
    db.prepare('UPDATE conversations SET agent_id = ?, model = ?, project_id = ?, updated_at = ? WHERE id = ?').run(
      agentId,
      modelId,
      projectId,
      now,
      conversationId
    );
  } else {
    conversationId = newId('cnv');
    const title = message.replace(/\s+/g, ' ').trim().slice(0, 64) || 'New Conversation';
    db.prepare(`
      INSERT INTO conversations (id, user_id, project_id, agent_id, title, model, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(conversationId, user.id, projectId, agentId, title, modelId, now, now);
  }

  const agent = db
    .prepare('SELECT * FROM agents WHERE id = ? AND (is_builtin = 1 OR user_id = ?)')
    .get(agentId, user.id) as
    | {
        id: string;
        name: string;
        system_instructions: string;
        model: string;
        knowledge_doc_ids_json: string;
        constraints_json: string;
      }
    | undefined;

  const agentModel = parsed.data.model && parsed.data.model !== 'auto' ? parsed.data.model : agent?.model && agent.model !== 'auto' ? agent.model : modelId;
  const agentDocs = JSON.parse(agent?.knowledge_doc_ids_json || '[]') as string[];
  const mergedDocIds = [...new Set([...documentIds, ...agentDocs])];

  // Store user message immediately so conversation history persists even if provider is not configured
  const userMsgId = newId('msg');
  const attachmentsMeta = mergedDocIds.length
    ? (db
        .prepare(`SELECT id, original_name, ext FROM documents WHERE user_id = ? AND id IN (${mergedDocIds.map(() => '?').join(',')})`)
        .all(user.id, ...mergedDocIds) as Array<{ id: string; original_name: string; ext: string }>)
    : [];

  db.prepare(`
    INSERT INTO messages (id, conversation_id, user_id, role, content, agent_id, model, attachments_json, metadata_json, created_at)
    VALUES (?, ?, ?, 'user', ?, ?, ?, ?, '{}', ?)
  `).run(userMsgId, conversationId, user.id, message, agentId, agentModel, JSON.stringify(attachmentsMeta), now);

  // Set up SSE headers
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  sendEvent('meta', { conversationId, userMessageId: userMsgId, agentId, agentName: agent?.name || 'General Assistant' });

  const abortCtrl = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) abortCtrl.abort();
  });

  const ctx = buildUserContextBlocks({
    userId: user.id,
    projectId,
    documentIds: mergedDocIds,
    memoryEnabled: Boolean(user.memory_enabled),
    includeMemories: useMemory,
  });

  const systemSections = [
    agent?.system_instructions || 'You are ASCEND General Assistant.',
    ctx.projectContext ? `## Project Context\n${ctx.projectContext}` : '',
    ctx.memoryContext ? `## User-Controlled Persistent Memory\n${ctx.memoryContext}` : '',
    ctx.documentContext ? `## Attached Document Extracts\n${ctx.documentContext}` : '',
  ].filter(Boolean);

  const historyRows = db
    .prepare(`SELECT role, content FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC LIMIT 30`)
    .all(conversationId, user.id) as Array<{ role: 'user' | 'assistant'; content: string }>;

  let constraints: { temperature?: number } = {};
  try {
    constraints = JSON.parse(agent?.constraints_json || '{}');
  } catch {
    constraints = {};
  }

  let assistantText = '';
  let usedProvider = '';
  let usedModel = agentModel;
  let inputTokens = 0;
  let outputTokens = 0;

  try {
    for await (const chunk of streamChatCompletion({
      userId: user.id,
      modelId: agentModel,
      messages: [{ role: 'system', content: systemSections.join('\n\n') }, ...historyRows],
      temperature: constraints.temperature ?? 0.4,
      signal: abortCtrl.signal,
    })) {
      usedProvider = chunk.provider;
      usedModel = `${chunk.provider}:${chunk.model}`;
      inputTokens = chunk.inputTokens;
      outputTokens = chunk.outputTokens;
      if (chunk.delta) {
        assistantText += chunk.delta;
        sendEvent('delta', { text: chunk.delta });
      }
    }

    const assistantMsgId = newId('msg');
    const doneAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO messages (id, conversation_id, user_id, role, content, agent_id, model, attachments_json, metadata_json, created_at)
      VALUES (?, ?, ?, 'assistant', ?, ?, ?, '[]', ?, ?)
    `).run(
      assistantMsgId,
      conversationId,
      user.id,
      assistantText,
      agentId,
      usedModel,
      JSON.stringify({ inputTokens, outputTokens, provider: usedProvider, docsUsed: ctx.docNames }),
      doneAt
    );
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(doneAt, conversationId);

    logUsage({
      userId: user.id,
      provider: usedProvider,
      model: usedModel,
      operation: 'chat',
      inputTokens,
      outputTokens,
      status: 'ok',
    });

    sendEvent('done', {
      conversationId,
      messageId: assistantMsgId,
      model: usedModel,
      inputTokens,
      outputTokens,
    });
  } catch (err) {
    if (abortCtrl.signal.aborted) {
      res.end();
      return;
    }
    const isMissing = err instanceof ProviderNotConfiguredError;
    const msg = err instanceof Error ? err.message : String(err);
    logUsage({
      userId: user.id,
      provider: isMissing ? err.provider : usedProvider || undefined,
      model: usedModel,
      operation: 'chat',
      status: 'error',
      error: msg,
    });
    sendEvent('error', {
      code: isMissing ? 'PROVIDER_NOT_CONFIGURED' : 'MODEL_ERROR',
      message: msg,
    });
  } finally {
    res.end();
  }
});
