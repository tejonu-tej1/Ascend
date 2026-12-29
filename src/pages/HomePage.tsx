import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  FileText,
  Globe,
  MessageSquare,
  Mic,
  Plus,
  Workflow,
  Zap,
} from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type { NavSection, User } from '../lib/types';
import { ProviderBanner, StatusPill } from '../components/Ui';

interface OverviewData {
  counts: {
    conversations: number;
    projects: number;
    customAgents: number;
    documents: number;
    tasks: number;
    activeTasks: number;
    research: number;
    automations: number;
    memories: number;
  };
  usageToday: number;
  dailyLimit: number;
  configuredProviders: string[];
  recentConversations: Array<{ id: string; title: string; agent_id: string; model: string; updated_at: string }>;
  recentTasks: Array<{ id: string; title: string; status: string; updated_at: string }>;
}

export function HomePage({
  user,
  onNavigate,
  onOpenConversation,
  onOpenTask,
}: {
  user: User;
  onNavigate: (section: NavSection) => void;
  onOpenConversation: (id: string) => void;
  onOpenTask: (id: string) => void;
}) {
  const [data, setData] = useState<OverviewData | null>(null);
  const [prompt, setPrompt] = useState('');

  useEffect(() => {
    void api<OverviewData>('/api/overview').then(setData).catch(() => {});
  }, []);

  const quickActions: Array<{ label: string; desc: string; icon: typeof MessageSquare; target: NavSection }> = [
    { label: 'New Chat', desc: 'Stream with any agent & attached files', icon: MessageSquare, target: 'chat' },
    { label: 'Autonomous Task', desc: 'Plan, delegate & validate multi-step work', icon: Zap, target: 'tasks' },
    { label: 'Research', desc: 'Multi-source web search with real citations', icon: Globe, target: 'research' },
    { label: 'TalkBack AI', desc: 'ORION & IRIS voice in EN / TE / HI', icon: Mic, target: 'talkback' },
    { label: 'Library', desc: 'PDF, DOCX, XLSX, PPTX, CSV intelligence', icon: FileText, target: 'library' },
    { label: 'Agent Builder', desc: 'Configure custom instructions & toolsets', icon: Bot, target: 'builder' },
  ];

  const stats = [
    { label: 'Conversations', value: data?.counts.conversations ?? '—' },
    { label: 'Documents', value: data?.counts.documents ?? '—' },
    { label: 'Active Tasks', value: data?.counts.activeTasks ?? '—' },
    { label: 'Research Reports', value: data?.counts.research ?? '—' },
    { label: 'Daily Usage', value: data ? `${data.usageToday} / ${data.dailyLimit}` : '—' },
  ];

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">Workspace Overview</p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-100 mt-1">
            Welcome back, {user.name.split(' ')[0]}
          </h1>
          <p className="text-sm text-zinc-400 mt-1.5">Your Intelligence. Your Agents. Your Execution.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('chat')}
            className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>New Chat</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('tasks')}
            className="px-4 py-2 rounded-xl glass-subtle hover:border-white/20 text-zinc-200 text-sm font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
          >
            <Workflow className="w-4 h-4 text-cyan-400" />
            <span>Run Task</span>
          </button>
        </div>
      </div>

      {data && data.configuredProviders.length === 0 && (
        <ProviderBanner
          message="No AI model provider is connected yet. Connect Gemini, OpenAI, Anthropic, OpenRouter, or a local Ollama endpoint to enable live streaming, orchestration, and synthesis. File parsing, stats, and coding sandbox already work offline."
          onConfigure={() => onNavigate('settings')}
        />
      )}

      {/* Command Prompt Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (prompt.trim()) {
            sessionStorage.setItem('ascend_draft_prompt', prompt.trim());
          }
          onNavigate('chat');
        }}
        className="glass-panel rounded-2xl p-2 flex items-center gap-2"
      >
        <input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ask ASCEND anything, or jump into a specialized agent workflow..."
          className="flex-1 bg-transparent px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
        />
        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.13] text-zinc-100 text-xs font-medium cursor-pointer transition-colors"
        >
          Launch
        </button>
      </form>

      {/* Real Database Counts */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {stats.map((s) => (
          <div key={s.label} className="glass-subtle rounded-xl p-4">
            <p className="text-[11px] text-zinc-500 font-medium">{s.label}</p>
            <p className="text-xl font-semibold text-zinc-100 mt-1 tabular-nums">{s.value}</p>
          </div>
        ))}
      </div>

      {/* Capabilities Grid */}
      <div>
        <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500 mb-3">Quick Launch</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {quickActions.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.target}
                type="button"
                onClick={() => onNavigate(item.target)}
                className="group glass-subtle hover:border-white/15 rounded-xl p-4 text-left transition-all cursor-pointer flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg bg-white/[0.04] border border-white/[0.07] flex items-center justify-center text-zinc-300 group-hover:text-violet-300 transition-colors shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-sm font-medium text-zinc-100">{item.label}</div>
                    <div className="text-xs text-zinc-500 mt-0.5 leading-relaxed">{item.desc}</div>
                  </div>
                </div>
                <ArrowUpRight className="w-4 h-4 text-zinc-600 group-hover:text-zinc-300 shrink-0 mt-0.5" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="glass-subtle rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-sm font-medium text-zinc-200">Recent Conversations</h2>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              View all
            </button>
          </div>
          {data?.recentConversations?.length ? (
            <div className="divide-y divide-white/[0.05]">
              {data.recentConversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onOpenConversation(c.id)}
                  className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] rounded-lg px-2 -mx-2 cursor-pointer transition-colors"
                >
                  <span className="text-sm text-zinc-200 truncate">{c.title}</span>
                  <span className="text-[11px] text-zinc-500 shrink-0">{formatRelativeTime(c.updated_at)}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs text-zinc-500 py-6 text-center">No conversations yet. Start one from New Chat.</p>
          )}
        </div>

        <div className="glass-subtle rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-sm font-medium text-zinc-200">Recent Autonomous Tasks</h2>
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              Open workspace
            </button>
          </div>
          {data?.recentTasks?.length ? (
            <div className="divide-y divide-white/[0.05]">
              {data.recentTasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onOpenTask(t.id)}
                  className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] rounded-lg px-2 -mx-2 cursor-pointer transition-colors"
                >
                  <span className="text-sm text-zinc-200 truncate">{t.title}</span>
                  <StatusPill status={t.status} />
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs text-zinc-500 py-6 text-center">No autonomous tasks run yet.</p>
          )}
        </div>
      </div>

      {data && data.configuredProviders.length > 0 && (
        <div className="text-xs text-zinc-500 flex flex-wrap items-center gap-2">
          <span>Active providers:</span>
          {data.configuredProviders.map((p) => (
            <span
              key={p}
              className="px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 uppercase text-[10px] font-medium"
            >
              {p}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
