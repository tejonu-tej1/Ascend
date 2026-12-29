import type { ReactNode } from 'react';
import { AlertCircle, ArrowRight } from 'lucide-react';

export function StatusPill({ status }: { status: string }) {
  const s = status.toLowerCase();
  let tone = 'bg-zinc-500/15 text-zinc-300 border-zinc-500/25';
  if (['completed', 'ok', 'fetched', 'approved', 'configured'].includes(s)) {
    tone = 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25';
  } else if (['running', 'planning', 'validating', 'searching'].includes(s)) {
    tone = 'bg-cyan-500/12 text-cyan-300 border-cyan-500/25';
  } else if (['awaiting_approval', 'paused', 'snippet_only', 'sources_only', 'partial', 'pending'].includes(s)) {
    tone = 'bg-amber-500/12 text-amber-300 border-amber-500/25';
  } else if (['failed', 'error', 'blocked', 'rejected', 'cancelled'].includes(s)) {
    tone = 'bg-rose-500/12 text-rose-300 border-rose-500/25';
  }
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border capitalize ${tone}`}>
      {status.replace(/_/g, ' ')}
    </span>
  );
}

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-5 border-b border-white/[0.06] mb-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-100">{title}</h1>
        <p className="text-sm text-zinc-400 mt-1">{subtitle}</p>
      </div>
      {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
    </div>
  );
}

export function ProviderBanner({
  message,
  onConfigure,
}: {
  message: string;
  onConfigure: () => void;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-100 text-sm">
      <div className="flex items-start gap-2.5">
        <AlertCircle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
        <span>{message}</span>
      </div>
      <button
        type="button"
        onClick={onConfigure}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 text-amber-200 border border-amber-400/30 text-xs font-medium shrink-0 cursor-pointer transition-colors"
      >
        <span>Open Settings</span>
        <ArrowRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="glass-subtle rounded-2xl p-10 flex flex-col items-center text-center">
      <div className="w-11 h-11 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-zinc-400 mb-3.5">
        {icon}
      </div>
      <h3 className="text-sm font-medium text-zinc-200">{title}</h3>
      <p className="text-xs text-zinc-500 max-w-sm mt-1.5 leading-relaxed">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
