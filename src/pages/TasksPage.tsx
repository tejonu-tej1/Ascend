import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Pause,
  Play,
  ShieldAlert,
  Square,
  Trash2,
  XCircle,
  Zap,
} from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type { DocumentItem, ModelDescriptor, NavSection, Project, TaskApproval, TaskLog, TaskStep, TaskSummary } from '../lib/types';
import { Markdown } from '../components/Markdown';
import { PageHeader, ProviderBanner, StatusPill } from '../components/Ui';

export function TasksPage({
  initialTaskId,
  onClearInitial,
  onNavigate,
}: {
  initialTaskId?: string | null;
  onClearInitial?: () => void;
  onNavigate: (s: NavSection) => void;
}) {
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [activeTask, setActiveTask] = useState<TaskSummary | null>(null);
  const [steps, setSteps] = useState<TaskStep[]>([]);
  const [approvals, setApprovals] = useState<TaskApproval[]>([]);
  const [logs, setLogs] = useState<TaskLog[]>([]);
  const [models, setModels] = useState<ModelDescriptor[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [docs, setDocs] = useState<DocumentItem[]>([]);

  const [objective, setObjective] = useState('');
  const [title, setTitle] = useState('');
  const [model, setModel] = useState('auto');
  const [projectId, setProjectId] = useState('');
  const [attachedDocIds, setAttachedDocIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formErr, setFormErr] = useState('');
  const esRef = useRef<EventSource | null>(null);

  const loadList = async () => {
    const res = await api<{ tasks: TaskSummary[] }>('/api/tasks');
    setTasks(res.tasks);
    return res.tasks;
  };

  const loadTaskDetail = async (id: string) => {
    const res = await api<{
      task: TaskSummary;
      steps: TaskStep[];
      approvals: TaskApproval[];
      logs: TaskLog[];
    }>(`/api/tasks/${id}`);
    setActiveTask(res.task);
    setSteps(res.steps);
    setApprovals(res.approvals);
    setLogs(res.logs);
  };

  useEffect(() => {
    void (async () => {
      const [list, mRes, pRes, dRes] = await Promise.all([
        loadList(),
        api<{ models: ModelDescriptor[] }>('/api/chat/models'),
        api<{ projects: Project[] }>('/api/projects'),
        api<{ documents: DocumentItem[] }>('/api/documents'),
      ]);
      setModels(mRes.models);
      setProjects(pRes.projects);
      setDocs(dRes.documents);
      if (initialTaskId) {
        await loadTaskDetail(initialTaskId);
        onClearInitial?.();
      } else if (list.length > 0 && !activeTask) {
        await loadTaskDetail(list[0].id);
      }
    })();
  }, []);

  // Subscribe to real-time SSE stream for active task
  useEffect(() => {
    esRef.current?.close();
    if (!activeTask?.id) return;
    const es = new EventSource(`/api/tasks/${activeTask.id}/stream`, { withCredentials: true });
    esRef.current = es;
    es.onmessage = () => {
      void loadTaskDetail(activeTask.id);
      void loadList();
    };
    return () => {
      es.close();
    };
  }, [activeTask?.id]);

  const submitTask = async () => {
    if (objective.trim().length < 8) {
      setFormErr('Describe the multi-step objective clearly (at least 8 characters).');
      return;
    }
    setFormErr('');
    setSubmitting(true);
    try {
      const res = await api<{ task: TaskSummary }>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim() || undefined,
          objective: objective.trim(),
          projectId: projectId || null,
          model,
          attachedDocIds,
        }),
      });
      setObjective('');
      setTitle('');
      setAttachedDocIds([]);
      await loadList();
      await loadTaskDetail(res.task.id);
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Failed to create task.');
    } finally {
      setSubmitting(false);
    }
  };

  const control = async (action: 'pause' | 'resume' | 'cancel') => {
    if (!activeTask) return;
    await api(`/api/tasks/${activeTask.id}/${action}`, { method: 'POST' });
    await loadTaskDetail(activeTask.id);
    await loadList();
  };

  const decideApproval = async (approvalId: string, decision: 'approved' | 'rejected') => {
    await api(`/api/tasks/approvals/${approvalId}`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    if (activeTask) await loadTaskDetail(activeTask.id);
    await loadList();
  };

  const deleteTask = async (id: string) => {
    await api(`/api/tasks/${id}`, { method: 'DELETE' });
    const rest = await loadList();
    if (activeTask?.id === id) {
      if (rest.length > 0) await loadTaskDetail(rest[0].id);
      else {
        setActiveTask(null);
        setSteps([]);
        setApprovals([]);
        setLogs([]);
      }
    }
  };

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');

  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8">
      <PageHeader
        title="Autonomous Tasks"
        subtitle="Submit multi-step objectives. ASCEND plans, assigns agents, runs authorized tools, gates consequential actions, and validates deliverables."
      />

      {/* Submit Objective Box */}
      <div className="glass-panel rounded-2xl p-5 mb-6 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Task title (optional)"
            className="ascend-input rounded-xl px-3 py-2 text-xs sm:col-span-1"
          />
          <select value={model} onChange={(e) => setModel(e.target.value)} className="ascend-input rounded-xl px-3 py-2 text-xs">
            <option value="auto" className="bg-zinc-900">Auto Model</option>
            {models.map((m) => (
              <option key={m.id} value={m.id} className="bg-zinc-900">
                {m.label} {m.configured ? '●' : '(unconfigured)'}
              </option>
            ))}
          </select>
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="ascend-input rounded-xl px-3 py-2 text-xs">
            <option value="" className="bg-zinc-900">No project scope</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id} className="bg-zinc-900">{p.name}</option>
            ))}
          </select>
        </div>

        <textarea
          rows={3}
          value={objective}
          onChange={(e) => setObjective(e.target.value)}
          placeholder="Example: Research the current state of WebAssembly server runtimes, compare two leading options with real citations, highlight trade-offs, and produce an executive recommendation report."
          className="ascend-input w-full rounded-xl px-3.5 py-2.5 text-sm leading-relaxed"
        />

        {docs.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-zinc-500 mr-1">Attach context docs:</span>
            {docs.slice(0, 8).map((d) => {
              const active = attachedDocIds.includes(d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setAttachedDocIds((prev) => (active ? prev.filter((x) => x !== d.id) : [...prev, d.id]))}
                  className={`px-2 py-0.5 rounded-md text-[11px] border cursor-pointer ${
                    active ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-200' : 'border-white/[0.08] text-zinc-400'
                  }`}
                >
                  {d.original_name}
                </button>
              );
            })}
          </div>
        )}

        {formErr && <p className="text-xs text-rose-300">{formErr}</p>}

        <div className="flex justify-end">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void submitTask()}
            className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-2 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{submitting ? 'Launching...' : 'Launch Autonomous Task'}</span>
          </button>
        </div>
      </div>

      {/* Main Split Execution Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 space-y-2">
          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500 px-1 mb-2">Tasks ({tasks.length})</h3>
          {tasks.map((t) => (
            <div
              key={t.id}
              onClick={() => void loadTaskDetail(t.id)}
              className={`p-3.5 rounded-xl border cursor-pointer transition-colors ${
                activeTask?.id === t.id
                  ? 'bg-violet-600/12 border-violet-500/35'
                  : 'glass-subtle hover:border-white/15'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-zinc-100 line-clamp-2">{t.title}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void deleteTask(t.id);
                  }}
                  className="text-zinc-600 hover:text-rose-400 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 mt-2">
                <StatusPill status={t.status} />
                <span className="text-[10px] text-zinc-500">
                  {t.completed_steps ?? 0}/{t.step_count ?? 0} steps · {formatRelativeTime(t.updated_at)}
                </span>
              </div>
            </div>
          ))}
          {tasks.length === 0 && (
            <div className="glass-subtle rounded-xl p-6 text-xs text-zinc-500 text-center">
              Launch an objective above to see live multi-agent planning and execution.
            </div>
          )}
        </div>

        <div className="lg:col-span-8 space-y-4">
          {!activeTask ? (
            <div className="glass-subtle rounded-2xl p-10 text-center text-xs text-zinc-500">
              Select a task to inspect execution steps, agent activity, tool logs, and final deliverables.
            </div>
          ) : (
            <>
              <div className="glass-panel rounded-2xl p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h2 className="text-base font-semibold text-zinc-100">{activeTask.title}</h2>
                      <StatusPill status={activeTask.status} />
                    </div>
                    <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">{activeTask.objective}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {['running', 'planning', 'validating'].includes(activeTask.status) && (
                      <button
                        type="button"
                        onClick={() => void control('pause')}
                        className="px-2.5 py-1.5 rounded-lg glass-subtle text-xs text-amber-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pause className="w-3 h-3" /> Pause
                      </button>
                    )}
                    {['paused', 'failed'].includes(activeTask.status) && (
                      <button
                        type="button"
                        onClick={() => void control('resume')}
                        className="px-2.5 py-1.5 rounded-lg glass-subtle text-xs text-cyan-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3" /> Resume
                      </button>
                    )}
                    {!['completed', 'cancelled'].includes(activeTask.status) && (
                      <button
                        type="button"
                        onClick={() => void control('cancel')}
                        className="px-2.5 py-1.5 rounded-lg glass-subtle text-xs text-rose-300 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Square className="w-3 h-3" /> Cancel
                      </button>
                    )}
                  </div>
                </div>

                {activeTask.error && (
                  <ProviderBanner message={activeTask.error} onConfigure={() => onNavigate('settings')} />
                )}
              </div>

              {/* Human-in-the-loop Approval Gates */}
              {pendingApprovals.map((apr) => (
                <div key={apr.id} className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/35 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <h3 className="text-sm font-semibold text-amber-100">Confirmation Required: {apr.action_type}</h3>
                      <p className="text-xs text-amber-200/90 mt-1">{apr.summary}</p>
                      <pre className="mt-2 p-2.5 rounded-lg bg-black/40 text-[11px] font-mono text-zinc-200 overflow-x-auto">
                        {apr.payload_json}
                      </pre>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => void decideApproval(apr.id, 'rejected')}
                      className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject & Skip
                    </button>
                    <button
                      type="button"
                      onClick={() => void decideApproval(apr.id, 'approved')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/35 text-emerald-200 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve & Execute
                    </button>
                  </div>
                </div>
              ))}

              {/* Execution Steps */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Execution Plan & Steps</h3>
                {steps.map((s) => (
                  <div key={s.id} className="glass-subtle rounded-xl p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-md bg-white/[0.06] text-[11px] font-mono flex items-center justify-center text-zinc-300">
                          {s.step_index}
                        </span>
                        <span className="text-sm font-medium text-zinc-100">{s.title}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-zinc-400">{s.agent_name}</span>
                        {s.tool_name && (
                          <span className="px-1.5 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/20 font-mono text-[10px] text-cyan-300">
                            {s.tool_name}
                          </span>
                        )}
                        <StatusPill status={s.status} />
                      </div>
                    </div>
                    <p className="text-xs text-zinc-400">{s.description}</p>
                    {s.duration_ms != null && (
                      <p className="text-[10px] font-mono text-zinc-500">Duration: {s.duration_ms}ms</p>
                    )}
                    {s.output && (
                      <div className="pt-2 border-t border-white/[0.05]">
                        <Markdown content={s.output} className="text-xs" />
                      </div>
                    )}
                  </div>
                ))}
                {steps.length === 0 && (
                  <div className="glass-subtle rounded-xl p-5 text-xs text-zinc-500">
                    {activeTask.status === 'failed' ? 'Planning halted before creating steps.' : 'Waiting for planner to generate structured steps...'}
                  </div>
                )}
              </div>

              {/* Final Deliverable */}
              {activeTask.final_deliverable && (
                <div className="glass-panel rounded-2xl p-6 border border-violet-500/25">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-xs font-medium uppercase tracking-wider text-violet-300">Final Validated Deliverable</h3>
                    <button
                      type="button"
                      onClick={() => {
                        const blob = new Blob([activeTask.final_deliverable || ''], { type: 'text/markdown' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `ascend-task-${activeTask.id}.md`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="text-xs text-cyan-400 hover:text-cyan-300 cursor-pointer"
                    >
                      Export .md
                    </button>
                  </div>
                  <Markdown content={activeTask.final_deliverable} />
                </div>
              )}

              {/* Activity Log */}
              <div className="glass-subtle rounded-2xl p-4">
                <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500 mb-2.5">Live Execution Log</h3>
                <div className="max-h-52 overflow-y-auto space-y-1 font-mono text-[11px]">
                  {logs.map((l) => (
                    <div key={l.id} className="flex items-start gap-2">
                      <span className="text-zinc-600 shrink-0">{new Date(l.created_at).toLocaleTimeString()}</span>
                      <span
                        className={
                          l.level === 'error'
                            ? 'text-rose-400'
                            : l.level === 'warn'
                            ? 'text-amber-300'
                            : l.level === 'tool'
                            ? 'text-cyan-300'
                            : 'text-zinc-300'
                        }
                      >
                        {l.message}
                      </span>
                    </div>
                  ))}
                  {logs.length === 0 && <span className="text-zinc-600">No log entries yet.</span>}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
