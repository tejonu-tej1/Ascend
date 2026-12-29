import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Plus, Send, Square, Volume2, VolumeX } from 'lucide-react';
import { api, streamSse, formatRelativeTime } from '../lib/api';
import type { NavSection, TalkBackMessage, TalkBackSession } from '../lib/types';
import { PageHeader, ProviderBanner } from '../components/Ui';

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const LANGUAGES = [
  { code: 'en-IN' as const, label: 'English' },
  { code: 'te-IN' as const, label: 'Telugu (తెలుగు)' },
  { code: 'hi-IN' as const, label: 'Hindi (हिन्दी)' },
];

export function TalkBackPage({ onNavigate }: { onNavigate: (s: NavSection) => void }) {
  const [sessions, setSessions] = useState<TalkBackSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<TalkBackMessage[]>([]);
  const [persona, setPersona] = useState<'ORION' | 'IRIS'>('ORION');
  const [language, setLanguage] = useState<'en-IN' | 'te-IN' | 'hi-IN'>('en-IN');
  const [voiceOutput, setVoiceOutput] = useState(true);
  const [textInput, setTextInput] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [err, setErr] = useState('');
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadSessions = async () => {
    const res = await api<{ sessions: TalkBackSession[] }>('/api/talkback/sessions');
    setSessions(res.sessions);
  };

  useEffect(() => {
    void loadSessions();
    const updateVoices = () => setVoices(window.speechSynthesis?.getVoices?.() || []);
    updateVoices();
    window.speechSynthesis?.addEventListener?.('voiceschanged', updateVoices);
    return () => {
      window.speechSynthesis?.removeEventListener?.('voiceschanged', updateVoices);
      stopAllOutput();
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, interimTranscript]);

  const stopAllOutput = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    window.speechSynthesis?.cancel?.();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setSpeaking(false);
    setStreaming(false);
  };

  const openSession = async (id: string) => {
    stopAllOutput();
    const res = await api<{ session: TalkBackSession; messages: TalkBackMessage[] }>(`/api/talkback/sessions/${id}`);
    setActiveSessionId(res.session.id);
    setPersona(res.session.active_persona);
    setLanguage(res.session.language);
    setMessages(res.messages);
  };

  const pickBrowserVoice = (targetPersona: 'ORION' | 'IRIS', lang: string): SpeechSynthesisVoice | null => {
    if (!voices.length) return null;
    const prefix = lang.slice(0, 2).toLowerCase();
    const langMatches = voices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
    const pool = langMatches.length ? langMatches : voices;

    const maleHints = ['male', 'david', 'mark', 'daniel', 'rishi', 'prabhat', 'hemant', 'mohan', 'george', 'alex'];
    const femaleHints = ['female', 'zira', 'samantha', 'heera', 'swara', 'shruti', 'veena', 'aria', 'susan', 'karen', 'neerja'];
    const hints = targetPersona === 'ORION' ? maleHints : femaleHints;
    const hinted = pool.find((v) => hints.some((h) => v.name.toLowerCase().includes(h)));
    return hinted || pool[0] || null;
  };

  const speakResponse = async (text: string, targetPersona: 'ORION' | 'IRIS', lang: string) => {
    if (!voiceOutput || !text.trim()) return;
    setSpeaking(true);

    // Prefer OpenAI cloud TTS if configured on server, fall back seamlessly to browser SpeechSynthesis
    try {
      const res = await fetch('/api/talkback/tts', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, persona: targetPersona }),
      });
      if (res.ok && res.headers.get('content-type')?.includes('audio')) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => {
          URL.revokeObjectURL(url);
          setSpeaking(false);
        };
        await audio.play();
        return;
      }
    } catch {
      // fall back to Web Speech Synthesis
    }

    if (!('speechSynthesis' in window)) {
      setSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const cleaned = text.replace(/[#*_`>]/g, '');
    const utter = new SpeechSynthesisUtterance(cleaned);
    utter.lang = lang;
    utter.rate = targetPersona === 'ORION' ? 0.98 : 1.02;
    utter.pitch = targetPersona === 'ORION' ? 0.88 : 1.08;
    const voice = pickBrowserVoice(targetPersona, lang);
    if (voice) utter.voice = voice;
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utter);
  };

  const sendUtterance = async (utterance: string) => {
    const clean = utterance.trim();
    if (!clean) return;
    stopAllOutput();
    setErr('');
    setStreaming(true);

    const now = new Date().toISOString();
    const tempUserId = `u_${Date.now()}`;
    const tempAsstId = `a_${Date.now()}`;
    const chosenPersona = persona;
    const chosenLang = language;

    setMessages((prev) => [
      ...prev,
      { id: tempUserId, session_id: activeSessionId || '', role: 'user', persona: chosenPersona, language: chosenLang, content: clean, created_at: now },
      { id: tempAsstId, session_id: activeSessionId || '', role: 'assistant', persona: chosenPersona, language: chosenLang, content: '', created_at: now },
    ]);

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let finalReply = '';

    try {
      await streamSse(
        '/api/talkback/chat',
        {
          sessionId: activeSessionId || undefined,
          persona: chosenPersona,
          language: chosenLang,
          message: clean,
          model: 'auto',
        },
        (event, data) => {
          if (event === 'meta' && typeof data.sessionId === 'string') {
            setActiveSessionId(data.sessionId);
          } else if (event === 'delta') {
            const chunk = String(data.text || '');
            finalReply += chunk;
            setMessages((prev) => prev.map((m) => (m.id === tempAsstId ? { ...m, content: m.content + chunk } : m)));
          } else if (event === 'done') {
            void loadSessions();
            void speakResponse(finalReply, chosenPersona, chosenLang);
          } else if (event === 'error') {
            setErr(String(data.message || 'TalkBack error'));
            setMessages((prev) => prev.filter((m) => !(m.id === tempAsstId && !m.content)));
          }
        },
        ctrl.signal
      );
    } catch (e) {
      if (!ctrl.signal.aborted) {
        setErr(e instanceof Error ? e.message : 'TalkBack connection error.');
        setMessages((prev) => prev.filter((m) => !(m.id === tempAsstId && !m.content)));
      }
    } finally {
      setStreaming(false);
    }
  };

  const toggleMic = () => {
    // Barge-in interruption: stop current AI voice/stream immediately
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    stopAllOutput();
    setErr('');

    const Ctor = (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionInstance; webkitSpeechRecognition?: new () => SpeechRecognitionInstance })
      .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionInstance }).webkitSpeechRecognition;

    if (!Ctor) {
      setErr('Your browser does not support SpeechRecognition. Type below or use Chrome/Edge for live microphone input.');
      return;
    }

    const rec = new Ctor();
    rec.lang = language;
    rec.interimResults = true;
    rec.continuous = false;
    recRef.current = rec;
    let finalChunk = '';

    rec.onresult = (e) => {
      let interim = '';
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalChunk += res[0].transcript + ' ';
        else interim += res[0].transcript;
      }
      setInterimTranscript(finalChunk + interim);
    };
    rec.onerror = (e) => {
      if (e.error !== 'aborted') setErr(`Microphone error: ${e.error}`);
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
      const captured = finalChunk.trim();
      setInterimTranscript('');
      if (captured) void sendUtterance(captured);
    };
    setListening(true);
    rec.start();
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8">
      <PageHeader
        title="TalkBack AI"
        subtitle="Multilingual conversational voice assistants sharing authorized context across English, Telugu, and Hindi with interruption support."
        action={
          <button
            type="button"
            onClick={() => {
              stopAllOutput();
              setActiveSessionId(null);
              setMessages([]);
            }}
            className="px-3.5 py-2 rounded-xl glass-subtle text-xs text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> New Session
          </button>
        }
      />

      {/* Persona & Language Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        {[
          {
            id: 'ORION' as const,
            title: 'ORION',
            desc: 'Analytical & strategic voice · Male natural tone',
            accent: 'border-cyan-500/45 bg-cyan-500/10',
          },
          {
            id: 'IRIS' as const,
            title: 'IRIS',
            desc: 'Warm & conversational voice · Female natural tone',
            accent: 'border-violet-500/45 bg-violet-500/10',
          },
        ].map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setPersona(p.id)}
            className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
              persona === p.id ? p.accent : 'glass-subtle hover:border-white/15'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-base font-semibold tracking-wide text-zinc-100">{p.title}</span>
              <span className={`text-[10px] uppercase font-medium px-2 py-0.5 rounded-full ${persona === p.id ? 'bg-white/10 text-zinc-100' : 'text-zinc-500'}`}>
                {persona === p.id ? 'Active' : 'Switch'}
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-1">{p.desc}</p>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-black/40 border border-white/[0.06]">
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => setLanguage(l.code)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                language === l.code ? 'bg-white/[0.1] text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {(speaking || streaming) && (
            <button
              type="button"
              onClick={stopAllOutput}
              className="px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Square className="w-3 h-3" /> Interrupt
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (voiceOutput) window.speechSynthesis?.cancel?.();
              setVoiceOutput((v) => !v);
            }}
            className="px-3 py-1.5 rounded-lg glass-subtle text-xs text-zinc-300 inline-flex items-center gap-1.5 cursor-pointer"
          >
            {voiceOutput ? <Volume2 className="w-3.5 h-3.5 text-cyan-400" /> : <VolumeX className="w-3.5 h-3.5 text-zinc-500" />}
            <span>Voice {voiceOutput ? 'On' : 'Muted'}</span>
          </button>
        </div>
      </div>

      {err && <div className="mb-4"><ProviderBanner message={err} onConfigure={() => onNavigate('settings')} /></div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-3 space-y-2">
          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500 px-1">Transcripts</h3>
          {sessions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => void openSession(s.id)}
              className={`w-full p-3 rounded-xl border text-left cursor-pointer ${
                activeSessionId === s.id ? 'bg-white/[0.06] border-white/20' : 'glass-subtle hover:border-white/15'
              }`}
            >
              <div className="text-xs font-medium text-zinc-200 truncate">{s.title}</div>
              <div className="text-[10px] text-zinc-500 mt-0.5">
                {s.active_persona} · {s.language} · {formatRelativeTime(s.updated_at)}
              </div>
            </button>
          ))}
          {sessions.length === 0 && <p className="text-xs text-zinc-600 px-1">No TalkBack transcripts yet.</p>}
        </div>

        <div className="lg:col-span-9 glass-panel rounded-2xl flex flex-col h-[520px] overflow-hidden">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {messages.length === 0 && !interimTranscript && (
              <div className="h-full flex flex-col items-center justify-center text-center">
                <button
                  type="button"
                  onClick={toggleMic}
                  className={`w-16 h-16 rounded-full border flex items-center justify-center mb-4 cursor-pointer transition-all ${
                    listening
                      ? 'bg-rose-500/20 border-rose-400 text-rose-300 animate-pulse'
                      : 'bg-white/[0.04] border-white/15 text-zinc-200 hover:border-cyan-400/50'
                  }`}
                >
                  <Mic className="w-6 h-6" />
                </button>
                <p className="text-sm font-medium text-zinc-200">
                  Speak with {persona} in {LANGUAGES.find((l) => l.code === language)?.label}
                </p>
                <p className="text-xs text-zinc-500 mt-1 max-w-sm">
                  Switch seamlessly between ORION and IRIS mid-conversation — both share authorized transcript context.
                </p>
              </div>
            )}

            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-violet-600/20 border border-violet-500/25 text-zinc-100'
                      : m.persona === 'ORION'
                      ? 'bg-cyan-500/10 border border-cyan-500/20 text-zinc-100'
                      : 'bg-violet-500/10 border border-violet-500/20 text-zinc-100'
                  }`}
                >
                  <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-400 mb-1">
                    {m.role === 'user' ? 'You' : m.persona || persona} · {m.language}
                  </div>
                  <div className="whitespace-pre-wrap">{m.content || (streaming ? '...' : '')}</div>
                </div>
              </div>
            ))}

            {interimTranscript && (
              <div className="flex justify-end">
                <div className="max-w-[82%] rounded-2xl px-4 py-2.5 text-sm italic text-zinc-300 border border-dashed border-white/20">
                  {interimTranscript}
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <div className="p-3 border-t border-white/[0.06] bg-black/30 flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMic}
              className={`p-2.5 rounded-xl border cursor-pointer transition-colors ${
                listening
                  ? 'bg-rose-500/25 border-rose-400/50 text-rose-200 animate-pulse'
                  : 'bg-white/[0.05] border-white/[0.1] text-zinc-200 hover:bg-white/[0.1]'
              }`}
              title={listening ? 'Stop listening' : 'Start microphone'}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const val = textInput;
                  setTextInput('');
                  void sendUtterance(val);
                }
              }}
              placeholder={`Speak or type to ${persona}...`}
              className="ascend-input flex-1 rounded-xl px-3.5 py-2 text-sm"
            />
            <button
              type="button"
              disabled={!textInput.trim() || streaming}
              onClick={() => {
                const val = textInput;
                setTextInput('');
                void sendUtterance(val);
              }}
              className="p-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
