import React, { useEffect, useState } from 'react';
import { RefreshCw, CheckCircle2, AlertTriangle, Server, Database } from 'lucide-react';

interface HealthStatus {
  ok: boolean;
  db?: {
    mode: 'postgres' | 'local-json-dev';
  };
  llm: {
    provider: string;
    model: string;
    configured: boolean;
    availableProviders: string[];
  };
  voice: {
    provider: string;
    sarvamConfigured: boolean;
    sttModel?: string;
    ttsModel?: string;
    ttsSpeaker?: string;
  };
}

export const SettingsView: React.FC = () => {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const checkHealth = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/health');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as HealthStatus;
      setHealth(data);
    } catch {
      setError(
        'Backend server is not reachable yet. Start it with `npm run dev:server` from the project root.'
      );
      setHealth(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void checkHealth();
  }, []);

  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-1 flex-col gap-4 py-4">
      <div className="glass-panel rounded-[24px] p-6">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-[24px] font-bold text-white">Settings & Providers</h1>
            <p className="mt-1 text-[13.5px] text-ascend-muted">
              API keys stay strictly on the server inside <code className="text-sky-300">.env</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={checkHealth}
            disabled={loading}
            className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[12.5px] text-[#dce0f5]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-[13.5px] text-amber-100">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {health && (
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-white/[0.1] bg-white/[0.04] p-4">
              <div className="flex items-center gap-2 text-[13px] font-medium text-ascend-muted">
                <Server className="h-4 w-4 text-violet-300" />
                <span>LLM Provider</span>
              </div>
              <p className="mt-2 text-[18px] font-semibold capitalize text-white">
                {health.llm.provider}
              </p>
              <p className="text-[12px] text-ascend-muted">{health.llm.model}</p>
              <div className="mt-3 inline-flex items-center gap-1.5 text-[12px]">
                {health.llm.configured ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Key configured</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-300" />
                    <span className="text-amber-200">Missing key in .env</span>
                  </>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-white/[0.1] bg-white/[0.04] p-4">
              <div className="flex items-center gap-2 text-[13px] font-medium text-ascend-muted">
                <Server className="h-4 w-4 text-sky-300" />
                <span>Voice Provider</span>
              </div>
              <p className="mt-2 text-[18px] font-semibold text-white">
                {health.voice.sarvamConfigured ? 'Sarvam AI' : 'Browser fallback'}
              </p>
              <p className="text-[12px] text-ascend-muted">
                {health.voice.sarvamConfigured
                  ? `${health.voice.sttModel} / ${health.voice.ttsModel}`
                  : 'Add SARVAM_API_KEY'}
              </p>
              <div className="mt-3 inline-flex items-center gap-1.5 text-[12px]">
                {health.voice.sarvamConfigured ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Sarvam ready</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-300" />
                    <span className="text-amber-200">Fallback active</span>
                  </>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-white/[0.1] bg-white/[0.04] p-4">
              <div className="flex items-center gap-2 text-[13px] font-medium text-ascend-muted">
                <Database className="h-4 w-4 text-emerald-300" />
                <span>Storage</span>
              </div>
              <p className="mt-2 text-[18px] font-semibold text-white">
                {health.db?.mode === 'postgres' ? 'PostgreSQL' : 'Local Dev Store'}
              </p>
              <p className="text-[12px] text-ascend-muted">
                {health.db?.mode === 'postgres'
                  ? 'Connected via DATABASE_URL'
                  : 'JSON fallback (start Docker Postgres to switch)'}
              </p>
              <div className="mt-3 inline-flex items-center gap-1.5 text-[12px]">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                <span className="text-emerald-300">Ready</span>
              </div>
            </div>
          </div>
        )}

        <div className="mt-5 rounded-2xl border border-white/[0.09] bg-white/[0.03] p-4 text-[13px] leading-relaxed text-[#c8cde3]">
          <p className="font-semibold text-white">Switching between Gemini & Claude later</p>
          <p className="mt-1.5">
            In <code className="text-sky-300">.env</code>, simply change{' '}
            <code className="text-violet-300">LLM_PROVIDER=gemini</code> to{' '}
            <code className="text-violet-300">LLM_PROVIDER=anthropic</code> and add your{' '}
            <code className="text-sky-300">ANTHROPIC_API_KEY</code>. The server supports both{' '}
            <code className="text-sky-300">GEMINI_API_KEY</code> and{' '}
            <code className="text-sky-300">Gemini_API</code>.
          </p>
        </div>
      </div>
    </div>
  );
};
