import React, { useState } from 'react';
import { X, AlertCircle, Lock } from 'lucide-react';
import { AuthUser } from '../types';
import { AscendLogo } from './AscendLogo';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload = mode === 'login' ? { email, password } : { name, email, password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { user?: AuthUser; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error || 'Authentication failed.');
      }
      onAuthenticated(data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'login' ? 'Sign in to Ascend' : 'Create your Ascend account'}
    >
      <div className="glass-panel relative w-full max-w-[420px] rounded-[26px] p-6">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="absolute right-4 top-4 rounded-xl p-1.5 text-ascend-muted hover:bg-white/10 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-5">
          <AscendLogo size={26} />
          <h2 className="mt-4 text-[22px] font-bold text-white">
            {mode === 'login' ? 'Welcome back' : 'Create your account'}
          </h2>
          <p className="mt-1 text-[13px] text-ascend-muted">
            Save your onboarding profile, goals, and editable memories securely.
          </p>
        </div>

        <div className="mb-4 grid grid-cols-2 rounded-2xl border border-white/10 bg-white/[0.04] p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`rounded-xl py-2 text-[13px] font-medium transition ${
              mode === 'login' ? 'bg-violet-500/35 text-white' : 'text-ascend-muted hover:text-white'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`rounded-xl py-2 text-[13px] font-medium transition ${
              mode === 'register'
                ? 'bg-violet-500/35 text-white'
                : 'text-ascend-muted hover:text-white'
            }`}
          >
            Create account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <div>
              <label className="mb-1 block text-[12px] text-[#c8cde3]">Full name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Karthik"
                className="w-full rounded-xl border border-white/12 bg-white/[0.05] px-3.5 py-2.5 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-[12px] text-[#c8cde3]">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="student@college.edu"
              className="w-full rounded-xl border border-white/12 bg-white/[0.05] px-3.5 py-2.5 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[12px] text-[#c8cde3]">Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="w-full rounded-xl border border-white/12 bg-white/[0.05] px-3.5 py-2.5 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-[12.5px] text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="voice-orb-btn flex w-full items-center justify-center gap-2 rounded-full py-2.5 text-[14px] font-semibold text-white disabled:opacity-60"
          >
            <Lock className="h-4 w-4" />
            <span>
              {submitting
                ? 'Please wait…'
                : mode === 'login'
                  ? 'Sign in'
                  : 'Create account'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};
