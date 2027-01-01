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
  History,
  Plus,
  Trash2,
  X,
  Copy,
  Check,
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
import {
  getTtsPaceKey,
  getTtsSpeakerKey,
  loadChatHistory,
  saveChatHistory,
} from '../lib/settings';

interface RecentChatSummary {
  id: string;
  title: string;
  messageCount: number;
  updatedAt: string;
}

interface StoredGuestChat extends RecentChatSummary {
  messages: ChatMessage[];
}

function getGuestChatsKey(userId?: string | null): string {
  return `ascend_recent_chats:${userId ?? 'guest'}`;
}

function makeChatId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function deriveLocalTitle(msgs: ChatMessage[]): string {
  const firstUser = msgs.find((m) => m.role === 'user' && m.content.trim());
  if (!firstUser) return 'New chat';
  const clean = firstUser.content.replace(/\s+/g, ' ').trim();
  return clean.length > 52 ? `${clean.slice(0, 49)}…` : clean;
}

function loadGuestChats(): StoredGuestChat[] {
  try {
    const raw = window.localStorage.getItem(getGuestChatsKey(null));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredGuestChat[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveGuestChats(chats: StoredGuestChat[]): void {
  try {
    window.localStorage.setItem(getGuestChatsKey(null), JSON.stringify(chats.slice(0, 40)));
  } catch {
    // ignore storage errors
  }
}

interface VoiceMentorViewProps {
  userId?: string | null;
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
const MAX_RECORD_SECONDS = 28;

function formatElapsed(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function friendlySttError(raw: string): string {
  if (/30\s*sec|duration|too long/i.test(raw)) {
    return 'Recording is too long (max 30 seconds). Please try a shorter message.';
  }
  if (/^\s*\{|Sarvam STT error/i.test(raw)) {
    return 'Could not transcribe audio. Please try again.';
  }
  return raw || 'Could not transcribe audio. Please try again.';
}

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

type MessageBlock =
  | { type: 'text'; content: string }
  | { type: 'code'; lang: string; content: string };

/** Safely splits a message into plain text and fenced code blocks without HTML injection */
function parseMessageBlocks(content: string): MessageBlock[] {
  const blocks: MessageBlock[] = [];
  const fenceRegex = /```([a-zA-Z0-9_+#.-]*)[ \t]*\r?\n?([\s\S]*?)(```|$)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      const textPart = content.slice(lastIndex, match.index);
      if (textPart.trim()) {
        blocks.push({ type: 'text', content: textPart });
      }
    }
    blocks.push({
      type: 'code',
      lang: (match[1] || 'code').trim(),
      content: match[2].replace(/\n$/, ''),
    });
    lastIndex = fenceRegex.lastIndex;
  }

  if (lastIndex < content.length) {
    const rest = content.slice(lastIndex);
    if (rest.trim()) {
      blocks.push({ type: 'text', content: rest });
    }
  }

  return blocks.length > 0 ? blocks : [{ type: 'text', content }];
}

/** Strips fenced code blocks for TTS so code is never read aloud */
function stripCodeForSpeech(content: string): string {
  const hasCodeBlock = /```/.test(content);
  const withoutCode = content
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!hasCodeBlock) return withoutCode;
  return withoutCode ? `${withoutCode} The code is on your screen.` : 'The code is on your screen.';
}

const CodeBlockCard: React.FC<{ lang: string; code: string }> = ({ lang, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable
    }
  };

  return (
    <div className="my-2 overflow-hidden rounded-xl border border-white/15 bg-[#0c0d1c]/90">
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11.5px] text-[#b9c0de]">
        <span className="font-mono uppercase tracking-wide">{lang || 'code'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-[#dce0f5] transition hover:bg-white/10"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-300" />
              <span className="text-emerald-300">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[12.5px] leading-relaxed text-[#e8ebfb]">
        <code className="whitespace-pre">{code}</code>
      </pre>
    </div>
  );
};

const MessageContent: React.FC<{ content: string }> = ({ content }) => {
  const blocks = parseMessageBlocks(content);
  return (
    <div className="space-y-1.5">
      {blocks.map((block, i) =>
        block.type === 'code' ? (
          <CodeBlockCard key={i} lang={block.lang} code={block.content} />
        ) : (
          <p key={i} className="whitespace-pre-wrap break-words">
            {block.content.trim()}
          </p>
        )
      )}
    </div>
  );
};

export const VoiceMentorView: React.FC<VoiceMentorViewProps> = ({
  userId = null,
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
    const saved = loadChatHistory<ChatMessage>(userId);
    if (saved) return saved;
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

  const [activeChatId, setActiveChatId] = useState<string>(() => makeChatId());
  const [recentChats, setRecentChats] = useState<RecentChatSummary[]>(() => {
    if (userId) return [];
    return loadGuestChats().map(({ id, title, messageCount, updatedAt }) => ({
      id,
      title,
      messageCount,
      updatedAt,
    }));
  });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loadingChatId, setLoadingChatId] = useState<string | null>(null);
  const skipNextSaveRef = useRef(false);
  const chatGenerationRef = useRef(0);

  // Persist active chat messages per user ID (or guest)
  useEffect(() => {
    saveChatHistory(messages, userId);
  }, [messages, userId]);

  // Load recent chats list from PostgreSQL (signed-in) or localStorage (guest)
  useEffect(() => {
    if (!userId) {
      setRecentChats(
        loadGuestChats()
          .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
          .map(({ id, title, messageCount, updatedAt }) => ({
            id,
            title,
            messageCount,
            updatedAt,
          }))
      );
      return;
    }

    let cancelled = false;
    fetch('/api/chats', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { chats?: RecentChatSummary[] } | null) => {
        if (!cancelled && data?.chats) {
          setRecentChats(data.chats);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMsg('Cannot reach the backend server to load recent chats.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Clear saved chat history when triggered from Settings -> Data & privacy
  const prevResetTokenRef = useRef(chatResetToken);
  useEffect(() => {
    if (chatResetToken !== prevResetTokenRef.current) {
      prevResetTokenRef.current = chatResetToken;
      skipNextSaveRef.current = true;
      setActiveChatId(makeChatId());
      setRecentChats([]);
      setMessages([welcomeMessage()]);
    }
  }, [chatResetToken, welcomeMessage]);
  const [input, setInput] = useState('');
  const [sphereState, setSphereState] = useState<SphereState>('idle');
  const [audioLevel, setAudioLevel] = useState(0);
  const [liveCaption, setLiveCaption] = useState('');
  const [recordingSeconds, setRecordingSeconds] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [handsFreeActive, setHandsFreeActive] = useState(false);
  const [voiceMode, setVoiceMode] = useState<'sarvam' | 'browser'>('browser');
  const [llmLabel, setLlmLabel] = useState('Gemini');
  const [voicePickerOpen, setVoicePickerOpen] = useState(false);

  // Auto-save active conversation (text only, never audio or photos) once a user message exists
  useEffect(() => {
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    const hasUserMsg = messages.some((m) => m.role === 'user' && m.content.trim().length > 0);
    if (!hasUserMsg || sphereState === 'thinking') return;

    const timer = window.setTimeout(() => {
      const cleanMessages = messages
        .filter((m) => m.content.trim().length > 0)
        .map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          language: m.language,
          timestamp: m.timestamp,
        }));
      if (cleanMessages.length === 0) return;

      const title = deriveLocalTitle(cleanMessages);
      const updatedAt = new Date().toISOString();

      if (!userId) {
        const existing = loadGuestChats().filter((c) => c.id !== activeChatId);
        const next: StoredGuestChat[] = [
          {
            id: activeChatId,
            title,
            messageCount: cleanMessages.length,
            updatedAt,
            messages: cleanMessages,
          },
          ...existing,
        ];
        saveGuestChats(next);
        setRecentChats(
          next.map(({ id, title: t, messageCount, updatedAt: u }) => ({
            id,
            title: t,
            messageCount,
            updatedAt: u,
          }))
        );
        return;
      }

      fetch(`/api/chats/${encodeURIComponent(activeChatId)}`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: cleanMessages }),
      })
        .then(async (r) => {
          if (r.status === 401) {
            setErrorMsg('Your session expired. Please sign in again to save chats to your account.');
            return null;
          }
          if (!r.ok) {
            const errBody = (await r.json().catch(() => ({}))) as { error?: string };
            setErrorMsg(errBody.error || 'Could not save chat to the server.');
            return null;
          }
          return r.json();
        })
        .then((data: { chat?: RecentChatSummary } | null) => {
          if (!data?.chat) return;
          setRecentChats((prev) => [
            data.chat!,
            ...prev.filter((c) => c.id !== data.chat!.id),
          ]);
        })
        .catch(() => {
          setErrorMsg('Cannot reach the backend server. Your chat could not be saved.');
        });
    }, 500);

    return () => window.clearTimeout(timer);
  }, [activeChatId, messages, sphereState, userId]);

  const handleNewChat = () => {
    chatGenerationRef.current += 1;
    stopAll();
    skipNextSaveRef.current = true;
    setActiveChatId(makeChatId());
    setMessages([welcomeMessage()]);
    setHistoryOpen(false);
  };

  const handleOpenChat = async (chatId: string) => {
    if (chatId === activeChatId) {
      setHistoryOpen(false);
      return;
    }
    chatGenerationRef.current += 1;
    const openGen = chatGenerationRef.current;
    stopAll();

    if (!userId) {
      const found = loadGuestChats().find((c) => c.id === chatId);
      if (!found) return;
      skipNextSaveRef.current = true;
      setActiveChatId(found.id);
      setMessages(found.messages);
      setHistoryOpen(false);
      return;
    }

    setLoadingChatId(chatId);
    try {
      const res = await fetch(`/api/chats/${encodeURIComponent(chatId)}`, {
        credentials: 'include',
      });
      if (!res.ok || chatGenerationRef.current !== openGen) return;
      const data = (await res.json()) as {
        chat?: {
          id: string;
          messages: Array<{
            id: string;
            role: 'user' | 'assistant';
            content: string;
            language?: SupportedLanguage;
            createdAt: string;
          }>;
        };
      };
      if (!data.chat || chatGenerationRef.current !== openGen) return;
      skipNextSaveRef.current = true;
      setActiveChatId(data.chat.id);
      setMessages(
        data.chat.messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          language: m.language,
          timestamp: Date.parse(m.createdAt) || Date.now(),
        }))
      );
      setHistoryOpen(false);
    } catch {
      setErrorMsg('Cannot reach the backend server to open that chat.');
    } finally {
      if (chatGenerationRef.current === openGen) {
        setLoadingChatId(null);
      }
    }
  };

  const handleDeleteChat = async (chatId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (chatId === activeChatId) {
      chatGenerationRef.current += 1;
      stopAll();
    }
    if (!userId) {
      const next = loadGuestChats().filter((c) => c.id !== chatId);
      saveGuestChats(next);
      setRecentChats(
        next.map(({ id, title, messageCount, updatedAt }) => ({
          id,
          title,
          messageCount,
          updatedAt,
        }))
      );
      if (chatId === activeChatId) {
        skipNextSaveRef.current = true;
        setActiveChatId(makeChatId());
        setMessages([welcomeMessage()]);
      }
      return;
    }

    try {
      const res = await fetch(`/api/chats/${encodeURIComponent(chatId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        setErrorMsg('Could not delete that chat. Please try again.');
        return;
      }
      setRecentChats((prev) => prev.filter((c) => c.id !== chatId));
      if (chatId === activeChatId) {
        skipNextSaveRef.current = true;
        setActiveChatId(makeChatId());
        setMessages([welcomeMessage()]);
      }
    } catch {
      setErrorMsg('Cannot reach the backend server to delete that chat.');
    }
  };
  const [selectedVoice, setSelectedVoice] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem(getTtsSpeakerKey(userId));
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
      const raw = window.localStorage.getItem(getTtsPaceKey(userId));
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

  const handleSelectVoice = useCallback(
    (voiceId: string) => {
      if (!SARVAM_VOICES.some((v) => v.id === voiceId)) return;
      setSelectedVoice(voiceId);
      try {
        window.localStorage.setItem(getTtsSpeakerKey(userId), voiceId);
      } catch {
        // ignore storage errors
      }
    },
    [userId]
  );

  const handlePaceChange = useCallback(
    (nextPace: number) => {
      const clamped = Math.min(2.0, Math.max(0.5, nextPace));
      setSpeechPace(clamped);
      onVoiceSpeedChange?.(clamped);
      try {
        window.localStorage.setItem(getTtsPaceKey(userId), String(clamped));
      } catch {
        // ignore storage errors
      }
    },
    [onVoiceSpeedChange, userId]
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
  const recordIntervalRef = useRef<number>(0);
  const maxRecordTimerRef = useRef<number>(0);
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
    if (recordIntervalRef.current) window.clearInterval(recordIntervalRef.current);
    recordIntervalRef.current = 0;
    if (maxRecordTimerRef.current) window.clearTimeout(maxRecordTimerRef.current);
    maxRecordTimerRef.current = 0;
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setRecordingSeconds(null);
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
      const generation = chatGenerationRef.current;

      let fullReply = '';
      let sentenceBuffer = '';
      let lastSpokenLength = 0;
      let announcedCode = false;
      let inCodeFence = false;
      let fenceCarry = '';

      const enqueueSpeakableChunk = (chunk: string) => {
        if (voiceMode !== 'sarvam' || isMuted || !voiceEnabled) return;
        const combined = fenceCarry + chunk;
        fenceCarry = '';
        let idx = 0;

        while (idx < combined.length) {
          const fencePos = combined.indexOf('```', idx);
          if (fencePos === -1) {
            // Keep trailing 1–2 backticks in case a fence spans across chunks
            const tailTicks = combined.match(/`{1,2}$/)?.[0] ?? '';
            const safeSlice = combined.slice(idx, combined.length - tailTicks.length);
            fenceCarry = tailTicks;
            if (!inCodeFence && safeSlice) {
              sentenceBuffer += safeSlice.replace(/`([^`]*)`/g, '$1');
              const { sentences, remainder } = extractCompleteSentences(sentenceBuffer);
              sentenceBuffer = remainder;
              for (const s of sentences) {
                queueSarvamTTS(s, ttsController);
              }
            }
            break;
          }

          const before = combined.slice(idx, fencePos);
          if (!inCodeFence && before) {
            sentenceBuffer += before.replace(/`([^`]*)`/g, '$1');
            const { sentences, remainder } = extractCompleteSentences(sentenceBuffer);
            sentenceBuffer = remainder;
            for (const s of sentences) {
              queueSarvamTTS(s, ttsController);
            }
          }

          inCodeFence = !inCodeFence;
          if (inCodeFence && !announcedCode) {
            announcedCode = true;
            if (sentenceBuffer.trim()) {
              queueSarvamTTS(sentenceBuffer.trim(), ttsController);
              sentenceBuffer = '';
            }
            queueSarvamTTS('The code is on your screen.', ttsController);
          }
          idx = fencePos + 3;
        }
        lastSpokenLength = fullReply.length;
      };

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

        if (chatGenerationRef.current !== generation || controller.signal.aborted) return;

        if (!res.ok) {
          const errBody = await res.json().catch(() => ({ error: res.statusText }));
          throw new Error(errBody.error || `Server error (${res.status})`);
        }

        if (!res.body) throw new Error('Empty stream from server.');

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        const handleSseLine = (rawLine: string) => {
          if (chatGenerationRef.current !== generation || controller.signal.aborted) return;
          const line = rawLine.trim();
          if (!line.startsWith('data:')) return;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) return;
          const payload = JSON.parse(jsonStr) as { token?: string; error?: string };
          if (payload.error) throw new Error(payload.error);
          if (payload.token) {
            fullReply += payload.token;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: fullReply } : m))
            );

            // Stream only non-code sentences straight into Sarvam TTS for low latency!
            enqueueSpeakableChunk(payload.token);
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

        if (voiceMode === 'sarvam' && !isMuted && voiceEnabled) {
          if (!inCodeFence && fenceCarry && lastSpokenLength === fullReply.length) {
            sentenceBuffer += fenceCarry;
          }
          const tail = stripCodeForSpeech(sentenceBuffer);
          if (tail && !(announcedCode && tail === 'The code is on your screen.')) {
            queueSarvamTTS(tail, ttsController);
          } else if (ttsQueueCountRef.current === 0) {
            if (handsFreeRef.current) {
              scheduleRestartListening(300);
            } else {
              updateSphere('idle');
            }
          }
        } else {
          speakBrowserFallback(stripCodeForSpeech(fullReply));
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
        const msg = err instanceof Error ? err.message : 'Could not transcribe audio.';
        setErrorMsg(friendlySttError(msg));
        setLiveCaption('');
        updateSphere('error');
      }
    };

    recorder.start(250);
    setRecordingSeconds(0);
    const startedAt = Date.now();
    recordIntervalRef.current = window.setInterval(() => {
      const elapsed = Math.min(MAX_RECORD_SECONDS, Math.floor((Date.now() - startedAt) / 1000));
      setRecordingSeconds(elapsed);
    }, 250);
    // Sarvam STT rejects audio > 30s — auto-stop at 28s and send what was recorded
    maxRecordTimerRef.current = window.setTimeout(() => {
      maxRecordTimerRef.current = 0;
      if (recorder.state === 'recording') {
        setLiveCaption('Reached 28s limit — sending recording…');
        recorder.stop();
      }
    }, MAX_RECORD_SECONDS * 1000);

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

          {recordingSeconds !== null && (
            <span
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 font-mono text-[12px] text-rose-200"
              aria-live="polite"
            >
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
              {formatElapsed(recordingSeconds)} / {formatElapsed(MAX_RECORD_SECONDS)}
            </span>
          )}
        </div>
        <CameraPanel captureRef={captureRef} />
      </div>

      {/* Recent chats bar (mobile toggle + New chat) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setHistoryOpen((prev) => !prev)}
          className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] text-[#dce0f5]"
        >
          <History className="h-3.5 w-3.5 text-sky-300" />
          <span>Recent chats ({recentChats.length})</span>
        </button>

        <button
          type="button"
          onClick={handleNewChat}
          className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] text-white"
        >
          <Plus className="h-3.5 w-3.5 text-violet-300" />
          <span>New chat</span>
        </button>
      </div>

      {historyOpen && (
        <div className="glass-panel rounded-[20px] p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[12px] font-semibold uppercase tracking-wider text-sky-300">
              Recent chats
            </p>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              aria-label="Close recent chats"
              className="rounded-lg p-1 text-ascend-muted hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {recentChats.length === 0 ? (
            <p className="py-3 text-center text-[12.5px] text-ascend-muted">
              No saved chats yet. Ask a question to start one.
            </p>
          ) : (
            <div className="max-h-[220px] space-y-1.5 overflow-y-auto pr-1">
              {recentChats.map((chat) => {
                const isActive = chat.id === activeChatId;
                return (
                  <div
                    key={chat.id}
                    onClick={() => void handleOpenChat(chat.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void handleOpenChat(chat.id);
                      }
                    }}
                    className={`group flex cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition ${
                      isActive
                        ? 'nav-item-active text-white'
                        : 'border border-transparent bg-white/[0.03] text-[#dce0f5] hover:bg-white/[0.07]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium">
                        {loadingChatId === chat.id ? 'Loading…' : chat.title}
                      </p>
                      <p className="text-[11px] text-ascend-dim">
                        {chat.messageCount} messages
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => void handleDeleteChat(chat.id, e)}
                      aria-label={`Delete chat ${chat.title}`}
                      title="Delete chat"
                      className="rounded-lg p-1.5 text-ascend-muted opacity-80 transition hover:bg-rose-500/20 hover:text-rose-200"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Transcript / text chat fallback */}
      <div className="glass-panel flex min-h-[200px] flex-1 flex-col overflow-hidden rounded-[24px]">
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[90%] rounded-2xl px-4 py-2.5 text-[14px] leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-gradient-to-r from-violet-600/75 to-indigo-500/70 text-white'
                    : 'border border-white/[0.09] bg-white/[0.055] text-[#e8ebfb]'
                }`}
              >
                {m.content ? (
                  <MessageContent content={m.content} />
                ) : (
                  <span className="text-ascend-muted">Thinking…</span>
                )}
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
