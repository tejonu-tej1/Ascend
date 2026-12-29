import { Router } from 'express';
import { z } from 'zod';
import { db } from '../lib/db.js';
import { newId } from '../lib/crypto.js';
import { requireAuth } from '../lib/auth.js';
import { runAutonomousTask, pauseTask, resumeTask, cancelTask, decideTaskApproval, taskEvents } from '../lib/orchestrator.js';

export const tasksRouter = Router();
tasksRouter.use(requireAuth);

tasksRouter.get('/', (req, res) => {
  const rows = db
    .prepare(`
      SELECT t.*,
             (SELECT COUNT(*) FROM task_steps s WHERE s.task_id = t.id) as step_count,
             (SELECT COUNT(*) FROM task_steps s WHERE s.task_id = t.id AND s.status = 'completed') as completed_steps,
             (SELECT COUNT(*) FROM task_approvals a WHERE a.task_id = t.id AND a.status = 'pending') as pending_approvals
      FROM tasks t
      WHERE t.user_id = ?
      ORDER BY t.created_at DESC
      LIMIT 60
    `)
    .all(req.user!.id);
  res.json({ tasks: rows });
});

tasksRouter.get('/:id', (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
    | Record<string, unknown>
    | undefined;
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  const steps = db.prepare('SELECT * FROM task_steps WHERE task_id = ? AND user_id = ? ORDER BY step_index ASC').all(req.params.id, req.user!.id);
  const approvals = db
    .prepare('SELECT * FROM task_approvals WHERE task_id = ? AND user_id = ? ORDER BY created_at DESC')
    .all(req.params.id, req.user!.id);
  const logs = db
    .prepare('SELECT * FROM task_logs WHERE task_id = ? AND user_id = ? ORDER BY created_at ASC LIMIT 250')
    .all(req.params.id, req.user!.id);

  res.json({
    task: {
      ...task,
      plan: JSON.parse(String(task.plan_json || '{}')),
      attached_doc_ids: JSON.parse(String(task.attached_doc_ids_json || '[]')),
    },
    steps,
    approvals,
    logs,
  });
});

tasksRouter.get('/:id/stream', (req, res) => {
  const task = db.prepare('SELECT id FROM tasks WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id);
  if (!task) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const onEvent = (evt: unknown) => {
    res.write(`data: ${JSON.stringify(evt)}\n\n`);
  };
  const channel = `task:${req.params.id}`;
  taskEvents.on(channel, onEvent);

  const heartbeat = setInterval(() => {
    res.write(': ping\n\n');
  }, 15000);

  res.on('close', () => {
    clearInterval(heartbeat);
    taskEvents.off(channel, onEvent);
  });
});

const createTaskSchema = z.object({
  title: z.string().min(2).max(140).optional(),
  objective: z.string().min(8).max(4000),
  projectId: z.string().nullable().optional(),
  model: z.string().default('auto'),
  attachedDocIds: z.array(z.string()).default([]),
});

tasksRouter.post('/', (req, res) => {
  const parsed = createTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid task objective.' });
    return;
  }
  const { objective, projectId, model, attachedDocIds } = parsed.data;
  const title = parsed.data.title?.trim() || objective.replace(/\s+/g, ' ').slice(0, 72);
  const now = new Date().toISOString();
  const id = newId('tsk');

  db.prepare(`
    INSERT INTO tasks (id, user_id, project_id, title, objective, status, model, plan_json, attached_doc_ids_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'pending', ?, '{}', ?, ?, ?)
  `).run(id, req.user!.id, projectId || null, title, objective, model, JSON.stringify(attachedDocIds), now, now);

  void runAutonomousTask(id, req.user!.id);
  res.status(201).json({ task: db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) });
});

tasksRouter.post('/:id/pause', (req, res) => {
  const ok = pauseTask(req.params.id, req.user!.id);
  res.status(ok ? 200 : 404).json({ ok });
});

tasksRouter.post('/:id/resume', (req, res) => {
  const ok = resumeTask(req.params.id, req.user!.id);
  res.status(ok ? 200 : 400).json({ ok });
});

tasksRouter.post('/:id/cancel', (req, res) => {
  const ok = cancelTask(req.params.id, req.user!.id);
  res.status(ok ? 200 : 404).json({ ok });
});

tasksRouter.post('/approvals/:approvalId', async (req, res) => {
  const { decision, note } = req.body as { decision: 'approved' | 'rejected'; note?: string };
  if (decision !== 'approved' && decision !== 'rejected') {
    res.status(400).json({ error: 'Decision must be "approved" or "rejected".' });
    return;
  }
  const result = await decideTaskApproval({
    approvalId: req.params.approvalId,
    userId: req.user!.id,
    decision,
    note,
  });
  res.status(result.ok ? 200 : 400).json(result);
});

tasksRouter.delete('/:id', (req, res) => {
  cancelTask(req.params.id, req.user!.id);
  const info = db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  res.json({ ok: true });
});
