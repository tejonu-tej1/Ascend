import { useEffect, useRef, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  Download,
  KeyRound,
  Plus,
  Shield,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../lib/api';
import type { MemoryItem, User } from '../lib/types';
import { AscendLogo } from '../components/AscendLogo';
import { PageHeader, StatusPill } from '../components/Ui';

interface ProviderStatus {
  provider: string;
  configured: boolean;
  source: string;
  maskedKey: string;
  baseUrl: string;
}

const PROVIDER_META: Record<string, { label: string; desc: string; placeholder: string; isUrl?: boolean; testable?: boolean }> = {
  gemini: { label: 'Google Gemini', desc: 'Gemini 2.5 Flash & Pro streaming API', placeholder: 'AIza...', testable: true },
  openai: { label: 'OpenAI', desc: 'GPT-4o, GPT-4o mini, o3-mini & natural TTS voices', placeholder: 'sk-...', testable: true },
  anthropic: { label: 'Anthropic', desc: 'Claude 3.7 Sonnet & 3.5 Haiku', placeholder: 'sk-ant-...', testable: true },
  openrouter: { label: 'OpenRouter', desc: 'Multi-model unified API gateway', placeholder: 'sk-or-...', testable: true },
  ollama: { label: 'Ollama (Local)', desc: 'Run open-weights models locally', placeholder: 'http://localhost:11434', isUrl: true, testable: true },
  tavily: { label: 'Tavily Search', desc: 'Optional API for Research Intelligence web search', placeholder: 'tvly-...' },
  brave: { label: 'Brave Search', desc: 'Optional API for Research Intelligence web search', placeholder: 'BSA...' },
};

export function SettingsPage({
  user,
  logoUrl,
  onUserUpdated,
  onLogoUpdated,
}: {
  user: User;
  logoUrl: string | null;
  onUserUpdated: (u: User) => void;
  onLogoUpdated: (url: string | null) => void;
}) {
  const [tab, setTab] = useState<'providers' | 'memory' | 'usage' | 'brand'>('providers');
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; message: string }>>({});
  const [dailyLimit, setDailyLimit] = useState(user.daily_request_limit);

  // Memory state
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [memoryEnabled, setMemoryEnabled] = useState(Boolean(user.memory_enabled));
  const [memTitle, setMemTitle] = useState('');
  const [memContent, setMemContent] = useState('');
  const [memCat, setMemCat] = useState<MemoryItem['category']>('preference');

  // Usage state
  const [usage, setUsage] = useState<{
    usedToday: number;
    dailyLimit: number;
    totals: { total_requests: number; total_input_tokens: number; total_output_tokens: number };
    recent: Array<{ id: string; provider: string; model: string; operation: string; status: string; created_at: string }>;
    sandboxTimeoutMs: number;
    maxUploadMb: number;
  } | null>(null);

  const logoRef = useRef<HTMLInputElement | null>(null);

  const loadProviders = async () => {
    const res = await api<{ providers: ProviderStatus[] }>('/api/settings/providers');
    setProviders(res.providers);
  };

  const loadMemories = async () => {
    const res = await api<{ memoryEnabled: boolean; memories: MemoryItem[] }>('/api/memories');
    setMemoryEnabled(res.memoryEnabled);
    setMemories(res.memories);
  };

  const loadUsage = async () => {
    const res = await api<typeof usage>('/api/settings/usage');
    setUsage(res);
  };

  useEffect(() => {
    void loadProviders();
    void loadMemories();
    void loadUsage();
  }, []);

  const saveProvider = async (provider: string) => {
    const val = (inputs[provider] || '').trim();
    if (!val) return;
    const isOllama = provider === 'ollama';
    await api('/api/settings/providers', {
      method: 'POST',
      body: JSON.stringify(isOllama ? { provider, baseUrl: val } : { provider, apiKey: val }),
    });
    setInputs((prev) => ({ ...prev, [provider]: '' }));
    await loadProviders();
    setTestResults((prev) => ({ ...prev, [provider]: { ok: true, message: 'Encrypted and saved.' } }));
  };

  const removeProvider = async (provider: string) => {
    await api(`/api/settings/providers/${provider}`, { method: 'DELETE' });
    await loadProviders();
  };

  const testProvider = async (provider: string) => {
    setTestResults((prev) => ({ ...prev, [provider]: { ok: true, message: 'Testing...' } }));
    const res = await api<{ ok: boolean; message: string }>('/api/settings/providers/test', {
      method: 'POST',
      body: JSON.stringify(
        provider === 'ollama'
          ? { provider, baseUrl: inputs[provider] || undefined }
          : { provider, apiKey: inputs[provider] || undefined }
      ),
    });
    setTestResults((prev) => ({ ...prev, [provider]: res }));
  };

  const toggleGlobalMemory = async () => {
    const next = !memoryEnabled;
    const res = await api<{ user: User }>('/api/settings/profile', {
      method: 'PATCH',
      body: JSON.stringify({ memory_enabled: next }),
    });
    setMemoryEnabled(next);
    onUserUpdated(res.user);
  };

  const addMemory = async () => {
    if (!memTitle.trim() || !memContent.trim()) return;
    await api('/api/memories', {
      method: 'POST',
      body: JSON.stringify({ category: memCat, title: memTitle.trim(), content: memContent.trim() }),
    });
    setMemTitle('');
    setMemContent('');
    await loadMemories();
  };

  const toggleMemoryItem = async (m: MemoryItem) => {
    await api(`/api/memories/${m.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !m.enabled }) });
    await loadMemories();
  };

  const deleteMemoryItem = async (id: string) => {
    await api(`/api/memories/${id}`, { method: 'DELETE' });
    await loadMemories();
  };

  const purgeAllMemory = async () => {
    await api('/api/memories', { method: 'DELETE' });
    await loadMemories();
  };

  const uploadLogo = async (file: File) => {
    const fd = new FormData();
    fd.append('logo', file);
    const res = await api<{ logoUrl: string }>('/api/settings/brand/logo', { method: 'POST', body: fd });
    onLogoUpdated(res.logoUrl);
  };

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-8">
      <PageHeader
        title="Settings"
        subtitle="Encrypted API providers, user-controlled persistent memory, usage limits, data export, and unmodified brand logo configuration."
      />

      <div className="inline-flex flex-wrap p-1 rounded-xl bg-black/40 border border-white/[0.06] mb-6">
        {[
          { id: 'providers', label: 'AI Providers', icon: KeyRound },
          { id: 'memory', label: 'Memory & Privacy', icon: Brain },
          { id: 'usage', label: 'Usage & Limits', icon: Shield },
          { id: 'brand', label: 'Brand Logo', icon: Upload },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                tab === t.id ? 'bg-white/[0.1] text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {tab === 'providers' && (
        <div className="space-y-3">
          <p className="text-xs text-zinc-400 mb-3">
            API keys are encrypted at rest using AES-256-GCM and scoped strictly to your account. Never returned in plaintext.
          </p>
          {providers.map((p) => {
            const meta = PROVIDER_META[p.provider];
            const test = testResults[p.provider];
            return (
              <div key={p.provider} className="glass-subtle rounded-2xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-zinc-100">{meta?.label || p.provider}</span>
                      <StatusPill status={p.configured ? 'configured' : 'pending'} />
                      {p.source === 'env' && <span className="text-[10px] text-zinc-500">via .env</span>}
                    </div>
                    <p className="text-xs text-zinc-500 mt-0.5">{meta?.desc}</p>
                  </div>
                  {p.configured && p.source === 'user' && (
                    <button
                      type="button"
                      onClick={() => void removeProvider(p.provider)}
                      className="text-xs text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      Remove key
                    </button>
                  )}
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type={meta?.isUrl ? 'text' : 'password'}
                    value={inputs[p.provider] || ''}
                    onChange={(e) => setInputs((prev) => ({ ...prev, [p.provider]: e.target.value }))}
                    placeholder={p.maskedKey ? `Saved: ${p.maskedKey} (enter new to replace)` : p.baseUrl || meta?.placeholder}
                    className="ascend-input flex-1 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => void saveProvider(p.provider)}
                    className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium cursor-pointer"
                  >
                    Save
                  </button>
                  {meta?.testable && (
                    <button
                      type="button"
                      onClick={() => void testProvider(p.provider)}
                      className="px-3.5 py-2 rounded-xl glass-subtle hover:border-white/20 text-zinc-200 text-xs cursor-pointer"
                    >
                      Test
                    </button>
                  )}
                </div>
                {test && (
                  <p className={`text-xs inline-flex items-center gap-1 ${test.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
                    {test.ok && <CheckCircle2 className="w-3.5 h-3.5" />}
                    {test.message}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'memory' && (
        <div className="space-y-5">
          <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">Persistent User Memory</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Stored separately from conversation history and project context. Only enabled items are injected when Memory is On.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void toggleGlobalMemory()}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                  memoryEnabled
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200'
                    : 'bg-zinc-800 border-white/10 text-zinc-400'
                }`}
              >
                Memory {memoryEnabled ? 'Enabled' : 'Disabled'}
              </button>
              <button
                type="button"
                onClick={() => void purgeAllMemory()}
                className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/25 text-rose-300 text-xs cursor-pointer"
              >
                Delete All Memory
              </button>
            </div>
          </div>

          <div className="glass-subtle rounded-2xl p-4 space-y-3">
            <h4 className="text-xs font-medium text-zinc-300">Add Preference or Fact</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                value={memTitle}
                onChange={(e) => setMemTitle(e.target.value)}
                placeholder="Short title"
                className="ascend-input rounded-xl px-3 py-2 text-xs sm:col-span-2"
              />
              <select value={memCat} onChange={(e) => setMemCat(e.target.value as MemoryItem['category'])} className="ascend-input rounded-xl px-3 py-2 text-xs">
                <option value="preference" className="bg-zinc-900">Preference</option>
                <option value="fact" className="bg-zinc-900">Fact</option>
                <option value="workflow" className="bg-zinc-900">Workflow</option>
                <option value="constraint" className="bg-zinc-900">Constraint</option>
                <option value="goal" className="bg-zinc-900">Goal</option>
              </select>
            </div>
            <div className="flex gap-2">
              <input
                value={memContent}
                onChange={(e) => setMemContent(e.target.value)}
                placeholder="e.g. Prefer concise TypeScript examples without unnecessary comments."
                className="ascend-input flex-1 rounded-xl px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={() => void addMemory()}
                className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Save
              </button>
            </div>
          </div>

          <div className="space-y-2">
            {memories.map((m) => (
              <div key={m.id} className="glass-subtle rounded-xl p-3.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-zinc-100">{m.title}</span>
                    <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-white/[0.05] text-zinc-400">{m.category}</span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">{m.content}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void toggleMemoryItem(m)}
                    className={`text-[11px] cursor-pointer ${m.enabled ? 'text-emerald-300' : 'text-zinc-500'}`}
                  >
                    {m.enabled ? 'Active' : 'Muted'}
                  </button>
                  <button type="button" onClick={() => void deleteMemoryItem(m.id)} className="text-zinc-600 hover:text-rose-400 cursor-pointer">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {memories.length === 0 && <p className="text-xs text-zinc-500 text-center py-6">No saved memories yet.</p>}
          </div>

          <div className="pt-2">
            <a
              href="/api/settings/export"
              className="px-4 py-2 rounded-xl glass-subtle hover:border-white/20 text-xs text-zinc-200 inline-flex items-center gap-2"
            >
              <Download className="w-3.5 h-3.5" /> Export All Account Data (JSON)
            </a>
          </div>
        </div>
      )}

      {tab === 'usage' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="glass-subtle rounded-xl p-4">
              <p className="text-[11px] text-zinc-500">Requests Today</p>
              <p className="text-xl font-semibold tabular-nums mt-1">
                {usage ? `${usage.usedToday} / ${usage.dailyLimit}` : '—'}
              </p>
            </div>
            <div className="glass-subtle rounded-xl p-4">
              <p className="text-[11px] text-zinc-500">Total Requests</p>
              <p className="text-xl font-semibold tabular-nums mt-1">{usage?.totals.total_requests ?? '—'}</p>
            </div>
            <div className="glass-subtle rounded-xl p-4">
              <p className="text-[11px] text-zinc-500">Estimated Tokens</p>
              <p className="text-xl font-semibold tabular-nums mt-1">
                {usage ? (usage.totals.total_input_tokens + usage.totals.total_output_tokens).toLocaleString() : '—'}
              </p>
            </div>
          </div>

          <div className="glass-subtle rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-xs font-medium text-zinc-200">Daily Request Cap</h4>
              <p className="text-[11px] text-zinc-500">
                Sandbox timeout: {usage?.sandboxTimeoutMs ?? 8000}ms · Max file upload: {usage?.maxUploadMb ?? 25}MB
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={10000}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(Number(e.target.value))}
                className="ascend-input w-28 rounded-lg px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={async () => {
                  const res = await api<{ user: User }>('/api/settings/profile', {
                    method: 'PATCH',
                    body: JSON.stringify({ daily_request_limit: dailyLimit }),
                  });
                  onUserUpdated(res.user);
                  await loadUsage();
                }}
                className="px-3 py-1.5 rounded-lg bg-violet-600 text-white text-xs cursor-pointer"
              >
                Update
              </button>
            </div>
          </div>

          <div className="glass-subtle rounded-2xl overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-white/[0.06] text-zinc-400 bg-white/[0.02]">
                  <th className="text-left p-3 font-medium">Operation</th>
                  <th className="text-left p-3 font-medium">Model</th>
                  <th className="text-left p-3 font-medium">Status</th>
                  <th className="text-right p-3 font-medium">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {usage?.recent.map((r) => (
                  <tr key={r.id} className="text-zinc-300">
                    <td className="p-3">{r.operation}</td>
                    <td className="p-3 font-mono text-[11px] text-zinc-400">{r.model || '—'}</td>
                    <td className="p-3"><StatusPill status={r.status} /></td>
                    <td className="p-3 text-right text-zinc-500">{new Date(r.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'brand' && (
        <div className="glass-panel rounded-2xl p-6 space-y-4 max-w-xl">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-black/40 border border-white/[0.08] flex items-center justify-center">
              <AscendLogo size={42} logoUrl={logoUrl} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">Official ASCEND Upward-Arrow Logo</h3>
              <p className="text-xs text-zinc-400 mt-1">
                Upload your exact supplied logo file (PNG, SVG, JPEG, or WebP). ASCEND stores and renders the original bytes without modification.
              </p>
            </div>
          </div>
          <input
            ref={logoRef}
            type="file"
            accept="image/png,image/svg+xml,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void uploadLogo(f);
              e.target.value = '';
            }}
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => logoRef.current?.click()}
              className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" /> Upload Original Logo
            </button>
            {logoUrl && (
              <button
                type="button"
                onClick={async () => {
                  await api('/api/settings/brand/logo', { method: 'DELETE' });
                  onLogoUpdated(null);
                }}
                className="px-3 py-2 rounded-xl glass-subtle text-xs text-zinc-300 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
          <p className="text-[11px] text-zinc-500">
            Alternatively, drop your supplied logo directly at <code className="font-mono text-zinc-300">public/assets/ascend-logo.png</code>.
          </p>
        </div>
      )}
    </div>
  );
}
