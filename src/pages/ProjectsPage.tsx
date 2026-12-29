import { useEffect, useState, type FormEvent } from 'react';
import { FolderKanban, Plus, Trash2 } from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type { Project } from '../lib/types';
import { PageHeader } from '../components/Ui';

const COLORS = ['#7c3aed', '#06b6d4', '#8b5cf6', '#22d3ee', '#10b981', '#f59e0b'];

export function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [editing, setEditing] = useState<Project | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [color, setColor] = useState('#7c3aed');

  const load = async () => {
    const res = await api<{ projects: Project[] }>('/api/projects');
    setProjects(res.projects);
  };

  useEffect(() => {
    void load();
  }, []);

  const reset = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setInstructions('');
    setColor('#7c3aed');
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (editing) {
      await api(`/api/projects/${editing.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name, description, instructions, color }),
      });
    } else {
      await api('/api/projects', {
        method: 'POST',
        body: JSON.stringify({ name, description, instructions, color }),
      });
    }
    reset();
    await load();
  };

  const remove = async (id: string) => {
    await api(`/api/projects/${id}`, { method: 'DELETE' });
    if (editing?.id === id) reset();
    await load();
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8">
      <PageHeader
        title="Projects"
        subtitle="Organize conversations, uploaded documents, and autonomous tasks with scoped project instructions kept separate from global memory."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={save} className="lg:col-span-5 glass-panel rounded-2xl p-5 space-y-4 h-fit">
          <h2 className="text-sm font-semibold text-zinc-100">{editing ? 'Edit Project' : 'New Project'}</h2>
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Project name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Q1 Market Strategy"
              className="ascend-input w-full rounded-xl px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short summary of this workspace"
              className="ascend-input w-full rounded-xl px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Scoped Project Instructions</label>
            <textarea
              rows={4}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Context, conventions, or domain constraints injected only for conversations and tasks assigned to this project."
              className="ascend-input w-full rounded-xl px-3 py-2 text-xs leading-relaxed"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">Accent</label>
            <div className="flex gap-2">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`w-6 h-6 rounded-full cursor-pointer border-2 ${color === c ? 'border-white' : 'border-transparent'}`}
                  style={{ background: c }}
                />
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{editing ? 'Update Project' : 'Create Project'}</span>
            </button>
            {editing && (
              <button
                type="button"
                onClick={reset}
                className="px-3 py-2 rounded-xl glass-subtle text-xs text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
        </form>

        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3 content-start">
          {projects.map((p) => (
            <div key={p.id} className="glass-subtle rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ background: p.color }} />
                  <h3 className="text-sm font-semibold text-zinc-100">{p.name}</h3>
                </div>
                <button type="button" onClick={() => void remove(p.id)} className="text-zinc-600 hover:text-rose-400 cursor-pointer">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              {p.description && <p className="text-xs text-zinc-400">{p.description}</p>}
              <div className="flex items-center gap-3 text-[11px] text-zinc-500">
                <span>{p.conversation_count ?? 0} chats</span>
                <span>{p.document_count ?? 0} docs</span>
                <span>{p.task_count ?? 0} tasks</span>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-white/[0.05]">
                <span className="text-[10px] text-zinc-500">{formatRelativeTime(p.updated_at)}</span>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(p);
                    setName(p.name);
                    setDescription(p.description);
                    setInstructions(p.instructions);
                    setColor(p.color);
                  }}
                  className="text-xs text-cyan-400 hover:text-cyan-300 cursor-pointer"
                >
                  Edit context
                </button>
              </div>
            </div>
          ))}
          {projects.length === 0 && (
            <div className="sm:col-span-2 glass-subtle rounded-2xl p-10 text-center">
              <FolderKanban className="w-6 h-6 text-zinc-500 mx-auto mb-2" />
              <p className="text-xs text-zinc-400">No projects yet. Create one to isolate context across chats, docs, and tasks.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
