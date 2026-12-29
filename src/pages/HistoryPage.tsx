import { useEffect, useState } from 'react';
import { Globe, MessageSquare, Mic, Search, Zap } from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type { NavSection } from '../lib/types';
import { PageHeader, StatusPill } from '../components/Ui';

interface HistoryPayload {
  conversations: Array<{ id: string; title: string; updated_at: string; model: string }>;
  tasks: Array<{ id: string; title: string; status: string; updated_at: string }>;
  research: Array<{ id: string; title: string; status: string; updated_at: string }>;
  talkback: Array<{ id: string; title: string; active_persona: string; language: string; updated_at: string }>;
}

export function HistoryPage({
  onOpenConversation,
  onOpenTask,
  onNavigate,
}: {
  onOpenConversation: (id: string) => void;
  onOpenTask: (id: string) => void;
  onNavigate: (s: NavSection) => void;
}) {
  const [query, setQuery] = useState('');
  const [data, setData] = useState<HistoryPayload | null>(null);

  const load = async (q: string) => {
    const res = await api<HistoryPayload>(`/api/history?q=${encodeURIComponent(q)}`);
    setData(res);
  };

  useEffect(() => {
    const t = setTimeout(() => void load(query), 150);
    return () => clearTimeout(t);
  }, [query]);

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-8 space-y-6">
      <PageHeader
        title="History"
        subtitle="Unified searchable archive of conversations, autonomous tasks, research reports, and TalkBack transcripts."
      />

      <div className="relative">
        <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search conversations, tasks, research, or voice sessions..."
          className="ascend-input w-full rounded-xl pl-10 pr-4 py-2.5 text-sm"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="glass-subtle rounded-2xl p-5 space-y-2.5">
          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
            <MessageSquare className="w-3.5 h-3.5" /> Conversations ({data?.conversations.length ?? 0})
          </h3>
          {data?.conversations.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onOpenConversation(c.id)}
              className="w-full p-2.5 rounded-lg hover:bg-white/[0.04] flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span className="text-xs text-zinc-200 truncate">{c.title}</span>
              <span className="text-[10px] text-zinc-500 shrink-0">{formatRelativeTime(c.updated_at)}</span>
            </button>
          ))}
          {!data?.conversations.length && <p className="text-xs text-zinc-600 py-2">None found.</p>}
        </div>

        <div className="glass-subtle rounded-2xl p-5 space-y-2.5">
          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5" /> Autonomous Tasks ({data?.tasks.length ?? 0})
          </h3>
          {data?.tasks.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onOpenTask(t.id)}
              className="w-full p-2.5 rounded-lg hover:bg-white/[0.04] flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span className="text-xs text-zinc-200 truncate">{t.title}</span>
              <StatusPill status={t.status} />
            </button>
          ))}
          {!data?.tasks.length && <p className="text-xs text-zinc-600 py-2">None found.</p>}
        </div>

        <div className="glass-subtle rounded-2xl p-5 space-y-2.5">
          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5" /> Research Reports ({data?.research.length ?? 0})
          </h3>
          {data?.research.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => onNavigate('research')}
              className="w-full p-2.5 rounded-lg hover:bg-white/[0.04] flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span className="text-xs text-zinc-200 truncate">{r.title}</span>
              <StatusPill status={r.status} />
            </button>
          ))}
          {!data?.research.length && <p className="text-xs text-zinc-600 py-2">None found.</p>}
        </div>

        <div className="glass-subtle rounded-2xl p-5 space-y-2.5">
          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
            <Mic className="w-3.5 h-3.5" /> TalkBack Sessions ({data?.talkback.length ?? 0})
          </h3>
          {data?.talkback.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onNavigate('talkback')}
              className="w-full p-2.5 rounded-lg hover:bg-white/[0.04] flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span className="text-xs text-zinc-200 truncate">{s.title}</span>
              <span className="text-[10px] text-zinc-500 shrink-0">{s.active_persona} · {s.language}</span>
            </button>
          ))}
          {!data?.talkback.length && <p className="text-xs text-zinc-600 py-2">None found.</p>}
        </div>
      </div>
    </div>
  );
}
