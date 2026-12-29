import { EventEmitter } from 'node:events';
import { db } from './db.js';
import { newId } from './crypto.js';
import { generateText, ProviderNotConfiguredError } from './llm.js';
import { multiSourceWebSearch, fetchPageSafely, assertSafePublicUrl } from './research.js';
import { runInSandbox } from './sandbox.js';
import { computeDatasetStats } from './data.js';
import { buildUserContextBlocks, logUsage } from './auth.js';

export const taskEvents = new EventEmitter();
taskEvents.setMaxListeners(100);

interface TaskControl {
  abort: AbortController;
  paused: boolean;
  cancelled: boolean;
}

const activeControls = new Map<string, TaskControl>();

function emitTaskUpdate(taskId: string, event: string, payload: unknown) {
  taskEvents.emit(`task:${taskId}`, { event, payload, timestamp: new Date().toISOString() });
}

function logTask(taskId: string, userId: string, level: 'info' | 'warn' | 'error' | 'tool', message: string, stepId?: string, data?: unknown) {
  const now = new Date().toISOString();
  const id = newId('tlog');
  db.prepare(`
    INSERT INTO task_logs (id, task_id, user_id, step_id, level, message, data_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, taskId, userId, stepId || null, level, message, JSON.stringify(data || {}), now);
  emitTaskUpdate(taskId, 'log', { id, task_id: taskId, step_id: stepId || null, level, message, data: data || {}, created_at: now });
}

function setTaskStatus(taskId: string, status: string, extra?: { error?: string | null; validationReport?: string; finalDeliverable?: string; completed?: boolean }) {
  const now = new Date().toISOString();
  const fields: string[] = ['status = ?', 'updated_at = ?'];
  const vals: (string | number | null)[] = [status, now];
  if (extra && 'error' in extra) {
    fields.push('error = ?');
    vals.push(extra.error ?? null);
  }
  if (extra?.validationReport !== undefined) {
    fields.push('validation_report = ?');
    vals.push(extra.validationReport);
  }
  if (extra?.finalDeliverable !== undefined) {
    fields.push('final_deliverable = ?');
    vals.push(extra.finalDeliverable);
  }
  if (extra?.completed) {
    fields.push('completed_at = ?');
    vals.push(now);
  }
  vals.push(taskId);
  db.prepare(`UPDATE tasks SET ${fields.join(', ')} WHERE id = ?`).run(...vals);
  emitTaskUpdate(taskId, 'status', { status, updated_at: now, ...extra });
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text.trim();
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) return null;
  try {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function pauseTask(taskId: string, userId: string): boolean {
  const row = db.prepare('SELECT id, status FROM tasks WHERE id = ? AND user_id = ?').get(taskId, userId) as { id: string; status: string } | undefined;
  if (!row) return false;
  const ctrl = activeControls.get(taskId);
  if (ctrl) ctrl.paused = true;
  if (['running', 'planning', 'validating', 'pending'].includes(row.status)) {
    setTaskStatus(taskId, 'paused');
    logTask(taskId, userId, 'warn', 'Task execution paused by user.');
  }
  return true;
}

export function cancelTask(taskId: string, userId: string): boolean {
  const row = db.prepare('SELECT id, status FROM tasks WHERE id = ? AND user_id = ?').get(taskId, userId) as { id: string; status: string } | undefined;
  if (!row) return false;
  const ctrl = activeControls.get(taskId);
  if (ctrl) {
    ctrl.cancelled = true;
    ctrl.abort.abort();
  }
  setTaskStatus(taskId, 'cancelled', { completed: true });
  db.prepare(`UPDATE task_steps SET status = 'cancelled' WHERE task_id = ? AND status IN ('pending', 'running', 'awaiting_approval')`).run(taskId);
  db.prepare(`UPDATE task_approvals SET status = 'rejected', decision_note = 'Task cancelled', decided_at = ? WHERE task_id = ? AND status = 'pending'`).run(
    new Date().toISOString(),
    taskId
  );
  logTask(taskId, userId, 'warn', 'Task cancelled by user.');
  return true;
}

export function resumeTask(taskId: string, userId: string): boolean {
  const row = db.prepare('SELECT id, status FROM tasks WHERE id = ? AND user_id = ?').get(taskId, userId) as { id: string; status: string } | undefined;
  if (!row) return false;
  if (!['paused', 'failed'].includes(row.status)) return false;
  const ctrl = activeControls.get(taskId);
  if (ctrl) ctrl.paused = false;
  logTask(taskId, userId, 'info', 'Resuming task execution...');
  void runAutonomousTask(taskId, userId);
  return true;
}

export async function decideTaskApproval(params: {
  approvalId: string;
  userId: string;
  decision: 'approved' | 'rejected';
  note?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const approval = db
    .prepare('SELECT * FROM task_approvals WHERE id = ? AND user_id = ?')
    .get(params.approvalId, params.userId) as
    | { id: string; task_id: string; step_id: string; action_type: string; summary: string; payload_json: string; status: string }
    | undefined;
  if (!approval) return { ok: false, error: 'Approval request not found.' };
  if (approval.status !== 'pending') return { ok: false, error: 'Approval already decided.' };

  const now = new Date().toISOString();
  db.prepare(`UPDATE task_approvals SET status = ?, decision_note = ?, decided_at = ? WHERE id = ?`).run(
    params.decision,
    params.note || '',
    now,
    approval.id
  );

  if (params.decision === 'rejected') {
    db.prepare(`UPDATE task_steps SET status = 'skipped', output = ?, completed_at = ? WHERE id = ?`).run(
      `Skipped because user rejected consequential action: ${params.note || 'No reason provided.'}`,
      now,
      approval.step_id
    );
    logTask(approval.task_id, params.userId, 'warn', `User rejected action "${approval.action_type}". Step skipped.`, approval.step_id);
  } else {
    db.prepare(`UPDATE task_steps SET status = 'approved' WHERE id = ?`).run(approval.step_id);
    logTask(approval.task_id, params.userId, 'info', `User approved consequential action "${approval.action_type}". Resuming execution.`, approval.step_id);
  }

  emitTaskUpdate(approval.task_id, 'approval_decided', { approvalId: approval.id, decision: params.decision });
  void runAutonomousTask(approval.task_id, params.userId);
  return { ok: true };
}

async function executeAuthorizedTool(params: {
  userId: string;
  toolName: string;
  toolInput: Record<string, unknown>;
  attachedDocIds: string[];
}): Promise<{ ok: boolean; output: string; data?: unknown }> {
  const { userId, toolName, toolInput, attachedDocIds } = params;

  switch (toolName) {
    case 'web_search': {
      const query = String(toolInput.query || '').trim();
      if (!query) return { ok: false, output: 'Missing search query.' };
      const { results, enginesUsed, warnings } = await multiSourceWebSearch(userId, query, 6);
      if (results.length === 0) {
        return {
          ok: false,
          output: `No search results retrieved. Engines tried: ${enginesUsed.join(', ') || 'none'}. ${warnings.join(' | ')}`,
        };
      }
      const formatted = results
        .map((r, i) => `${i + 1}. **${r.title}** (${r.domain}, via ${r.engine})\n   URL: ${r.url}\n   Snippet: ${r.snippet}`)
        .join('\n\n');
      return { ok: true, output: formatted, data: { results, enginesUsed, warnings } };
    }

    case 'fetch_url': {
      const url = String(toolInput.url || '').trim();
      if (!url) return { ok: false, output: 'Missing URL.' };
      const page = await fetchPageSafely(url, 8000);
      if (page.accessStatus !== 'fetched' && page.accessStatus !== 'snippet_only') {
        return { ok: false, output: `Could not fetch ${url} (${page.accessStatus}): ${page.error || 'unknown error'}` };
      }
      return { ok: true, output: `Title: ${page.title}\nURL: ${page.url}\nStatus: HTTP ${page.httpStatus}\n\n${page.content}`, data: page };
    }

    case 'read_document': {
      const targetId = String(toolInput.documentId || attachedDocIds[0] || '').trim();
      if (!targetId) return { ok: false, output: 'No document attached or specified.' };
      const doc = db
        .prepare('SELECT id, original_name, ext, extracted_text FROM documents WHERE id = ? AND user_id = ?')
        .get(targetId, userId) as { id: string; original_name: string; ext: string; extracted_text: string } | undefined;
      if (!doc) return { ok: false, output: 'Specified document not found or unauthorized.' };
      return {
        ok: true,
        output: `Document: ${doc.original_name} (${doc.ext.toUpperCase()})\n\n${doc.extracted_text.slice(0, 12000)}`,
      };
    }

    case 'compare_documents': {
      if (attachedDocIds.length < 2) {
        return { ok: false, output: 'At least 2 attached documents are required for comparison.' };
      }
      const placeholders = attachedDocIds.slice(0, 4).map(() => '?').join(',');
      const docs = db
        .prepare(`SELECT id, original_name, extracted_text FROM documents WHERE user_id = ? AND id IN (${placeholders})`)
        .all(userId, ...attachedDocIds.slice(0, 4)) as Array<{ id: string; original_name: string; extracted_text: string }>;
      const combined = docs.map((d) => `### ${d.original_name}\n${d.extracted_text.slice(0, 6000)}`).join('\n\n---\n\n');
      return { ok: true, output: combined };
    }

    case 'extract_tables': {
      const targetId = String(toolInput.documentId || attachedDocIds[0] || '').trim();
      if (!targetId) return { ok: false, output: 'No document specified for table extraction.' };
      const doc = db
        .prepare('SELECT original_name, tables_json FROM documents WHERE id = ? AND user_id = ?')
        .get(targetId, userId) as { original_name: string; tables_json: string } | undefined;
      if (!doc) return { ok: false, output: 'Document not found.' };
      const tables = JSON.parse(doc.tables_json || '[]') as Array<{ name: string; headers: string[]; rows: string[][] }>;
      if (tables.length === 0) return { ok: true, output: `No structured tables found in ${doc.original_name}.` };
      const out = tables
        .map((t) => `Table "${t.name}" (${t.rows.length} rows): Headers=[${t.headers.join(', ')}]\n` + t.rows.slice(0, 20).map((r) => r.join(' | ')).join('\n'))
        .join('\n\n');
      return { ok: true, output: out, data: tables };
    }

    case 'analyze_dataset': {
      const dsId = String(toolInput.datasetId || '').trim();
      const row = dsId
        ? (db.prepare('SELECT name, columns_json, rows_json FROM datasets WHERE id = ? AND user_id = ?').get(dsId, userId) as
            | { name: string; columns_json: string; rows_json: string }
            | undefined)
        : (db.prepare('SELECT name, columns_json, rows_json FROM datasets WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1').get(userId) as
            | { name: string; columns_json: string; rows_json: string }
            | undefined);
      if (!row) return { ok: false, output: 'No dataset available in Data Intelligence.' };
      const cols = JSON.parse(row.columns_json || '[]') as string[];
      const rows = JSON.parse(row.rows_json || '[]') as Array<Record<string, unknown>>;
      const stats = computeDatasetStats(cols, rows);
      return { ok: true, output: `Dataset: ${row.name}\n${JSON.stringify(stats, null, 2).slice(0, 10000)}`, data: stats };
    }

    case 'run_sandbox_code': {
      const language = toolInput.language === 'python' ? 'python' : 'javascript';
      const code = String(toolInput.code || '').trim();
      if (!code) return { ok: false, output: 'No code supplied for sandbox execution.' };
      const result = await runInSandbox({ language, code });
      const text = `Sandbox (${result.language}, exit=${result.exitCode}, ${result.durationMs}ms):\nSTDOUT:\n${result.stdout || '(empty)'}\nSTDERR:\n${result.stderr || '(empty)'}`;
      return { ok: result.exitCode === 0 && !result.timedOut, output: text, data: result };
    }

    case 'search_memories': {
      const mems = db
        .prepare('SELECT category, title, content FROM memories WHERE user_id = ? AND enabled = 1 ORDER BY updated_at DESC LIMIT 15')
        .all(userId) as Array<{ category: string; title: string; content: string }>;
      if (mems.length === 0) return { ok: true, output: 'No enabled persistent memories found.' };
      return { ok: true, output: mems.map((m) => `- [${m.category}] ${m.title}: ${m.content}`).join('\n') };
    }

    case 'save_memory': {
      const title = String(toolInput.title || 'Task Insight').slice(0, 120);
      const content = String(toolInput.content || '').slice(0, 1000);
      const category = String(toolInput.category || 'note').slice(0, 40);
      if (!content) return { ok: false, output: 'Missing memory content.' };
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO memories (id, user_id, category, title, content, source, enabled, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'autonomous_task', 1, ?, ?)
      `).run(newId('mem'), userId, category, title, content, now, now);
      return { ok: true, output: `Saved approved memory: "${title}".` };
    }

    case 'http_webhook': {
      const url = String(toolInput.url || '').trim();
      if (!url) return { ok: false, output: 'Missing target webhook URL.' };
      await assertSafePublicUrl(url);
      const payload = toolInput.payload ?? { source: 'ascend', timestamp: new Date().toISOString() };
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'ASCEND-Automation/1.0' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });
      const text = (await res.text().catch(() => '')).slice(0, 1000);
      return {
        ok: res.ok,
        output: `Outbound webhook POST ${url} returned HTTP ${res.status}.\nResponse: ${text || '(empty)'}`,
      };
    }

    case 'create_report': {
      return { ok: true, output: 'Report assembly authorized for synthesis step.' };
    }

    default:
      return { ok: false, output: `Unknown or unauthorized tool: ${toolName}` };
  }
}

export async function runAutonomousTask(taskId: string, userId: string): Promise<void> {
  if (activeControls.has(taskId)) return; // already executing

  const task = db
    .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
    .get(taskId, userId) as
    | {
        id: string;
        user_id: string;
        project_id: string | null;
        title: string;
        objective: string;
        status: string;
        model: string;
        plan_json: string;
        attached_doc_ids_json: string;
      }
    | undefined;
  if (!task) return;

  const user = db.prepare('SELECT memory_enabled FROM users WHERE id = ?').get(userId) as { memory_enabled: number } | undefined;
  const ctrl: TaskControl = { abort: new AbortController(), paused: false, cancelled: false };
  activeControls.set(taskId, ctrl);

  try {
    const attachedDocIds = JSON.parse(task.attached_doc_ids_json || '[]') as string[];
    const availableAgents = db
      .prepare('SELECT id, slug, name, description, tools_json FROM agents WHERE is_builtin = 1 OR user_id = ?')
      .all(userId) as Array<{ id: string; slug: string; name: string; description: string; tools_json: string }>;

    const ctx = buildUserContextBlocks({
      userId,
      projectId: task.project_id,
      documentIds: attachedDocIds,
      memoryEnabled: Boolean(user?.memory_enabled),
    });

    // Stage 1-4: Plan if no steps exist yet
    let steps = db
      .prepare('SELECT * FROM task_steps WHERE task_id = ? ORDER BY step_index ASC')
      .all(taskId) as Array<{
      id: string;
      step_index: number;
      title: string;
      description: string;
      agent_id: string;
      agent_name: string;
      tool_name: string | null;
      tool_input_json: string;
      requires_approval: number;
      status: string;
      output: string;
    }>;

    if (steps.length === 0) {
      setTaskStatus(taskId, 'planning', { error: null });
      logTask(taskId, userId, 'info', 'Analyzing objective, identifying required agents, and generating execution plan...');

      const agentCatalogText = availableAgents
        .map((a) => `- id: "${a.id}", name: "${a.name}", tools: ${a.tools_json} — ${a.description}`)
        .join('\n');

      const plannerPrompt = `You are ASCEND Autonomous Planner. Break the user objective into a practical 3 to 6 step multi-agent execution plan.

Available agents:
${agentCatalogText}

Available tool names (optional per step, use null if pure reasoning):
web_search, fetch_url, read_document, compare_documents, extract_tables, analyze_dataset, run_sandbox_code, search_memories, save_memory, create_report, http_webhook

Consequential rules:
- Set requires_approval: true ONLY for external/persistent actions (http_webhook, save_memory).
- Never invent URLs or document IDs. For web_search provide { "query": "..." }. For run_sandbox_code provide { "language": "javascript"|"python", "code": "..." }.

${ctx.projectContext ? `Project context:\n${ctx.projectContext}\n` : ''}
${ctx.docNames.length ? `Attached documents: ${ctx.docNames.join(', ')}\n` : ''}

User objective:
${task.objective}

Respond STRICTLY with JSON matching:
{
  "summary": "Brief understanding of the objective",
  "required_agents": ["agent name"],
  "steps": [
    {
      "title": "Short step title",
      "description": "What this step must accomplish",
      "agent_id": "id from available agents",
      "tool_name": "tool name or null",
      "tool_input": {},
      "requires_approval": false
    }
  ]
}`;

      const planRes = await generateText({
        userId,
        modelId: task.model,
        messages: [{ role: 'user', content: plannerPrompt }],
        temperature: 0.2,
        maxTokens: 2048,
        signal: ctrl.abort.signal,
      });

      logUsage({
        userId,
        provider: planRes.provider,
        model: planRes.model,
        operation: 'autonomous_plan',
        inputTokens: planRes.inputTokens,
        outputTokens: planRes.outputTokens,
        status: 'ok',
      });

      const parsed = extractJsonObject(planRes.text);
      const rawSteps = Array.isArray(parsed?.steps) ? (parsed!.steps as Array<Record<string, unknown>>) : [];
      if (rawSteps.length === 0) {
        throw new Error('Planner did not return valid structured steps. Please retry or clarify the objective.');
      }

      db.prepare('UPDATE tasks SET plan_json = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(parsed || {}),
        new Date().toISOString(),
        taskId
      );

      const insertStep = db.prepare(`
        INSERT INTO task_steps (
          id, task_id, user_id, step_index, title, description, agent_id, agent_name,
          tool_name, tool_input_json, requires_approval, status, output
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '')
      `);

      rawSteps.slice(0, 8).forEach((s, idx) => {
        const requestedAgentId = String(s.agent_id || 'builtin_general');
        const matched = availableAgents.find((a) => a.id === requestedAgentId) || availableAgents[0];
        const toolName = s.tool_name && typeof s.tool_name === 'string' && s.tool_name !== 'null' ? s.tool_name : null;
        const requiresApproval = Boolean(s.requires_approval) || toolName === 'http_webhook' || toolName === 'save_memory';
        insertStep.run(
          newId('stp'),
          taskId,
          userId,
          idx + 1,
          String(s.title || `Step ${idx + 1}`).slice(0, 140),
          String(s.description || '').slice(0, 1000),
          matched?.id || 'builtin_general',
          matched?.name || 'General Assistant',
          toolName,
          JSON.stringify(s.tool_input || {}),
          requiresApproval ? 1 : 0
        );
      });

      steps = db.prepare('SELECT * FROM task_steps WHERE task_id = ? ORDER BY step_index ASC').all(taskId) as typeof steps;
      emitTaskUpdate(taskId, 'plan', { plan: parsed, steps });
      logTask(taskId, userId, 'info', `Created plan with ${steps.length} subtasks across assigned agents.`);
    }

    // Stage 5-6: Execute subtasks sequentially
    setTaskStatus(taskId, 'running', { error: null });
    const stepOutputs: string[] = [];

    for (const step of steps) {
      if (ctrl.cancelled) return;
      if (ctrl.paused) {
        setTaskStatus(taskId, 'paused');
        return;
      }

      if (step.status === 'completed' || step.status === 'skipped') {
        if (step.output) stepOutputs.push(`## Step ${step.step_index}: ${step.title} (${step.agent_name})\n${step.output}`);
        continue;
      }

      // Check approval gate for consequential actions
      if (step.requires_approval === 1 && step.status !== 'approved') {
        const existingApproval = db
          .prepare(`SELECT id, status FROM task_approvals WHERE step_id = ? ORDER BY created_at DESC LIMIT 1`)
          .get(step.id) as { id: string; status: string } | undefined;

        if (!existingApproval || existingApproval.status === 'pending') {
          if (!existingApproval) {
            const approvalId = newId('apr');
            db.prepare(`
              INSERT INTO task_approvals (id, task_id, step_id, user_id, action_type, summary, payload_json, status, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
            `).run(
              approvalId,
              taskId,
              step.id,
              userId,
              step.tool_name || 'consequential_action',
              `${step.agent_name} wants to run "${step.tool_name || step.title}": ${step.description}`,
              step.tool_input_json || '{}',
              new Date().toISOString()
            );
            emitTaskUpdate(taskId, 'approval_required', { approvalId, stepId: step.id });
          }
          db.prepare(`UPDATE task_steps SET status = 'awaiting_approval' WHERE id = ?`).run(step.id);
          setTaskStatus(taskId, 'awaiting_approval');
          logTask(taskId, userId, 'warn', `Paused at Step ${step.step_index} awaiting explicit user approval for "${step.tool_name || step.title}".`, step.id);
          return;
        }
      }

      const startMs = Date.now();
      const startedAt = new Date().toISOString();
      db.prepare(`UPDATE task_steps SET status = 'running', started_at = ?, error = NULL WHERE id = ?`).run(startedAt, step.id);
      emitTaskUpdate(taskId, 'step_update', { id: step.id, status: 'running', started_at: startedAt });
      logTask(taskId, userId, 'info', `Starting Step ${step.step_index}: ${step.title} [${step.agent_name}]`, step.id);

      let toolOutput = '';
      if (step.tool_name) {
        let toolInput: Record<string, unknown> = {};
        try {
          toolInput = JSON.parse(step.tool_input_json || '{}') as Record<string, unknown>;
        } catch {
          toolInput = {};
        }
        logTask(taskId, userId, 'tool', `Executing tool "${step.tool_name}"...`, step.id, toolInput);
        const toolRes = await executeAuthorizedTool({
          userId,
          toolName: step.tool_name,
          toolInput,
          attachedDocIds,
        });
        toolOutput = `[Tool: ${step.tool_name} | ok=${toolRes.ok}]\n${toolRes.output}`;
        logTask(
          taskId,
          userId,
          toolRes.ok ? 'tool' : 'warn',
          `Tool "${step.tool_name}" ${toolRes.ok ? 'succeeded' : 'reported an issue'}.`,
          step.id,
          { preview: toolRes.output.slice(0, 300) }
        );
      }

      const agentRow = db.prepare('SELECT system_instructions FROM agents WHERE id = ?').get(step.agent_id) as
        | { system_instructions: string }
        | undefined;

      const stepPrompt = [
        `Overall Objective: ${task.objective}`,
        `Your Assigned Subtask (Step ${step.step_index}): ${step.title}`,
        `Instructions: ${step.description}`,
        ctx.projectContext ? `Project Context:\n${ctx.projectContext}` : '',
        ctx.memoryContext ? `User Memory:\n${ctx.memoryContext}` : '',
        ctx.documentContext ? `Attached Document Extracts:\n${ctx.documentContext.slice(0, 12000)}` : '',
        stepOutputs.length ? `Previous Step Results:\n${stepOutputs.join('\n\n').slice(0, 10000)}` : '',
        toolOutput ? `Actual Tool Output (do not fabricate beyond this):\n${toolOutput.slice(0, 10000)}` : '',
        'Produce the accurate, verified result for this subtask. Be clear and cite only real URLs/data from the tool output or documents.',
      ]
        .filter(Boolean)
        .join('\n\n');

      const res = await generateText({
        userId,
        modelId: task.model,
        messages: [
          { role: 'system', content: agentRow?.system_instructions || 'You are an ASCEND specialized agent.' },
          { role: 'user', content: stepPrompt },
        ],
        temperature: 0.25,
        maxTokens: 2048,
        signal: ctrl.abort.signal,
      });

      logUsage({
        userId,
        provider: res.provider,
        model: res.model,
        operation: 'autonomous_step',
        inputTokens: res.inputTokens,
        outputTokens: res.outputTokens,
        status: 'ok',
      });

      const finalStepOutput = toolOutput ? `${res.text}\n\n<details><summary>Tool Output (${step.tool_name})</summary>\n\n\`\`\`\n${toolOutput.slice(0, 4000)}\n\`\`\`\n</details>` : res.text;
      const completedAt = new Date().toISOString();
      const durationMs = Date.now() - startMs;

      db.prepare(`UPDATE task_steps SET status = 'completed', output = ?, completed_at = ?, duration_ms = ? WHERE id = ?`).run(
        finalStepOutput,
        completedAt,
        durationMs,
        step.id
      );
      emitTaskUpdate(taskId, 'step_update', { id: step.id, status: 'completed', output: finalStepOutput, duration_ms: durationMs, completed_at: completedAt });
      logTask(taskId, userId, 'info', `Completed Step ${step.step_index} in ${durationMs}ms.`, step.id);
      stepOutputs.push(`## Step ${step.step_index}: ${step.title} (${step.agent_name})\n${res.text}`);
    }

    if (ctrl.cancelled) return;

    // Stage 7-8: Validate results & produce final deliverable
    setTaskStatus(taskId, 'validating');
    logTask(taskId, userId, 'info', 'Validating subtask results and synthesizing final deliverable...');

    const synthRes = await generateText({
      userId,
      modelId: task.model,
      messages: [
        {
          role: 'system',
          content:
            'You are ASCEND Executive Validator. Synthesize verified subtask outputs into a crisp, complete Markdown deliverable. Include a brief "## Validation Check" section noting what was verified, any gaps or failed tools, and zero fabricated claims.',
        },
        {
          role: 'user',
          content: `Original Objective:\n${task.objective}\n\nCompleted Subtask Outputs:\n${stepOutputs.join('\n\n---\n\n').slice(0, 22000)}`,
        },
      ],
      temperature: 0.2,
      maxTokens: 3072,
      signal: ctrl.abort.signal,
    });

    logUsage({
      userId,
      provider: synthRes.provider,
      model: synthRes.model,
      operation: 'autonomous_synthesis',
      inputTokens: synthRes.inputTokens,
      outputTokens: synthRes.outputTokens,
      status: 'ok',
    });

    const validationMatch = synthRes.text.match(/##\s*Validation Check[\s\S]*/i);
    setTaskStatus(taskId, 'completed', {
      finalDeliverable: synthRes.text,
      validationReport: validationMatch ? validationMatch[0] : 'Completed synthesis across all authorized subtasks.',
      completed: true,
    });
    logTask(taskId, userId, 'info', 'Autonomous task completed with validated deliverable.');
  } catch (err) {
    if (ctrl.cancelled) return;
    const message = err instanceof Error ? err.message : String(err);
    const isMissingProvider = err instanceof ProviderNotConfiguredError;
    setTaskStatus(taskId, 'failed', { error: message });
    logTask(taskId, userId, 'error', isMissingProvider ? `Configuration missing: ${message}` : `Execution failed: ${message}`);
    logUsage({ userId, operation: 'autonomous_task', status: 'error', error: message });
  } finally {
    activeControls.delete(taskId);
  }
}
