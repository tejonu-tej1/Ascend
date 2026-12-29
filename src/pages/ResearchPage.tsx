import { useEffect, useState, type FormEvent } from 'react';
import { Download, ExternalLink, Globe, Search, Trash2 } from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type { ModelDescriptor, NavSection, ResearchSession, ResearchSource } from '../lib/types';
import { Markdown } from '../components/Markdown';
import { PageHeader, ProviderBanner, StatusPill } from '../components/Ui';

export function ResearchPage({ onNavigate }: { onNavigate: (s: NavSection) => void }) {
  const [sessions, setSessions] = useState<ResearchSession[]>([]);
  const [activeSession, setActiveSession] = useState<ResearchSession | null>(null);
  const [sources, setSources] = useState<ResearchSource[]>([]);
  const [models, setModels] = useState<ModelDescriptor[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [enginesUsed, setEnginesUsed] = useState<string[]>([]);

  const [query, setQuery] = useState('');
  const [model, setModel] = useState('auto');
  const [maxSources, setMaxSources] = useState(6);
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState('');

  const loadList = async () => {
    const res = await api<{ sessions: ResearchSession[] }>('/api/research');
    setSessions(res.sessions);
    return res.sessions;
  };

  const openSession = async (id: string) => {
    const res = await api<{ session: ResearchSession; sources: ResearchSource[] }>(`/api/research/${id}`);
    setActiveSession(res.session);
    setSources(res.sources);
    setWarnings([]);
    setEnginesUsed([]);
  };

  useEffect(() => {
    void (async () => {
      const [list, mRes] = await Promise.all([loadList(), api<{ models: ModelDescriptor[] }>('/api/chat/models')]);
      setModels(mRes.models);
      if (list.length > 0) await openSession(list[0].id);
    })();
  }, []);

  const runResearch = async (e: FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 3) return;
    setRunning(true);
    setErr('');
    setWarnings([]);
    try {
      const res = await api<{
        session: ResearchSession;
        sources: ResearchSource[];
        warnings?: string[];
        enginesUsed?: string[];
      }>('/api/research/run', {
        method: 'POST',
        body: JSON.stringify({ query: query.trim(), maxSources, model }),
      });
      setActiveSession(res.session);
      setSources(res.sources);
      setWarnings(res.warnings || []);
      setEnginesUsed(res.enginesUsed || []);
      setQuery('');
      await loadList();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Research failed.');
    } finally {
      setRunning(false);
    }
  };

  const remove = async (id: string) => {
    await api(`/api/research/${id}`, { method: 'DELETE' });
    const rest = await loadList();
    if (activeSession?.id === id) {
      if (rest.length > 0) await openSession(rest[0].id);
      else {
        setActiveSession(null);
        setSources([]);
      }
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8">
      <PageHeader
        title="Research"
        subtitle="Source-backed multi-source web research with SSRF-protected page fetching, access transparency, conflict analysis, and verified citations."
      />

      <form onSubmit={runResearch} className="glass-panel rounded-2xl p-4 mb-6 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter a research topic or question to investigate across live sources..."
              className="ascend-input w-full rounded-xl pl-10 pr-4 py-2.5 text-sm"
            />
          </div>
          <select value={maxSources} onChange={(e) => setMaxSources(Number(e.target.value))} className="ascend-input rounded-xl px-3 py-2 text-xs">
            <option value={4} className="bg-zinc-900">4 sources</option>
            <option value={6} className="bg-zinc-900">6 sources</option>
            <option value={8} className="bg-zinc-900">8 sources</option>
          </select>
          <select value={model} onChange={(e) => setModel(e.target.value)} className="ascend-input rounded-xl px-3 py-2 text-xs">
            <option value="auto" className="bg-zinc-900">Auto Model</option>
            {models.map((m) => (
              <option key={m.id} value={m.id} className="bg-zinc-900">{m.label}</option>
            ))}
          </select>
          <button
            type="submit"
            disabled={running}
            className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{running ? 'Searching...' : 'Run Research'}</span>
          </button>
        </div>
        <p className="text-[11px] text-zinc-500">
          Uses Tavily or Brave Search API if configured in Settings, with DuckDuckGo HTML and Wikipedia API fallbacks. Blocked or unreachable pages are clearly labeled — never fabricated.
        </p>
      </form>

      {err && <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-300">{err}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-3 space-y-2">
          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500 px-1 mb-2">Reports ({sessions.length})</h3>
          {sessions.map((s) => (
            <div
              key={s.id}
              onClick={() => void openSession(s.id)}
              className={`p-3 rounded-xl border cursor-pointer transition-colors ${
                activeSession?.id === s.id ? 'bg-cyan-500/12 border-cyan-500/30' : 'glass-subtle hover:border-white/15'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-zinc-200 line-clamp-2">{s.query}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void remove(s.id);
                  }}
                  className="text-zinc-600 hover:text-rose-400 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
              <div className="flex items-center justify-between mt-2">
                <StatusPill status={s.status} />
                <span className="text-[10px] text-zinc-500">{s.source_count ?? 0} src · {formatRelativeTime(s.updated_at)}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="lg:col-span-9 space-y-4">
          {!activeSession ? (
            <div className="glass-subtle rounded-2xl p-10 text-center text-xs text-zinc-500">
              Start a research query above to gather verified web sources and generate a structured report.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-zinc-100">{activeSession.query}</h2>
                  <div className="flex items-center gap-2 mt-1">
                    <StatusPill status={activeSession.status} />
                    {enginesUsed.length > 0 && (
                      <span className="text-[11px] text-zinc-500">Engines: {enginesUsed.join(', ')}</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={`/api/research/${activeSession.id}/export?format=md`}
                    className="px-3 py-1.5 rounded-lg glass-subtle hover:border-white/20 text-xs text-zinc-200 inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> Markdown
                  </a>
                  <a
                    href={`/api/research/${activeSession.id}/export?format=json`}
                    className="px-3 py-1.5 rounded-lg glass-subtle hover:border-white/20 text-xs text-zinc-200 inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> JSON
                  </a>
                </div>
              </div>

              {warnings.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-200">
                  {warnings.join(' · ')}
                </div>
              )}

              {activeSession.error && (
                <ProviderBanner message={activeSession.error} onConfigure={() => onNavigate('settings')} />
              )}

              {activeSession.report_markdown && (
                <div className="glass-panel rounded-2xl p-6">
                  <Markdown content={activeSession.report_markdown} />
                </div>
              )}

              <div className="space-y-2.5">
                <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                  Retrieved Sources ({sources.length})
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {sources.map((src, i) => (
                    <div key={src.id} className="glass-subtle rounded-xl p-4 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-medium text-cyan-300 hover:text-cyan-200 inline-flex items-start gap-1"
                        >
                          <span>[S{i + 1}] {src.title}</span>
                          <ExternalLink className="w-3 h-3 shrink-0 mt-0.5" />
                        </a>
                        <StatusPill status={src.access_status} />
                      </div>
                      <p className="text-[11px] text-zinc-500">
                        {src.domain} · {src.search_engine}{src.http_status ? ` · HTTP ${src.http_status}` : ''}
                      </p>
                      <p className="text-xs text-zinc-400 line-clamp-3 leading-relaxed">
                        {src.snippet || src.extracted_content.slice(0, 220) || 'No snippet available.'}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
