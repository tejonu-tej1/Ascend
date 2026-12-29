import { db } from './db.js';
import { newId } from './crypto.js';
import { generateText } from './llm.js';
import { runAutonomousTask } from './orchestrator.js';
import { logUsage } from './auth.js';

let schedulerHandle: NodeJS.Timeout | null = null;

export async function executeAutomation(automationId: string, triggerSource: 'manual' | 'schedule' | 'webhook'): Promise<{
  runId: string;
  status: string;
  output: string;
  error?: string;
}> {
  const auto = db.prepare('SELECT * FROM automations WHERE id = ?').get(automationId) as
    | {
        id: string;
        user_id: string;
        project_id: string | null;
        name: string;
        action_type: string;
        agent_id: string;
        prompt: string;
        model: string;
        interval_minutes: number | null;
      }
    | undefined;
  if (!auto) throw new Error('Automation not found');

  const runId = newId('arun');
  const now = new Date();
  db.prepare(`
    INSERT INTO automation_runs (id, automation_id, user_id, trigger_source, status, output, started_at)
    VALUES (?, ?, ?, ?, 'running', '', ?)
  `).run(runId, auto.id, auto.user_id, triggerSource, now.toISOString());

  let status = 'completed';
  let output = '';
  let errorMsg: string | undefined;

  try {
    if (auto.action_type === 'autonomous_task') {
      const taskId = newId('tsk');
      db.prepare(`
        INSERT INTO tasks (id, user_id, project_id, title, objective, status, model, plan_json, attached_doc_ids_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'pending', ?, '{}', '[]', ?, ?)
      `).run(taskId, auto.user_id, auto.project_id, `[Auto] ${auto.name}`, auto.prompt, auto.model || 'auto', now.toISOString(), now.toISOString());
      void runAutonomousTask(taskId, auto.user_id);
      output = `Dispatched autonomous task ${taskId}. Track live progress in Autonomous Tasks.`;
    } else {
      const agent = db.prepare('SELECT system_instructions FROM agents WHERE id = ?').get(auto.agent_id) as
        | { system_instructions: string }
        | undefined;
      const res = await generateText({
        userId: auto.user_id,
        modelId: auto.model || 'auto',
        messages: [
          { role: 'system', content: agent?.system_instructions || 'You are an ASCEND automation agent.' },
          { role: 'user', content: auto.prompt },
        ],
        temperature: 0.3,
        maxTokens: 1536,
      });
      output = res.text;
      logUsage({
        userId: auto.user_id,
        provider: res.provider,
        model: res.model,
        operation: 'automation_run',
        inputTokens: res.inputTokens,
        outputTokens: res.outputTokens,
        status: 'ok',
      });
    }
  } catch (err) {
    status = 'failed';
    errorMsg = err instanceof Error ? err.message : String(err);
    logUsage({ userId: auto.user_id, operation: 'automation_run', status: 'error', error: errorMsg });
  }

  const finished = new Date();
  db.prepare(`UPDATE automation_runs SET status = ?, output = ?, error = ?, completed_at = ? WHERE id = ?`).run(
    status,
    output,
    errorMsg || null,
    finished.toISOString(),
    runId
  );

  const nextRun =
    auto.interval_minutes && auto.interval_minutes >= 1
      ? new Date(finished.getTime() + auto.interval_minutes * 60 * 1000).toISOString()
      : null;

  db.prepare(`UPDATE automations SET last_run_at = ?, next_run_at = ?, updated_at = ? WHERE id = ?`).run(
    finished.toISOString(),
    nextRun,
    finished.toISOString(),
    auto.id
  );

  return { runId, status, output, error: errorMsg };
}

export function startAutomationScheduler() {
  if (schedulerHandle) return;
  schedulerHandle = setInterval(() => {
    const nowIso = new Date().toISOString();
    const due = db
      .prepare(`
        SELECT id FROM automations
        WHERE enabled = 1 AND trigger_type = 'interval' AND next_run_at IS NOT NULL AND next_run_at <= ?
        LIMIT 5
      `)
      .all(nowIso) as Array<{ id: string }>;

    for (const row of due) {
      void executeAutomation(row.id, 'schedule').catch(() => {
        // recorded in automation_runs
      });
    }
  }, 30000);
}

export function stopAutomationScheduler() {
  if (schedulerHandle) {
    clearInterval(schedulerHandle);
    schedulerHandle = null;
  }
}
