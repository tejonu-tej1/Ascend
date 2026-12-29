import { useEffect, useState, type FormEvent } from 'react';
import { Check, Save, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import type { Agent, DocumentItem, ModelDescriptor, NavSection, ToolDef } from '../lib/types';
import { PageHeader } from '../components/Ui';

export function AgentBuilderPage({ onNavigate }: { onNavigate: (s: NavSection) => void }) {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [tools, setTools] = useState<ToolDef[]>([]);
  const [models, setModels] = useState<ModelDescriptor[]>([]);
  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Custom');
  const [instructions, setInstructions] = useState('');
  const [model, setModel] = useState('auto');
  const [selectedTools, setSelectedTools] = useState<string[]>(['read_document', 'search_memories']);
  const [selectedDocs, setSelectedDocs] = useState<string[]>([]);
  const [maxSteps, setMaxSteps] = useState(6);
  const [temperature, setTemperature] = useState(0.3);
  const [requireApproval, setRequireApproval] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  const load = async () => {
    const [aRes, tRes, mRes, dRes] = await Promise.all([
      api<{ agents: Agent[] }>('/api/agents'),
      api<{ tools: ToolDef[] }>('/api/agents/tools'),
      api<{ models: ModelDescriptor[] }>('/api/chat/models'),
      api<{ documents: DocumentItem[] }>('/api/documents'),
    ]);
    setAgents(aRes.agents.filter((a) => !a.is_builtin));
    setTools(tRes.tools);
    setModels(mRes.models);
    setDocs(dRes.documents);
  };

  useEffect(() => {
    void load();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setCategory('Custom');
    setInstructions('');
    setModel('auto');
    setSelectedTools(['read_document', 'search_memories']);
    setSelectedDocs([]);
    setMaxSteps(6);
    setTemperature(0.3);
    setRequireApproval(true);
  };

  const loadIntoForm = (a: Agent) => {
    setEditingId(a.id);
    setName(a.name);
    setDescription(a.description);
    setCategory(a.category);
    setInstructions(a.system_instructions);
    setModel(a.model);
    setSelectedTools(a.tools);
    setSelectedDocs(a.knowledge_doc_ids);
    setMaxSteps(a.constraints?.maxSteps ?? 6);
    setTemperature(a.constraints?.temperature ?? 0.3);
    setRequireApproval(a.permissions?.requireApprovalForExternal !== false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback('');
    try {
      const payload = {
        name,
        description,
        category,
        system_instructions: instructions,
        model,
        tools: selectedTools,
        capabilities: selectedTools,
        knowledge_doc_ids: selectedDocs,
        permissions: {
          canReadDocuments: selectedTools.includes('read_document'),
          canWebSearch: selectedTools.includes('web_search'),
          canRunSandbox: selectedTools.includes('run_sandbox_code'),
          requireApprovalForExternal: requireApproval,
        },
        constraints: { maxSteps, temperature },
      };
      if (editingId) {
        await api(`/api/agents/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
        setFeedback('Custom agent updated.');
      } else {
        await api('/api/agents', { method: 'POST', body: JSON.stringify(payload) });
        setFeedback('Custom agent created and ready in New Chat & Autonomous Tasks.');
      }
      resetForm();
      await load();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    await api(`/api/agents/${id}`, { method: 'DELETE' });
    if (editingId === id) resetForm();
    await load();
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8">
      <PageHeader
        title="Agent Builder"
        subtitle="Configure custom specialized agents with instructions, model routing, tool permissions, and knowledge sources."
        action={
          <button
            type="button"
            onClick={() => onNavigate('agents')}
            className="px-3.5 py-2 rounded-xl glass-subtle text-xs text-zinc-200 cursor-pointer"
          >
            View All Agents
          </button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form onSubmit={handleSubmit} className="lg:col-span-2 glass-panel rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-100">
              {editingId ? 'Edit Custom Agent' : 'New Custom Agent'}
            </h2>
            {editingId && (
              <button type="button" onClick={resetForm} className="text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer">
                Cancel edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">Agent Name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Legal Contract Reviewer"
                className="ascend-input w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">Preferred Model</label>
              <select value={model} onChange={(e) => setModel(e.target.value)} className="ascend-input w-full rounded-xl px-3 py-2 text-sm">
                <option value="auto" className="bg-zinc-900">Auto (First Configured Provider)</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id} className="bg-zinc-900">
                    {m.label} {m.configured ? '' : '(unconfigured)'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">Description</label>
            <input
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What domain or job does this agent specialize in?"
              className="ascend-input w-full rounded-xl px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">System Instructions</label>
            <textarea
              required
              rows={5}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Define role, tone, analytical criteria, citation requirements, and strict constraints..."
              className="ascend-input w-full rounded-xl px-3 py-2.5 text-sm leading-relaxed"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-2">Available Tools</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {tools.map((t) => {
                const active = selectedTools.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      setSelectedTools((prev) => (active ? prev.filter((x) => x !== t.id) : [...prev, t.id]))
                    }
                    className={`p-2.5 rounded-xl border text-left cursor-pointer transition-colors ${
                      active
                        ? 'bg-violet-600/15 border-violet-500/40 text-zinc-100'
                        : 'bg-white/[0.02] border-white/[0.07] text-zinc-400 hover:border-white/15'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span>{t.name}</span>
                      {active && <Check className="w-3.5 h-3.5 text-violet-300" />}
                    </div>
                    <p className="text-[11px] text-zinc-500 mt-0.5 line-clamp-1">{t.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-2">Knowledge Sources (Uploaded Documents)</label>
            <div className="flex flex-wrap gap-2">
              {docs.map((d) => {
                const active = selectedDocs.includes(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setSelectedDocs((prev) => (active ? prev.filter((x) => x !== d.id) : [...prev, d.id]))}
                    className={`px-2.5 py-1 rounded-lg border text-xs cursor-pointer ${
                      active ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-200' : 'border-white/[0.08] text-zinc-400'
                    }`}
                  >
                    {d.original_name}
                  </button>
                );
              })}
              {docs.length === 0 && <span className="text-xs text-zinc-500">No documents in Library yet.</span>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-white/[0.06]">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Max Steps: {maxSteps}</label>
              <input type="range" min={1} max={12} value={maxSteps} onChange={(e) => setMaxSteps(Number(e.target.value))} className="w-full accent-violet-500" />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Temperature: {temperature}</label>
              <input type="range" min={0} max={1} step={0.05} value={temperature} onChange={(e) => setTemperature(Number(e.target.value))} className="w-full accent-cyan-500" />
            </div>
            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer pt-4">
              <input
                type="checkbox"
                checked={requireApproval}
                onChange={(e) => setRequireApproval(e.target.checked)}
                className="accent-violet-500"
              />
              <span>Require approval for external calls</span>
            </label>
          </div>

          {feedback && <p className="text-xs text-emerald-300">{feedback}</p>}

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving...' : editingId ? 'Update Agent' : 'Create Agent'}</span>
          </button>
        </form>

        <div className="space-y-3">
          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Your Custom Agents ({agents.length})</h3>
          {agents.map((a) => (
            <div key={a.id} className="glass-subtle rounded-xl p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-medium text-zinc-100">{a.name}</div>
                  <div className="text-[11px] text-zinc-500">{a.tools.length} tools · {a.knowledge_doc_ids.length} docs</div>
                </div>
                <button type="button" onClick={() => void remove(a.id)} className="text-zinc-500 hover:text-rose-400 cursor-pointer">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-xs text-zinc-400 line-clamp-2">{a.description}</p>
              <button
                type="button"
                onClick={() => loadIntoForm(a)}
                className="text-xs text-violet-300 hover:text-violet-200 cursor-pointer"
              >
                Edit configuration →
              </button>
            </div>
          ))}
          {agents.length === 0 && (
            <div className="glass-subtle rounded-xl p-5 text-xs text-zinc-500">
              Custom agents you create appear here and become selectable in New Chat, Autonomous Tasks, and Automations.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
