import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Loader2, Play, Square, Volume2, X, Gauge } from 'lucide-react';
import {
  LANGUAGE_OPTIONS,
  SARVAM_VOICES,
  SarvamVoiceOption,
  SupportedLanguage,
} from '../types';

interface ChooseVoiceModalProps {
  open: boolean;
  onClose: () => void;
  selectedVoice: string;
  onSelectVoice: (voiceId: string) => void;
  pace: number;
  onPaceChange: (pace: number) => void;
  language: SupportedLanguage;
  voiceMode: 'sarvam' | 'browser';
}

function getPreviewText(voiceName: string, language: SupportedLanguage): string {
  switch (language) {
    case 'hi':
      return `नमस्ते! मैं ${voiceName} हूँ। मैं आपके करियर के अगले कदम में आपकी मदद करने के लिए तैयार हूँ।`;
    case 'te':
      return `నమస్కారం! నేను ${voiceName}. మీ కెరీర్ ప్రయాణంలో మీకు సహాయం చేయడానికి సిద్ధంగా ఉన్నాను.`;
    default:
      return `Hi! I am ${voiceName}. Let us take your career prep one clear step at a time.`;
  }
}

export const ChooseVoiceModal: React.FC<ChooseVoiceModalProps> = ({
  open,
  onClose,
  selectedVoice,
  onSelectVoice,
  pace,
  onPaceChange,
  language,
  voiceMode,
}) => {
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);

  const stopPreview = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (sourceRef.current) {
      try {
        sourceRef.current.stop();
      } catch {
        // already stopped
      }
      sourceRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setPreviewingId(null);
    setLoadingId(null);
  }, []);

  useEffect(() => {
    if (!open) {
      stopPreview();
      setPreviewError(null);
    }
    return () => {
      stopPreview();
    };
  }, [open, stopPreview]);

  const playBrowserPreview = useCallback(
    (voice: SarvamVoiceOption, text: string) => {
      if (!('speechSynthesis' in window)) {
        setPreviewError('Browser speech synthesis is unavailable.');
        setPreviewingId(null);
        return;
      }
      const utterance = new SpeechSynthesisUtterance(text);
      const langOpt = LANGUAGE_OPTIONS.find((l) => l.code === language) ?? LANGUAGE_OPTIONS[0];
      utterance.lang = langOpt.speechCode;
      utterance.rate = pace;
      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0) {
        const prefix = langOpt.speechCode.split('-')[0].toLowerCase();
        const match =
          voices.find((v) => v.lang.toLowerCase() === langOpt.speechCode.toLowerCase()) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
        if (match) utterance.voice = match;
      }
      utterance.onend = () => setPreviewingId(null);
      utterance.onerror = () => setPreviewingId(null);
      setPreviewingId(voice.id);
      window.speechSynthesis.resume();
      window.speechSynthesis.speak(utterance);
    },
    [language, pace]
  );

  const handlePreview = useCallback(
    async (e: React.MouseEvent, voice: SarvamVoiceOption) => {
      e.stopPropagation();
      setPreviewError(null);

      // Clicking Stop on the currently previewing voice stops playback
      if (previewingId === voice.id || loadingId === voice.id) {
        stopPreview();
        return;
      }

      stopPreview();
      const text = getPreviewText(voice.name, language);

      if (voiceMode !== 'sarvam') {
        playBrowserPreview(voice, text);
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setLoadingId(voice.id);

      try {
        const res = await fetch('/api/voice/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            text,
            language,
            speaker: voice.id,
            pace,
          }),
        });

        if (res.status === 503) {
          setLoadingId(null);
          setPreviewError('Sarvam is off, so all names sound the same. Set VOICE_PROVIDER=sarvam and restart the server.');
          playBrowserPreview(voice, text);
          return;
        }
        if (!res.ok) {
          const err = await res.json().catch(() => ({ error: 'Preview failed' }));
          throw new Error(err.error || `Preview failed (${res.status})`);
        }

        const wav = await res.arrayBuffer();
        if (controller.signal.aborted) return;

        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const decoded = await ctx.decodeAudioData(wav.slice(0));
        if (controller.signal.aborted) {
          ctx.close().catch(() => {});
          return;
        }

        const source = ctx.createBufferSource();
        source.buffer = decoded;
        source.connect(ctx.destination);
        sourceRef.current = source;

        setLoadingId(null);
        setPreviewingId(voice.id);

        source.onended = () => {
          if (sourceRef.current === source) {
            sourceRef.current = null;
          }
          ctx.close().catch(() => {});
          if (audioCtxRef.current === ctx) audioCtxRef.current = null;
          setPreviewingId((curr) => (curr === voice.id ? null : curr));
        };
        source.start(0);
      } catch (err) {
        if (controller.signal.aborted) return;
        setLoadingId(null);
        const msg = err instanceof Error ? err.message : 'Could not load voice preview.';
        setPreviewError(`${msg} — playing browser voice fallback.`);
        playBrowserPreview(voice, text);
      }
    },
    [language, loadingId, pace, playBrowserPreview, previewingId, stopPreview, voiceMode]
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#060713]/75 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Choose voice"
      onClick={() => {
        stopPreview();
        onClose();
      }}
    >
      <div
        className="glass-panel relative flex max-h-[90vh] w-full max-w-[680px] flex-col overflow-hidden rounded-[26px] border border-white/15 p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-[20px] font-bold text-white">
              <Volume2 className="h-5 w-5 text-violet-300" />
              <span>Choose voice</span>
            </h2>
            <p className="mt-0.5 text-[12.5px] text-ascend-muted">
              {voiceMode === 'sarvam'
                ? 'Sarvam bulbul:v3 voices — your selection and speed apply to all replies.'
                : 'Browser voice fallback active (Sarvam TTS is not configured). Speed still applies to replies.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopPreview();
              onClose();
            }}
            aria-label="Close choose voice"
            className="rounded-full p-2 text-[#c8cde6] transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Speed slider */}
        <div className="mt-4 rounded-2xl border border-white/[0.08] bg-white/[0.04] px-4 py-3">
          <div className="flex items-center justify-between text-[13px]">
            <span className="flex items-center gap-1.5 font-medium text-[#e4e8fa]">
              <Gauge className="h-4 w-4 text-sky-300" />
              Speaking speed
            </span>
            <span className="rounded-full bg-violet-500/20 px-2.5 py-0.5 text-[12px] font-semibold text-violet-200">
              {pace.toFixed(2)}×
            </span>
          </div>
          <input
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={pace}
            onChange={(e) => onPaceChange(parseFloat(e.target.value))}
            aria-label="Speaking speed"
            className="mt-2.5 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-violet-400"
          />
          <div className="mt-1 flex justify-between text-[11px] text-ascend-muted">
            <span>0.5× Slower</span>
            <span>1.0× Normal</span>
            <span>2.0× Faster</span>
          </div>
        </div>

        {previewError && (
          <p className="mt-3 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-1.5 text-[12px] text-amber-200">
            {previewError}
          </p>
        )}

        {/* Voice cards */}
        <div className="mt-4 grid flex-1 grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
          {SARVAM_VOICES.map((voice) => {
            const isSelected = selectedVoice === voice.id;
            const isPlaying = previewingId === voice.id;
            const isLoading = loadingId === voice.id;

            return (
              <div
                key={voice.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectVoice(voice.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectVoice(voice.id);
                  }
                }}
                className={`group flex cursor-pointer items-center justify-between gap-3 rounded-2xl border p-3.5 transition ${
                  isSelected
                    ? 'border-violet-400/75 bg-violet-500/20 shadow-[0_0_24px_-6px_rgba(139,92,246,0.55)]'
                    : 'border-white/[0.08] bg-white/[0.035] hover:border-white/20 hover:bg-white/[0.07]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[14.5px] font-semibold text-white">
                      {voice.name}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                        voice.gender === 'female'
                          ? 'bg-pink-500/15 text-pink-200'
                          : 'bg-sky-500/15 text-sky-200'
                      }`}
                    >
                      {voice.gender === 'female' ? 'Female' : 'Male'}
                    </span>
                    {isSelected && (
                      <span
                        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-violet-400 text-[#0c0d1e]"
                        aria-label="Selected voice"
                      >
                        <Check className="h-3 w-3 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-[12px] text-ascend-muted">{voice.tone}</p>
                </div>

                <button
                  type="button"
                  onClick={(e) => void handlePreview(e, voice)}
                  aria-label={isPlaying ? `Stop preview for ${voice.name}` : `Play preview for ${voice.name}`}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium transition ${
                    isPlaying
                      ? 'bg-rose-500/25 text-rose-200 hover:bg-rose-500/35'
                      : 'bg-white/10 text-[#e8ebfb] hover:bg-white/20'
                  }`}
                >
                  {isLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : isPlaying ? (
                    <Square className="h-3 w-3 fill-current" />
                  ) : (
                    <Play className="h-3 w-3 fill-current" />
                  )}
                  <span>{isLoading ? 'Loading' : isPlaying ? 'Stop' : 'Preview'}</span>
                </button>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="mt-4 flex items-center justify-end gap-2 border-t border-white/[0.08] pt-3">
          <button
            type="button"
            onClick={() => {
              stopPreview();
              onClose();
            }}
            className="voice-orb-btn rounded-full px-5 py-2 text-[13px] font-semibold text-white"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
