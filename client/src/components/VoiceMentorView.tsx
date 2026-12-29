import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Square,
  Send,
  Globe,
  AlertCircle,
  Volume2,
  VolumeX,
  Sparkles,
  SlidersHorizontal,
} from 'lucide-react';
import { CameraPanel } from './CameraPanel';
import {
  ChatMessage,
  LANGUAGE_OPTIONS,
  SARVAM_VOICES,
  SphereState,
  SupportedLanguage,
} from '../types';
import { WaveSphere } from './WaveSphere';
import { ChooseVoiceModal } from './ChooseVoiceModal';
import { CHAT_STORAGE_KEY } from '../lib/settings';

interface VoiceMentorViewProps {
  language: SupportedLanguage;
  onLanguageChange: (lang: SupportedLanguage) => void;
  voiceEnabled?: boolean;
  voiceVolume?: number;
  voiceSpeed?: number;
  onVoiceSpeedChange?: (speed: number) => void;
  chatResetToken?: number;
  initialPrompt?: string | null;
  autoStartVoice?: boolean;
  onConsumeInitialPrompt: () => void;
  onSphereStateChange?: (state: SphereState) => void;
}

type SpeechRecognitionCtor = new () => {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((ev: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

const SILENCE_MS = 1200;
const MAX_SILENT_TRIES = 3;

const getSpeechRecognitionCtor = (): SpeechRecognitionCtor | null => {
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
};

/** Splits buffered streamed text into complete speakable sentences */
function extractCompleteSentences(buffer: string): { sentences: string[]; remainder: string } {
  const sentences: string[] = [];
  let remaining = buffer;
  const regex = /^(.*?[.!?।\n]+)\s+/;
  let match = remaining.match(regex);
  while (match) {
    const sentence = match[1].trim();
    if (sentence.length > 0) sentences.push(sentence);
    remaining = remaining.slice(match[0].length);
    match = remaining.match(regex);
  }
  return { sentences, remainder: remaining };
}

export const VoiceMentorView: React.FC<VoiceMentorViewProps> = ({
  language,
  onLanguageChange,
  voiceEnabled = true,
  voiceVolume = 1.0,
  voiceSpeed,
  onVoiceSpeedChange,
  chatResetToken = 0,
  initialPrompt,
  autoStartVoice,
  onConsumeInitialPrompt,
  onSphereStateChange,
}) => {
  const welcomeMessage = useCallback(
    (): ChatMessage => ({
      id: 'welcome',
      role: 'assistant',
      content:
        'Hi! I am Ascend. Tell me what you are studying and what feels most confusing about your career right now — we will take it one step at a time.',
      timestamp: Date.now(),
    }),
    []
  );
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const saved = window.localStorage.getItem(CHAT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as ChatMessage[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [
      {
        id: 'welcome',
        role: 'assistant',
        content:
          'Hi! I am Ascend. Tell me what you are studying and what feels most confusing about your career right now — we will take it one step at a time.',
        timestamp: Date.now(),
      },
    ];
  });

  // Persist saved chat history across reloads
  useEffect(() => {
    try {
      window.localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages));
    } catch {
      // ignore storage errors
    }
  }, [messages]);

  // Clear saved chat history when triggered from Settings -> Data & privacy
  const prevResetTokenRef = useRef(chatResetToken);
  useEffect(() => {
    if (chatResetToken !== prevResetTokenRef.current) {
      prevResetTokenRef.current = chatResetToken;
      setMessages([welcomeMessage()]);
    }
  }, [chatResetToken, welcomeMessage]);
  const [input, setInput] = useState('');
  const [sphereState, setSphereState] = useState<SphereState>('idle');
  const [audioLevel, setAudioLevel] = useState(0);
  const [liveCaption, setLiveCaption] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [handsFreeActive, setHandsFreeActive] = useState(false);
  const [voiceMode, setVoiceMode] = useState<'sarvam' | 'browser'>('browser');
  const [llmLabel, setLlmLabel] = useState('Gemini');
  const [voicePickerOpen, setVoicePickerOpen] = useState(false);
  const [selectedVoice, setSelectedVoice] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem('ascend_tts_speaker');
      if (saved && SARVAM_VOICES.some((v) => v.id === saved)) return saved;
    } catch {
      // ignore storage errors
    }
    return 'priya';
  });
  const [speechPace, setSpeechPace] = useState<number>(() => {
    if (typeof voiceSpeed === 'number' && Number.isFinite(voiceSpeed)) {
      return Math.min(2.0, Math.max(0.5, voiceSpeed));
    }
    try {
      const raw = window.localStorage.getItem('ascend_tts_pace');
      const parsed = raw ? parseFloat(raw) : NaN;
      if (Number.isFinite(parsed)) return Math.min(2.0, Math.max(0.5, parsed));
    } catch {
      // ignore storage errors
    }
    return 1.0;
  });

  // Keep speechPace synced when updated from Settings
  useEffect(() => {
    if (typeof voiceSpeed === 'number' && Number.isFinite(voiceSpeed)) {
      setSpeechPace(Math.min(2.0, Math.max(0.5, voiceSpeed)));
    }
  }, [voiceSpeed]);

  const handleSelectVoice = useCallback((voiceId: string) => {
    if (!SARVAM_VOICES.some((v) => v.id === voiceId)) return;
    setSelectedVoice(voiceId);
    try {
      window.localStorage.setItem('ascend_tts_speaker', voiceId);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handlePaceChange = useCallback(
    (nextPace: number) => {
      const clamped = Math.min(2.0, Math.max(0.5, nextPace));
      setSpeechPace(clamped);
      onVoiceSpeedChange?.(clamped);
      try {
        window.localStorage.setItem('ascend_tts_pace', String(clamped));
      } catch {
        // ignore storage errors
      }
    },
    [onVoiceSpeedChange]
  );

  const selectedVoiceName =
    SARVAM_VOICES.find((v) => v.id === selectedVoice)?.name ?? 'Priya';

  const abortRef = useRef<AbortController | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<InstanceType<SpeechRecognitionCtor> | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const micStreamRef = useRef<MediaStream | null>(null);
  const analyserRafRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const playbackSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playbackRafRef = useRef<number>(0);
  const ttsQueueRef = useRef<Promise<void>>(Promise.resolve());
  const ttsQueueCountRef = useRef(0);
  const captureRef = useRef<(() => string | undefined) | null>(null);
  const speakingPulseRef = useRef<number>(0);
  const listeningPulseRef = useRef<number>(0);
  const speakTimerRef = useRef<number>(0);
  const silenceTimerRef = useRef<number>(0);
  const restartListenTimerRef = useRef<number>(0);
  const handsFreeRef = useRef(false);
  const silentTriesRef = useRef(0);
  const startListeningRef = useRef<() => void>(() => {});
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const updateSphere = useCallback(
    (next: SphereState) => {
      setSphereState(next);
      onSphereStateChange?.(next);
    },
    [onSphereStateChange]
  );

  // Detect active LLM + Sarvam AI status from backend health check
  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        if (data.voice?.sarvamConfigured) {
          setVoiceMode('sarvam');
        } else {
          setVoiceMode('browser');
        }
        if (data.llm?.provider === 'anthropic') {
          setLlmLabel('Claude');
        } else {
          setLlmLabel('Gemini');
        }
      })
      .catch(() => {
        setVoiceMode('browser');
      });
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, liveCaption]);

  const stopMicMeter = useCallback(() => {
    if (analyserRafRef.current) cancelAnimationFrame(analyserRafRef.current);
    analyserRafRef.current = 0;
    if (listeningPulseRef.current) window.clearInterval(listeningPulseRef.current);
    listeningPulseRef.current = 0;
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const stopSpeaking = useCallback(() => {
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    ttsQueueCountRef.current = 0;
    ttsQueueRef.current = Promise.resolve();

    if (speakTimerRef.current) window.clearTimeout(speakTimerRef.current);
    speakTimerRef.current = 0;

    if (playbackRafRef.current) cancelAnimationFrame(playbackRafRef.current);
    playbackRafRef.current = 0;
    if (playbackSourceRef.current) {
      try {
        playbackSourceRef.current.stop();
      } catch {
        // already stopped
      }
      playbackSourceRef.current = null;
    }
    if (playbackCtxRef.current) {
      playbackCtxRef.current.close().catch(() => {});
      playbackCtxRef.current = null;
    }

    if (speakingPulseRef.current) window.clearInterval(speakingPulseRef.current);
    speakingPulseRef.current = 0;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setAudioLevel(0);
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = 0;
    }
  }, []);

  const clearRestartTimer = useCallback(() => {
    if (restartListenTimerRef.current) {
      window.clearTimeout(restartListenTimerRef.current);
      restartListenTimerRef.current = 0;
    }
  }, []);

  const stopRecognition = useCallback(() => {
    clearSilenceTimer();
    if (recognitionRef.current) {
      const old = recognitionRef.current;
      old.onstart = null;
      old.onresult = null;
      old.onerror = null;
      old.onend = null;
      try {
        old.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.onstop = null;
      mediaRecorderRef.current.stop();
    }
    mediaRecorderRef.current = null;
    recordedChunksRef.current = [];
    stopMicMeter();
  }, [clearSilenceTimer, stopMicMeter]);

  const scheduleRestartListening = useCallback(
    (delayMs = 300) => {
      clearRestartTimer();
      if (!handsFreeRef.current) return;
      restartListenTimerRef.current = window.setTimeout(() => {
        restartListenTimerRef.current = 0;
        if (handsFreeRef.current) {
          startListeningRef.current();
        }
      }, delayMs);
    },
    [clearRestartTimer]
  );

  const handleSilentTry = useCallback(() => {
    if (!handsFreeRef.current) return false;
    silentTriesRef.current += 1;
    if (silentTriesRef.current >= MAX_SILENT_TRIES) {
      handsFreeRef.current = false;
      setHandsFreeActive(false);
      silentTriesRef.current = 0;
      clearRestartTimer();
      setLiveCaption('');
      setErrorMsg('No speech detected after 3 tries. Voice loop stopped — tap Speak to start again.');
      updateSphere('idle');
      return false;
    }
    setErrorMsg(null);
    setLiveCaption(`No speech heard — listening again (${silentTriesRef.current}/${MAX_SILENT_TRIES})…`);
    updateSphere('listening');
    scheduleRestartListening(300);
    return true;
  }, [clearRestartTimer, scheduleRestartListening, updateSphere]);

  const stopAll = useCallback(() => {
    handsFreeRef.current = false;
    setHandsFreeActive(false);
    silentTriesRef.current = 0;
    clearRestartTimer();
    abortRef.current?.abort();
    abortRef.current = null;
    stopRecognition();
    stopSpeaking();
    setLiveCaption('');
    updateSphere('idle');
  }, [clearRestartTimer, stopRecognition, stopSpeaking, updateSphere]);

  useEffect(() => {
    return () => {
      stopAll();
    };
  }, [stopAll]);

  /** Play a WAV buffer from Sarvam TTS while driving the WaveSphere from real frequency data */
  const playWavWithAnalyser = useCallback(
    async (wavArrayBuffer: ArrayBuffer, signal: AbortSignal) => {
      if (signal.aborted) return;

      const ctx = new AudioContext();
      playbackCtxRef.current = ctx;
      const decoded = await ctx.decodeAudioData(wavArrayBuffer.slice(0));
      if (signal.aborted) {
        ctx.close().catch(() => {});
        return;
      }

      const source = ctx.createBufferSource();
      source.buffer = decoded;
      const gainNode = ctx.createGain();
      gainNode.gain.value = Math.min(1, Math.max(0, voiceVolume));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(gainNode);
      gainNode.connect(analyser);
      analyser.connect(ctx.destination);
      playbackSourceRef.current = source;

      const freqData = new Uint8Array(analyser.frequencyBinCount);
      updateSphere('speaking');

      const tick = () => {
        if (signal.aborted) return;
        analyser.getByteFrequencyData(freqData);
        let sum = 0;
        for (let i = 0; i < freqData.length; i++) sum += freqData[i];
        setAudioLevel(Math.min(1, sum / freqData.length / 96));
        playbackRafRef.current = requestAnimationFrame(tick);
      };
      tick();

      await new Promise<void>((resolve) => {
        source.onended = () => resolve();
        signal.addEventListener('abort', () => resolve(), { once: true });
        source.start(0);
      });

      if (playbackRafRef.current) cancelAnimationFrame(playbackRafRef.current);
      playbackRafRef.current = 0;
      playbackSourceRef.current = null;
      ctx.close().catch(() => {});
      if (playbackCtxRef.current === ctx) playbackCtxRef.current = null;
      setAudioLevel(0);
    },
    [updateSphere, voiceVolume]
  );

  /** Queue a sentence to Sarvam TTS so sentences stream back-to-back seamlessly */
  const queueSarvamTTS = useCallback(
    (sentence: string, ttsController: AbortController) => {
      if (isMuted || !voiceEnabled || !sentence.trim() || ttsController.signal.aborted) return;

      // Kick off fetch immediately so audio is ready before the previous sentence ends
      const audioPromise = fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ttsController.signal,
        body: JSON.stringify({
          text: sentence,
          language,
          speaker: selectedVoice,
          pace: speechPace,
        }),
      }).then(async (res) => {
        if (!res.ok) {
          const err = await res.json().catch(() => ({ error: 'Sarvam TTS failed' }));
          throw new Error(err.error || 'Sarvam TTS failed');
        }
        return res.arrayBuffer();
      });

      ttsQueueCountRef.current += 1;
      ttsQueueRef.current = ttsQueueRef.current
        .then(async () => {
          if (ttsController.signal.aborted) return;
          const wav = await audioPromise;
          await playWavWithAnalyser(wav, ttsController.signal);
        })
        .catch((err) => {
          if (ttsController.signal.aborted) return;
          const msg = err instanceof Error ? err.message : 'TTS playback error';
          setErrorMsg(msg);
        })
        .finally(() => {
          ttsQueueCountRef.current = Math.max(0, ttsQueueCountRef.current - 1);
          if (ttsQueueCountRef.current === 0 && !abortRef.current && !ttsController.signal.aborted) {
            if (handsFreeRef.current) {
              scheduleRestartListening(300);
            } else {
              updateSphere('idle');
            }
          }
        });
    },
    [isMuted, language, playWavWithAnalyser, scheduleRestartListening, selectedVoice, speechPace, updateSphere, voiceEnabled]
  );

  const speakBrowserFallback = useCallback(
    (text: string) => {
      if (isMuted || !voiceEnabled || !('speechSynthesis' in window) || !text.trim()) {
        if (handsFreeRef.current) {
          scheduleRestartListening(400);
        } else {
          updateSphere('idle');
        }
        return;
      }

      const wasSpeaking = window.speechSynthesis.speaking || window.speechSynthesis.pending;
      stopSpeaking();
      stopRecognition();

      const startUtterance = () => {
        const utterance = new SpeechSynthesisUtterance(text);
        const langOpt = LANGUAGE_OPTIONS.find((l) => l.code === language) ?? LANGUAGE_OPTIONS[0];
        utterance.lang = langOpt.speechCode;
        utterance.rate = speechPace;
        utterance.volume = Math.min(1, Math.max(0, voiceVolume));

        // Pick a matching Chrome voice when available
        const voices = window.speechSynthesis.getVoices();
        if (voices.length > 0) {
          const prefix = langOpt.speechCode.split('-')[0].toLowerCase();
          const match =
            voices.find((v) => v.lang.toLowerCase() === langOpt.speechCode.toLowerCase()) ||
            voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
          if (match) utterance.voice = match;
        }

        utterance.onstart = () => {
          updateSphere('speaking');
          speakingPulseRef.current = window.setInterval(() => {
            setAudioLevel(0.28 + Math.random() * 0.58);
          }, 90);
        };

        utterance.onend = () => {
          stopSpeaking();
          if (handsFreeRef.current) {
            scheduleRestartListening(300);
          } else {
            updateSphere('idle');
          }
        };

        utterance.onerror = (ev) => {
          stopSpeaking();
          if (ev.error === 'canceled' || ev.error === 'interrupted') {
            updateSphere('idle');
            return;
          }
          handsFreeRef.current = false;
          setHandsFreeActive(false);
          setErrorMsg(`Browser speech output error: ${ev.error}`);
          updateSphere('idle');
        };

        window.speechSynthesis.resume();
        window.speechSynthesis.speak(utterance);
      };

      // Chrome can drop an utterance if speak() runs in the same tick as cancel()
      if (wasSpeaking) {
        speakTimerRef.current = window.setTimeout(startUtterance, 50);
      } else {
        startUtterance();
      }
    },
    [isMuted, language, scheduleRestartListening, speechPace, stopRecognition, stopSpeaking, updateSphere, voiceEnabled, voiceVolume]
  );

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;

      // Ensure mic is off while thinking and replying so the app never hears itself
      clearRestartTimer();
      stopRecognition();
      // Barge-in: cancel any active reply or speech immediately
      abortRef.current?.abort();
      stopSpeaking();
      setErrorMsg(null);
      setLiveCaption('');

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: text,
        timestamp: Date.now(),
        language,
      };
      const assistantId = `a-${Date.now() + 1}`;
      const historyForApi = [...messages, userMsg].map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setMessages((prev) => [
        ...prev,
        userMsg,
        { id: assistantId, role: 'assistant', content: '', timestamp: Date.now(), language },
      ]);
      updateSphere('thinking');

      const controller = new AbortController();
      abortRef.current = controller;
      const ttsController = new AbortController();
      ttsAbortRef.current = ttsController;

      let fullReply = '';
      let sentenceBuffer = '';

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            messages: historyForApi,
            image: captureRef.current?.(),
            language,
          }),
        });

        if (!res.ok) {
          const errBody = await res.json().catch(() => ({ error: res.statusText }));
          throw new Error(errBody.error || `Server error (${res.status})`);
        }

        if (!res.body) throw new Error('Empty stream from server.');

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        const handleSseLine = (rawLine: string) => {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) return;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) return;
          const payload = JSON.parse(jsonStr) as { token?: string; error?: string };
          if (payload.error) throw new Error(payload.error);
          if (payload.token) {
            fullReply += payload.token;
            sentenceBuffer += payload.token;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: fullReply } : m))
            );

            // Stream each complete sentence straight into Sarvam TTS for low latency!
            if (voiceMode === 'sarvam' && !isMuted) {
              const { sentences, remainder } = extractCompleteSentences(sentenceBuffer);
              sentenceBuffer = remainder;
              for (const s of sentences) {
                queueSarvamTTS(s, ttsController);
              }
            }
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            handleSseLine(rawLine);
          }
        }

        buffer += decoder.decode();
        if (buffer.trim()) {
          handleSseLine(buffer);
        }

        abortRef.current = null;

        if (!fullReply.trim()) {
          throw new Error(
            'The server returned an empty response. Check your Gemini API key/model in .env and server logs.'
          );
        }

        if (voiceMode === 'sarvam' && !isMuted) {
          const tail = sentenceBuffer.trim();
          if (tail) {
            queueSarvamTTS(tail, ttsController);
          } else if (ttsQueueCountRef.current === 0) {
            if (handsFreeRef.current) {
              scheduleRestartListening(300);
            } else {
              updateSphere('idle');
            }
          }
        } else {
          speakBrowserFallback(fullReply);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        abortRef.current = null;
        handsFreeRef.current = false;
        setHandsFreeActive(false);
        const msg = err instanceof Error ? err.message : 'Unable to reach Ascend server.';
        setErrorMsg(msg);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId && !m.content
              ? {
                  ...m,
                  content: `Error: ${msg}`,
                }
              : m
          )
        );
        updateSphere('error');
      }
    },
    [clearRestartTimer, isMuted, language, messages, queueSarvamTTS, scheduleRestartListening, speakBrowserFallback, stopRecognition, stopSpeaking, updateSphere, voiceMode]
  );

  /** Sarvam AI recording + VAD silence detection -> POST /api/voice/stt */
  const startSarvamListening = useCallback(async () => {
    clearRestartTimer();
    abortRef.current?.abort();
    stopSpeaking();
    stopRecognition();
    setErrorMsg(null);
    setLiveCaption('Listening… speak naturally (auto-sends when you pause)');
    updateSphere('listening');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      handsFreeRef.current = false;
      setHandsFreeActive(false);
      setErrorMsg('Microphone permission denied. Please allow mic access or use text chat below.');
      updateSphere('error');
      return;
    }

    micStreamRef.current = stream;
    recordedChunksRef.current = [];

    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/ogg';

    const recorder = new MediaRecorder(stream, { mimeType });
    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
    };

    recorder.onstop = async () => {
      stopMicMeter();
      mediaRecorderRef.current = null;
      const blob = new Blob(recordedChunksRef.current, { type: mimeType });
      recordedChunksRef.current = [];

      if (blob.size < 600) {
        if (handsFreeRef.current) {
          handleSilentTry();
        } else {
          setLiveCaption('');
          updateSphere('idle');
        }
        return;
      }

      setLiveCaption('Transcribing with Sarvam AI…');
      updateSphere('thinking');

      try {
        const res = await fetch('/api/voice/stt', {
          method: 'POST',
          headers: {
            'Content-Type': mimeType.split(';')[0],
            'x-language': language,
          },
          body: blob,
        });
        const data = (await res.json()) as { transcript?: string; error?: string };
        if (res.status === 503) {
          handsFreeRef.current = false;
          setHandsFreeActive(false);
          setVoiceMode('browser');
          setLiveCaption('');
          setErrorMsg('Sarvam API key is not configured — switched to Chrome browser voice. Click Speak again.');
          updateSphere('idle');
          return;
        }
        if (!res.ok) throw new Error(data.error || `STT failed (${res.status})`);
        const transcript = (data.transcript || '').trim();
        setLiveCaption(transcript ? `“${transcript}”` : '');
        if (transcript) {
          silentTriesRef.current = 0;
          void sendMessage(transcript);
        } else if (handsFreeRef.current) {
          handleSilentTry();
        } else {
          updateSphere('idle');
        }
      } catch (err) {
        handsFreeRef.current = false;
        setHandsFreeActive(false);
        const msg = err instanceof Error ? err.message : 'Sarvam STT error.';
        setErrorMsg(msg);
        setLiveCaption('');
        updateSphere('error');
      }
    };

    recorder.start(250);

    // Real-time mic amplitude meter + automatic end-of-speech (VAD)
    const ctx = new AudioContext();
    audioCtxRef.current = ctx;
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    let heardSpeech = false;
    let silenceStart = 0;
    const listenStart = performance.now();

    const tick = () => {
      if (!mediaRecorderRef.current || mediaRecorderRef.current.state !== 'recording') return;
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      const avg = sum / data.length / 128;
      setAudioLevel(Math.min(1, avg * 1.35));

      const now = performance.now();
      if (avg > 0.08) {
        heardSpeech = true;
        silenceStart = 0;
      } else if (heardSpeech) {
        if (!silenceStart) silenceStart = now;
        if (now - silenceStart > SILENCE_MS) {
          recorder.stop();
          return;
        }
      } else if (handsFreeRef.current && now - listenStart > 6000) {
        recorder.onstop = () => {
          stopMicMeter();
          mediaRecorderRef.current = null;
          recordedChunksRef.current = [];
          handleSilentTry();
        };
        recorder.stop();
        return;
      }
      analyserRafRef.current = requestAnimationFrame(tick);
    };
    tick();
  }, [clearRestartTimer, clearSilenceTimer, handleSilentTry, language, sendMessage, stopMicMeter, stopRecognition, stopSpeaking, updateSphere]);

  /** Browser SpeechRecognition (optimized for Chrome) */
  const startBrowserListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      handsFreeRef.current = false;
      setHandsFreeActive(false);
      setErrorMsg(
        'Your browser does not support built-in Speech Recognition. Please use Google Chrome or type your message below.'
      );
      updateSphere('error');
      return;
    }

    clearRestartTimer();
    abortRef.current?.abort();
    stopSpeaking();
    stopRecognition();

    setErrorMsg(null);
    setLiveCaption('Listening...');
    updateSphere('listening');

    const langOpt = LANGUAGE_OPTIONS.find((l) => l.code === language) ?? LANGUAGE_OPTIONS[0];
    const recognition = new Ctor();
    recognition.lang = langOpt.speechCode;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognitionRef.current = recognition;

    let finalTranscript = '';
    let lastTranscript = '';
    let hadError = false;
    let silenceHandled = false;
    let sent = false;

    const commitAndSend = () => {
      if (sent || recognitionRef.current !== recognition) return;
      const spoken = (finalTranscript || lastTranscript).trim();
      if (!spoken) return;
      sent = true;
      clearSilenceTimer();
      stopRecognition();
      setLiveCaption('');
      silentTriesRef.current = 0;
      void sendMessage(spoken);
    };

    recognition.onstart = () => {
      if (recognitionRef.current !== recognition) return;
      setLiveCaption(
        silentTriesRef.current > 0
          ? `Listening again (${silentTriesRef.current}/${MAX_SILENT_TRIES})...`
          : 'Listening...'
      );
      listeningPulseRef.current = window.setInterval(() => {
        setAudioLevel(0.18 + Math.random() * 0.25);
      }, 140);
    };

    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition || sent) return;
      let finals = '';
      let interim = '';
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const piece = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finals += piece + ' ';
        } else {
          interim += piece;
        }
      }
      finalTranscript = finals.trim();
      const display = `${finals}${interim}`.trim();
      if (display && display !== lastTranscript) {
        lastTranscript = display;
        clearSilenceTimer();
        silenceTimerRef.current = window.setTimeout(() => {
          silenceTimerRef.current = 0;
          commitAndSend();
        }, SILENCE_MS);
      }
      setLiveCaption(display || 'Listening...');
    };

    recognition.onerror = (ev) => {
      if (recognitionRef.current !== recognition) return;
      clearSilenceTimer();
      stopMicMeter();
      recognitionRef.current = null;
      if (ev.error === 'aborted') {
        setLiveCaption('');
        updateSphere('idle');
        return;
      }
      if (ev.error === 'no-speech' && handsFreeRef.current) {
        silenceHandled = true;
        handleSilentTry();
        return;
      }
      hadError = true;
      handsFreeRef.current = false;
      setHandsFreeActive(false);
      const friendly =
        ev.error === 'no-speech'
          ? 'No speech heard. Click Speak and try again.'
          : ev.error === 'not-allowed' || ev.error === 'service-not-allowed'
            ? 'Microphone permission was denied in Chrome. Click the lock/site icon in the address bar and allow Microphone.'
            : ev.error === 'audio-capture'
              ? 'No microphone was detected or another app is using it.'
              : ev.error === 'network'
                ? 'Chrome Speech Recognition needs an internet connection.'
                : `Microphone error: ${ev.error}. You can type below instead.`;
      setErrorMsg(friendly);
      setLiveCaption('');
      updateSphere('error');
    };

    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      clearSilenceTimer();
      stopMicMeter();
      recognitionRef.current = null;
      if (sent) return;
      // Use final transcript if Chrome finalized it, otherwise fall back to last captured interim words
      const spoken = (finalTranscript || lastTranscript).trim();
      setLiveCaption('');
      if (spoken) {
        sent = true;
        silentTriesRef.current = 0;
        void sendMessage(spoken);
      } else if (!hadError && !silenceHandled) {
        if (handsFreeRef.current) {
          handleSilentTry();
        } else {
          setErrorMsg('No speech captured. Check your mic in Chrome and click Speak to try again.');
          updateSphere('idle');
        }
      }
    };

    // Start synchronously inside the user click gesture (no prior getUserMedia lock in Chrome)
    try {
      recognition.start();
    } catch (err) {
      stopMicMeter();
      recognitionRef.current = null;
      handsFreeRef.current = false;
      setHandsFreeActive(false);
      setLiveCaption('');
      const msg = err instanceof Error ? err.message : 'Could not start speech recognition.';
      setErrorMsg(`Voice input could not start: ${msg}`);
      updateSphere('error');
    }
  }, [clearRestartTimer, clearSilenceTimer, handleSilentTry, language, sendMessage, stopMicMeter, stopRecognition, stopSpeaking, updateSphere]);

  const startListening = useCallback(() => {
    if (voiceMode === 'sarvam') {
      void startSarvamListening();
    } else {
      startBrowserListening();
    }
  }, [startBrowserListening, startSarvamListening, voiceMode]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  const startHandsFree = useCallback(() => {
    silentTriesRef.current = 0;
    handsFreeRef.current = true;
    setHandsFreeActive(true);
    startListening();
  }, [startListening]);

  const finishSarvamEarlyOrStop = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    } else if (recognitionRef.current) {
      recognitionRef.current.stop();
    } else {
      stopAll();
    }
  }, [stopAll]);

  // Consume initial prompt passed from Home screen
  useEffect(() => {
    if (initialPrompt) {
      onConsumeInitialPrompt();
      void sendMessage(initialPrompt);
    } else if (autoStartVoice) {
      onConsumeInitialPrompt();
      startHandsFree();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt, autoStartVoice]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    const text = input;
    setInput('');
    void sendMessage(text);
  };

  return (
    <div className="mx-auto flex h-full w-full max-w-[820px] flex-col gap-4 py-2">
      {/* Header + status badge */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[22px] font-bold text-white">Voice Mentor</h1>
          <p className="flex items-center gap-1.5 text-[12.5px] text-ascend-muted">
            <Sparkles className="h-3.5 w-3.5 text-violet-300" />
            <span>
              {llmLabel} ·{' '}
              {voiceMode === 'sarvam'
                ? 'Sarvam AI voice (Saaras STT + Bulbul TTS)'
                : 'Browser voice (Chrome Speech Recognition & Synthesis)'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setVoicePickerOpen(true)}
            className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] text-[#e5e8f8] transition hover:bg-white/10"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-violet-300" />
            <span>Choose voice: {selectedVoiceName}</span>
          </button>

          <div className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] text-[#d4d9f0]">
            <Globe className="h-3.5 w-3.5 text-sky-300" />
            <select
              value={language}
              onChange={(e) => onLanguageChange(e.target.value as SupportedLanguage)}
              aria-label="Conversation language"
              className="bg-transparent text-[#e5e8f8] focus:outline-none"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code} className="bg-[#14152b] text-white">
                  {opt.label} ({opt.nativeLabel})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Sphere & live caption */}
      <div className="glass-panel flex flex-col items-center rounded-[24px] px-5 py-4">
        <WaveSphere
          state={sphereState}
          audioLevel={audioLevel}
          size={185}
          onClick={() => {
            if (sphereState === 'listening') {
              finishSarvamEarlyOrStop();
            } else if (sphereState === 'speaking' || sphereState === 'thinking') {
              stopAll();
            } else {
              startHandsFree();
            }
          }}
          ariaLabel={
            sphereState === 'listening' ? 'Finish speaking' : 'Tap to speak with Ascend'
          }
        />

        {handsFreeActive && !liveCaption && sphereState !== 'idle' && (
          <p className="mt-2 text-center text-[12px] text-ascend-muted">
            Hands-free conversation active · tap Stop to end
          </p>
        )}

        {liveCaption && (
          <p className="mt-2 max-w-[540px] rounded-xl bg-white/[0.06] px-3.5 py-1.5 text-center text-[13.5px] text-cyan-200">
            {liveCaption}
          </p>
        )}

        {errorMsg && (
          <div className="mt-2 flex max-w-[560px] items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-2 text-[12.5px] text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Controls */}
        <div className="mt-3 flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (sphereState === 'listening') {
                finishSarvamEarlyOrStop();
              } else {
                startHandsFree();
              }
            }}
            className="voice-orb-btn inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-semibold text-white"
          >
            {sphereState === 'listening' ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            <span>{sphereState === 'listening' ? 'Done speaking' : 'Speak'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsMuted((prev) => {
                const next = !prev;
                if (next) stopSpeaking();
                return next;
              });
            }}
            className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] text-[#dce0f5]"
          >
            {isMuted ? (
              <VolumeX className="h-4 w-4 text-rose-300" />
            ) : (
              <Volume2 className="h-4 w-4 text-sky-300" />
            )}
            <span>{isMuted ? 'Unmute' : 'Mute'}</span>
          </button>

          <button
            type="button"
            onClick={stopAll}
            className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] text-[#dce0f5]"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            <span>Stop</span>
          </button>
        </div>
        <CameraPanel captureRef={captureRef} />
      </div>

      {/* Transcript / text chat fallback */}
      <div className="glass-panel flex min-h-[200px] flex-1 flex-col overflow-hidden rounded-[24px]">
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-[14px] leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-gradient-to-r from-violet-600/75 to-indigo-500/70 text-white'
                    : 'border border-white/[0.09] bg-white/[0.055] text-[#e8ebfb]'
                }`}
              >
                {m.content || <span className="text-ascend-muted">Thinking…</span>}
              </div>
            </div>
          ))}
          <div ref={messagesEndRef} />
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2 border-t border-white/[0.08] p-3">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type your message (text fallback)…"
            className="flex-1 bg-transparent px-2 text-[14px] text-white placeholder-[#8e95b5] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="Send message"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-violet-500/80 text-white transition hover:bg-violet-500 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>


      <ChooseVoiceModal
        open={voicePickerOpen}
        onClose={() => setVoicePickerOpen(false)}
        selectedVoice={selectedVoice}
        onSelectVoice={handleSelectVoice}
        pace={speechPace}
        onPaceChange={handlePaceChange}
        language={language}
        voiceMode={voiceMode}
      />
    </div>
  );
};
