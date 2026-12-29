import { useEffect, useState, type FormEvent } from 'react';
import { Play, Plus, Repeat, Trash2, Webhook } from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type { Agent, AutomationItem, AutomationRun } from '../lib/types';
import { PageHeader, StatusPill } from '../components/Ui';

export function AutomationsPage() {
  const [automations, setAutomations] = useState<AutomationItem[]>([]);
  const [runs, setRuns] = useState<AutomationRun[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState<'manual' | 'interval' | 'webhook'>('manual');
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [actionType, setActionType] = useState<'agent_prompt' | 'autonomous_task'>('agent_prompt');
  const [agentId, setAgentId] = useState('builtin_automation');
  const [prompt, setPrompt] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');

  const load = async () => {
    const [res, aRes] = await Promise.all([
      api<{ automations: AutomationItem[]; runs: AutomationRun[] }>('/api/automations'),
      api<{ agents: Agent[] }>('/api/agents'),
    ]);
    setAutomations(res.automations);
    setRuns(res.runs);
    setAgents(aRes.agents);
  };

  useEffect(() => {
    void load();
  }, []);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback('');
    await api('/api/automations', {
      method: 'POST',
      body: JSON.stringify({
        name,
        trigger_type: triggerType,
        interval_minutes: triggerType === 'interval' ? intervalMinutes : null,
        action_type: actionType,
        agent_id: agentId,
        prompt,
        enabled: true,
      }),
    });
    setName('');
    setPrompt('');
    await load();
  };

  const runNow = async (id: string) => {
    setRunningId(id);
    setFeedback('');
    try {
      const res = await api<{ status: string; error?: string }>(`/api/automations/${id}/run`, { method: 'POST' });
      setFeedback(res.status === 'failed' ? `Run failed: ${res.error}` : 'Automation executed and recorded in Run History.');
      await load();
    } finally {
      setRunningId(null);
    }
  };

  const toggle = async (a: AutomationItem) => {
    await api(`/api/automations/${a.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled: !a.enabled }),
    });
    await load();
  };

  const remove = async (id: string) => {
    await api(`/api/automations/${id}`, { method: 'DELETE' });
    await load();
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-6">
      <PageHeader
        title="Automations"
        subtitle="Create repeatable manual, scheduled interval, or signed-webhook workflows executed by specialized agents or the autonomous task runner."
      />

      <form onSubmit={create} className="glass-panel rounded-2xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-zinc-100">Create Automation</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Automation name"
            className="ascend-input rounded-xl px-3 py-2 text-xs"
          />
          <select value={triggerType} onChange={(e) => setTriggerType(e.target.value as typeof triggerType)} className="ascend-input rounded-xl px-3 py-2 text-xs">
            <option value="manual" className="bg-zinc-900">Manual trigger</option>
            <option value="interval" className="bg-zinc-900">Scheduled interval</option>
            <option value="webhook" className="bg-zinc-900">Inbound Webhook</option>
          </select>
          <select value={actionType} onChange={(e) => setActionType(e.target.value as typeof actionType)} className="ascend-input rounded-xl px-3 py-2 text-xs">
            <option value="agent_prompt" className="bg-zinc-900">Single Agent Run</option>
            <option value="autonomous_task" className="bg-zinc-900">Autonomous Multi-Step Task</option>
          </select>
          {triggerType === 'interval' ? (
            <input
              type="number"
              min={1}
              max={10080}
              value={intervalMinutes}
              onChange={(e) => setIntervalMinutes(Number(e.target.value))}
              className="ascend-input rounded-xl px-3 py-2 text-xs"
              placeholder="Every N minutes"
            />
          ) : (
            <select value={agentId} onChange={(e) => setAgentId(e.target.value)} className="ascend-input rounded-xl px-3 py-2 text-xs">
              {agents.map((a) => (
                <option key={a.id} value={a.id} className="bg-zinc-900">{a.name}</option>
              ))}
            </select>
          )}
        </div>
        <textarea
          required
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Instructions or objective executed on each trigger..."
          className="ascend-input w-full rounded-xl px-3 py-2 text-xs"
        />
        <div className="flex items-center justify-between gap-3">
          {feedback ? <span className="text-xs text-zinc-300">{feedback}</span> : <span />}
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add Automation
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {automations.map((a) => (
          <div key={a.id} className="glass-subtle rounded-2xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">{a.name}</h3>
                <div className="flex items-center gap-2 text-[11px] text-zinc-500 mt-0.5">
                  {a.trigger_type === 'webhook' ? <Webhook className="w-3 h-3" /> : <Repeat className="w-3 h-3" />}
                  <span className="capitalize">
                    {a.trigger_type}{a.interval_minutes ? ` (every ${a.interval_minutes}m)` : ''} · {a.action_type.replace('_', ' ')}
                  </span>
                </div>
              </div>
              <button type="button" onClick={() => void remove(a.id)} className="text-zinc-600 hover:text-rose-400 cursor-pointer">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-xs text-zinc-400 line-clamp-2">{a.prompt}</p>
            {a.trigger_type === 'webhook' && a.webhook_secret && (
              <div className="p-2 rounded-lg bg-black/40 border border-white/[0.06] font-mono text-[10px] text-cyan-300 break-all">
                POST /api/webhooks/{a.id}/{a.webhook_secret}
              </div>
            )}
            <div className="flex items-center justify-between pt-2 border-t border-white/[0.05]">
              <button
                type="button"
                onClick={() => void toggle(a)}
                className={`text-[11px] cursor-pointer ${a.enabled ? 'text-emerald-300' : 'text-zinc-500'}`}
              >
                {a.enabled ? 'Enabled' : 'Paused'} · {a.run_count ?? 0} runs
              </button>
              <button
                type="button"
                disabled={runningId === a.id}
                onClick={() => void runNow(a.id)}
                className="px-3 py-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-xs text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
              >
                <Play className="w-3 h-3" /> {runningId === a.id ? 'Running...' : 'Run Now'}
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="glass-subtle rounded-2xl p-5">
        <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500 mb-3">Execution History</h3>
        <div className="space-y-2.5 max-h-80 overflow-y-auto">
          {runs.map((r) => (
            <div key={r.id} className="p-3 rounded-xl bg-black/30 border border-white/[0.05] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-zinc-200">{r.automation_name}</span>
                  <span className="text-[10px] uppercase text-zinc-500">{r.trigger_source}</span>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill status={r.status} />
                  <span className="text-[10px] text-zinc-500">{formatRelativeTime(r.started_at)}</span>
                </div>
              </div>
              {r.error && <p className="text-xs text-rose-300">{r.error}</p>}
              {r.output && <p className="text-xs text-zinc-400 whitespace-pre-wrap line-clamp-4">{r.output}</p>}
            </div>
          ))}
          {runs.length === 0 && <p className="text-xs text-zinc-500 text-center py-4">No automation runs yet.</p>}
        </div>
      </div>
    </div>
  );
}
