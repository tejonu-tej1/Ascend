import { useEffect, useState } from 'react';
import {
  BarChart3,
  Bot,
  Code2,
  MessageSquare,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import type { Agent, DatasetItem, NavSection } from '../lib/types';
import { PageHeader, ProviderBanner } from '../components/Ui';
import { Markdown } from '../components/Markdown';

export function AgentsPage({
  onLaunchAgent,
  onNavigate,
}: {
  onLaunchAgent: (agentId: string) => void;
  onNavigate: (s: NavSection) => void;
}) {
  const [tab, setTab] = useState<'network' | 'coding' | 'data'>('network');
  const [agents, setAgents] = useState<Agent[]>([]);

  // Coding sandbox state
  const [codeLang, setCodeLang] = useState<'javascript' | 'python'>('python');
  const [code, setCode] = useState(
    `import statistics\n\nscores = [78, 84, 91, 88, 95, 72, 89]\nprint("Count:", len(scores))\nprint("Mean:", round(statistics.mean(scores), 2))\nprint("Median:", statistics.median(scores))\nprint("StdDev:", round(statistics.pstdev(scores), 2))`
  );
  const [runningCode, setRunningCode] = useState(false);
  const [sandboxOut, setSandboxOut] = useState<{
    stdout: string;
    stderr: string;
    exitCode: number | null;
    durationMs: number;
    sandboxNotice: string;
  } | null>(null);

  // Data Intelligence state
  const [datasets, setDatasets] = useState<DatasetItem[]>([]);
  const [activeDatasetId, setActiveDatasetId] = useState<string | null>(null);
  const [cleaningMsg, setCleaningMsg] = useState('');
  const [dataReport, setDataReport] = useState('');
  const [dataError, setDataError] = useState('');
  const [interpreting, setInterpreting] = useState(false);

  const loadAll = async () => {
    const [aRes, dRes] = await Promise.all([
      api<{ agents: Agent[] }>('/api/agents'),
      api<{ datasets: DatasetItem[] }>('/api/datasets'),
    ]);
    setAgents(aRes.agents);
    setDatasets(dRes.datasets);
    if (!activeDatasetId && dRes.datasets.length > 0) setActiveDatasetId(dRes.datasets[0].id);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const deleteCustom = async (id: string) => {
    await api(`/api/agents/${id}`, { method: 'DELETE' });
    setAgents((prev) => prev.filter((a) => a.id !== id));
  };

  const runCode = async () => {
    setRunningCode(true);
    setSandboxOut(null);
    try {
      const res = await api<typeof sandboxOut>('/api/sandbox/run', {
        method: 'POST',
        body: JSON.stringify({ language: codeLang, code }),
      });
      setSandboxOut(res);
    } finally {
      setRunningCode(false);
    }
  };

  const cleanActiveDataset = async (opts: Record<string, unknown>) => {
    if (!activeDatasetId) return;
    setCleaningMsg('');
    const res = await api<{ datasetId: string; summary: string[] }>(`/api/datasets/${activeDatasetId}/clean`, {
      method: 'POST',
      body: JSON.stringify(opts),
    });
    setCleaningMsg(res.summary.join(' '));
    await loadAll();
    setActiveDatasetId(res.datasetId);
  };

  const interpretDataset = async () => {
    if (!activeDatasetId) return;
    setInterpreting(true);
    setDataError('');
    setDataReport('');
    try {
      const res = await api<{ report: string }>(`/api/datasets/${activeDatasetId}/interpret`, {
        method: 'POST',
        body: JSON.stringify({ model: 'auto' }),
      });
      setDataReport(res.report);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Failed to interpret dataset.');
    } finally {
      setInterpreting(false);
    }
  };

  const activeDataset = datasets.find((d) => d.id === activeDatasetId);
  const firstHistogramCol = activeDataset?.stats.columns?.find((c) => c.type === 'numeric' && c.histogram?.length);
  const firstCatCol = activeDataset?.stats.columns?.find((c) => c.type === 'categorical' && c.topValues?.length);

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8">
      <PageHeader
        title="Agents"
        subtitle="Specialized multi-agent network, isolated coding sandbox, and statistical data intelligence."
        action={
          <button
            type="button"
            onClick={() => onNavigate('builder')}
            className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Custom Agent</span>
          </button>
        }
      />

      <div className="inline-flex p-1 rounded-xl bg-black/40 border border-white/[0.06] mb-6">
        {[
          { id: 'network', label: 'Agent Network', icon: Bot },
          { id: 'coding', label: 'Coding Sandbox', icon: Code2 },
          { id: 'data', label: 'Data Intelligence', icon: BarChart3 },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                tab === t.id ? 'bg-white/[0.1] text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {tab === 'network' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {agents.map((a) => (
            <div key={a.id} className="glass-subtle rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: a.accent }} />
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-100">{a.name}</h3>
                      <p className="text-[11px] text-zinc-500">
                        {a.category} · {a.is_builtin ? 'Built-in' : 'Custom'}
                      </p>
                    </div>
                  </div>
                  {!a.is_builtin && (
                    <button
                      type="button"
                      onClick={() => void deleteCustom(a.id)}
                      className="p-1.5 text-zinc-500 hover:text-rose-400 cursor-pointer"
                      title="Delete custom agent"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <p className="text-xs text-zinc-400 mt-3 leading-relaxed">{a.description}</p>
                <div className="flex flex-wrap gap-1.5 mt-3">
                  {a.tools.slice(0, 5).map((tool) => (
                    <span
                      key={tool}
                      className="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.07] font-mono text-[10px] text-zinc-300"
                    >
                      {tool}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-white/[0.06]">
                <span className="text-[11px] text-zinc-500">
                  Max steps: {a.constraints?.maxSteps ?? 6} · Temp: {a.constraints?.temperature ?? 0.3}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    a.slug === 'talkback-ai' ? onNavigate('talkback') : onLaunchAgent(a.id)
                  }
                  className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>{a.slug === 'talkback-ai' ? 'Open TalkBack' : 'Chat'}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'coding' && (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-cyan-500/8 border border-cyan-500/20 text-xs text-cyan-200">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Runs inside an isolated temporary directory with stripped environment variables (zero API keys or secrets passed),
              enforced execution timeout, and 64KB output cap.
            </span>
          </div>
          <div className="glass-panel rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.06] bg-black/30">
              <div className="flex items-center gap-2">
                {(['python', 'javascript'] as const).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => {
                      setCodeLang(lang);
                      if (lang === 'javascript' && code.includes('import statistics')) {
                        setCode(`const nums = [12, 19, 23, 31, 45];\nconst mean = nums.reduce((a, b) => a + b, 0) / nums.length;\nconsole.log({ count: nums.length, mean, min: Math.min(...nums), max: Math.max(...nums) });`);
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                      codeLang === lang ? 'bg-violet-600/25 text-violet-200 border border-violet-500/30' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {lang}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={runningCode}
                onClick={() => void runCode()}
                className="px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{runningCode ? 'Executing...' : 'Run in Sandbox'}</span>
              </button>
            </div>
            <textarea
              value={code}
              onChange={(e) => setCode(e.target.value)}
              spellCheck={false}
              className="w-full h-64 bg-[#0b0c11] p-4 font-mono text-[13px] text-zinc-100 focus:outline-none resize-y"
            />
          </div>

          {sandboxOut && (
            <div className="glass-subtle rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-200">Execution Output</span>
                <span className="font-mono text-zinc-400">
                  exit={sandboxOut.exitCode} · {sandboxOut.durationMs}ms
                </span>
              </div>
              {sandboxOut.stdout && (
                <pre className="p-3 rounded-xl bg-black/40 border border-white/[0.06] font-mono text-xs text-emerald-300 overflow-x-auto whitespace-pre-wrap">
                  {sandboxOut.stdout}
                </pre>
              )}
              {sandboxOut.stderr && (
                <pre className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 font-mono text-xs text-rose-300 overflow-x-auto whitespace-pre-wrap">
                  {sandboxOut.stderr}
                </pre>
              )}
              <p className="text-[11px] text-zinc-500">{sandboxOut.sandboxNotice}</p>
            </div>
          )}
        </div>
      )}

      {tab === 'data' && (
        <div className="space-y-5">
          {datasets.length === 0 ? (
            <div className="glass-subtle rounded-2xl p-8 text-center">
              <p className="text-sm text-zinc-300 font-medium">No datasets uploaded yet</p>
              <p className="text-xs text-zinc-500 mt-1">
                Upload a CSV, TSV, or XLSX file in Library and it will automatically appear here with real calculated statistics and charts.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('library')}
                className="mt-4 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium cursor-pointer"
              >
                Go to Library to Upload
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={activeDatasetId || ''}
                  onChange={(e) => setActiveDatasetId(e.target.value)}
                  className="ascend-input rounded-lg px-3 py-2 text-xs font-medium"
                >
                  {datasets.map((d) => (
                    <option key={d.id} value={d.id} className="bg-zinc-900">
                      {d.name} ({d.stats.rowCount} rows × {d.stats.columnCount} cols)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    void cleanActiveDataset({ removeDuplicates: true, trimWhitespace: true, fillNumericStrategy: 'median' })
                  }
                  className="px-3 py-2 rounded-lg glass-subtle hover:border-white/20 text-xs text-zinc-200 cursor-pointer"
                >
                  Clean (dedupe + trim + median impute)
                </button>
                <button
                  type="button"
                  disabled={interpreting}
                  onClick={() => void interpretDataset()}
                  className="px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{interpreting ? 'Analyzing...' : 'AI Interpret'}</span>
                </button>
              </div>

              {cleaningMsg && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-300">
                  Created cleaned dataset: {cleaningMsg}
                </div>
              )}

              {dataError && <ProviderBanner message={dataError} onConfigure={() => onNavigate('settings')} />}

              {activeDataset && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="glass-subtle rounded-xl p-3.5">
                      <p className="text-[11px] text-zinc-500">Rows</p>
                      <p className="text-lg font-semibold tabular-nums">{activeDataset.stats.rowCount}</p>
                    </div>
                    <div className="glass-subtle rounded-xl p-3.5">
                      <p className="text-[11px] text-zinc-500">Columns</p>
                      <p className="text-lg font-semibold tabular-nums">{activeDataset.stats.columnCount}</p>
                    </div>
                    <div className="glass-subtle rounded-xl p-3.5">
                      <p className="text-[11px] text-zinc-500">Missing Cells</p>
                      <p className="text-lg font-semibold tabular-nums">{activeDataset.stats.totalMissingCells}</p>
                    </div>
                    <div className="glass-subtle rounded-xl p-3.5">
                      <p className="text-[11px] text-zinc-500">Duplicate Rows</p>
                      <p className="text-lg font-semibold tabular-nums">{activeDataset.stats.duplicateRowCount}</p>
                    </div>
                  </div>

                  {/* Charts from real computed distributions */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {firstHistogramCol && (
                      <div className="glass-subtle rounded-2xl p-4">
                        <h3 className="text-xs font-medium text-zinc-300 mb-3">
                          Distribution: {firstHistogramCol.name}
                        </h3>
                        <div className="h-56">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={firstHistogramCol.histogram}>
                              <CartesianGrid stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                              <XAxis dataKey="bin" tick={{ fill: '#a1a1aa', fontSize: 10 }} />
                              <YAxis tick={{ fill: '#a1a1aa', fontSize: 10 }} />
                              <Tooltip
                                contentStyle={{
                                  background: '#111219',
                                  border: '1px solid rgba(255,255,255,0.1)',
                                  borderRadius: 10,
                                  fontSize: 12,
                                }}
                              />
                              <Bar dataKey="count" fill="#7c3aed" radius={[4, 4, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    )}
                    {firstCatCol && (
                      <div className="glass-subtle rounded-2xl p-4">
                        <h3 className="text-xs font-medium text-zinc-300 mb-3">
                          Top Values: {firstCatCol.name}
                        </h3>
                        <div className="h-56">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={firstCatCol.topValues?.slice(0, 7)}>
                              <CartesianGrid stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                              <XAxis dataKey="value" tick={{ fill: '#a1a1aa', fontSize: 10 }} />
                              <YAxis tick={{ fill: '#a1a1aa', fontSize: 10 }} />
                              <Tooltip
                                contentStyle={{
                                  background: '#111219',
                                  border: '1px solid rgba(255,255,255,0.1)',
                                  borderRadius: 10,
                                  fontSize: 12,
                                }}
                              />
                              <Bar dataKey="count" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Exact calculated column stats table */}
                  <div className="glass-subtle rounded-2xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-white/[0.06] text-zinc-400 bg-white/[0.02]">
                            <th className="text-left p-3 font-medium">Column</th>
                            <th className="text-left p-3 font-medium">Type</th>
                            <th className="text-right p-3 font-medium">Valid</th>
                            <th className="text-right p-3 font-medium">Missing</th>
                            <th className="text-right p-3 font-medium">Mean</th>
                            <th className="text-right p-3 font-medium">Median</th>
                            <th className="text-right p-3 font-medium">Std Dev</th>
                            <th className="text-right p-3 font-medium">Min / Max</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.04] tabular-nums">
                          {activeDataset.stats.columns.map((c) => (
                            <tr key={c.name} className="text-zinc-200">
                              <td className="p-3 font-medium">{c.name}</td>
                              <td className="p-3 text-zinc-400 capitalize">{c.type}</td>
                              <td className="p-3 text-right">{c.count}</td>
                              <td className="p-3 text-right">{c.missing}</td>
                              <td className="p-3 text-right">{c.mean ?? '—'}</td>
                              <td className="p-3 text-right">{c.median ?? '—'}</td>
                              <td className="p-3 text-right">{c.stdDev ?? '—'}</td>
                              <td className="p-3 text-right">
                                {c.min !== undefined ? `${c.min} / ${c.max}` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {dataReport && (
                    <div className="glass-panel rounded-2xl p-5">
                      <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-400 mb-3">
                        AI Statistical Interpretation
                      </h3>
                      <Markdown content={dataReport} />
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
