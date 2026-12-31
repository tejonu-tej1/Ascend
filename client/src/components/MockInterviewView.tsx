import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Loader2,
  Mic,
  Play,
  RotateCcw,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  AuthUser,
  StudentProfile,
  SupportedLanguage,
} from '../types';

interface SessionResultItem {
  question: string;
  answer: string;
  score: number;
  sufficient: boolean;
  feedback: string;
  betterAnswer: string;
}

interface SessionReport {
  marks: number;
  outOf: number;
  results: SessionResultItem[];
  saved?: boolean;
}

interface InterviewStepResponse {
  id?: string;
  done?: boolean;
  question?: string;
  number?: number;
  total?: number;
  marks?: number;
  outOf?: number;
  results?: SessionResultItem[];
  saved?: boolean;
  error?: string;
}

const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // Keep under Vercel's 4.5 MB payload cap

const LANGUAGE_NAME_MAP: Record<SupportedLanguage, string> = {
  en: 'English',
  te: 'Telugu',
  hi: 'Hindi',
  mixed: 'English',
};

interface CaptionRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((ev?: { error?: string }) => void) | null;
  start: () => void;
  abort: () => void;
}

const joinCaption = (a: string, b: string) => `${a} ${b}`.trim();

interface MockInterviewViewProps {
  user: AuthUser | null;
  language: SupportedLanguage;
  defaultRole?: string;
  defaultTotalQuestions?: number;
  voiceEnabledSetting?: boolean;
  voiceVolume?: number;
  voiceSpeed?: number;
  liveCaptionsEnabled?: boolean;
  onViewReports: () => void;
}

export const MockInterviewView: React.FC<MockInterviewViewProps> = ({
  user,
  language,
  defaultRole = '',
  defaultTotalQuestions = 6,
  voiceEnabledSetting = true,
  voiceVolume = 1.0,
  voiceSpeed = 1.0,
  liveCaptionsEnabled = false,
  onViewReports,
}) => {
  const [phase, setPhase] = useState<'setup' | 'active' | 'evaluating' | 'report'>('setup');
  const [course, setCourse] = useState('');
  const [targetRole, setTargetRole] = useState(defaultRole);
  const [difficulty, setDifficulty] = useState<'beginner' | 'intermediate' | 'advanced'>(
    'intermediate'
  );
  const [totalQuestions, setTotalQuestions] = useState(defaultTotalQuestions);
  const [questionNumber, setQuestionNumber] = useState(1);

  const [interviewId, setInterviewId] = useState<string | null>(null);
  const [currentQuestion, setCurrentQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [loadingQuestion, setLoadingQuestion] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [checkingAnswer, setCheckingAnswer] = useState(false);
  const [answerStage, setAnswerStage] = useState<'recording' | 'review'>('recording');
  const [listening, setListening] = useState(false);
  const [speakingQuestion, setSpeakingQuestion] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(voiceEnabledSetting);
  const [liveCaption, setLiveCaption] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<SessionReport | null>(null);
  const sendingRef = useRef(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const wantMicRef = useRef(false);
  const captionRecRef = useRef<CaptionRecognitionLike | null>(null);
  const captionSavedRef = useRef('');
  const captionSessionRef = useRef('');
  const captionWantRef = useRef(false);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const currentAudioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    setVoiceEnabled(voiceEnabledSetting);
  }, [voiceEnabledSetting]);

  useEffect(() => {
    if (defaultRole) setTargetRole((prev) => prev || defaultRole);
  }, [defaultRole]);

  useEffect(() => {
    setTotalQuestions(defaultTotalQuestions);
  }, [defaultTotalQuestions]);

  const stopCaption = useCallback(() => {
    captionWantRef.current = false;
    if (captionSessionRef.current) {
      captionSavedRef.current = joinCaption(captionSavedRef.current, captionSessionRef.current);
      captionSessionRef.current = '';
    }
    if (captionRecRef.current) {
      try {
        captionRecRef.current.abort();
      } catch {
        // ignore
      }
    }
  }, []);

  const clearCaption = useCallback(() => {
    captionSavedRef.current = '';
    captionSessionRef.current = '';
    setLiveCaption('');
  }, []);

  const startCaption = useCallback(() => {
    if (!liveCaptionsEnabled) return;
    const win = window as unknown as {
      SpeechRecognition?: new () => CaptionRecognitionLike;
      webkitSpeechRecognition?: new () => CaptionRecognitionLike;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) return;
    if (!captionRecRef.current) {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (e) => {
        const parts: string[] = [];
        for (let i = 0; i < e.results.length; i += 1) {
          const text = e.results[i]?.[0]?.transcript?.trim() ?? '';
          const last = parts[parts.length - 1];
          if (last && text.toLowerCase().startsWith(last.toLowerCase())) parts.pop();
          if (text) parts.push(text);
        }
        captionSessionRef.current = parts.join(' ');
        if (mountedRef.current) {
          setLiveCaption(joinCaption(captionSavedRef.current, captionSessionRef.current));
        }
      };
      rec.onerror = () => {};
      rec.onend = () => {
        if (captionSessionRef.current) {
          captionSavedRef.current = joinCaption(captionSavedRef.current, captionSessionRef.current);
          captionSessionRef.current = '';
        }
        if (captionWantRef.current && mountedRef.current) {
          try {
            rec.start();
          } catch {
            // ignore
          }
        }
      };
      captionRecRef.current = rec;
    }
    captionRecRef.current.lang = language === 'te' ? 'te-IN' : 'en-IN';
    captionWantRef.current = true;
    try {
      captionRecRef.current.start();
    } catch {
      // already running
    }
  }, [language, liveCaptionsEnabled]);

  const ensureMicStream = useCallback(async (): Promise<MediaStream | null> => {
    if (streamRef.current && streamRef.current.active) {
      return streamRef.current;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone API is unavailable in this browser.');
      return null;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    streamRef.current = stream;
    return stream;
  }, []);

  const pickSupportedMimeType = (): string => {
    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
    ];
    for (const mime of candidates) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    }
    return '';
  };

  const startListening = useCallback(async () => {
    wantMicRef.current = true;
    try {
      const stream = await ensureMicStream();
      if (!stream || !wantMicRef.current || !mountedRef.current) return;

      const existing = recorderRef.current;
      if (existing?.state === 'paused') {
        existing.resume();
        setListening(true);
        startCaption();
        return;
      }
      if (existing?.state === 'recording') {
        setListening(true);
        startCaption();
        return;
      }

      chunksRef.current = [];
      const mimeType = pickSupportedMimeType();
      const recorderOptions: MediaRecorderOptions = {
        audioBitsPerSecond: 32000,
        ...(mimeType ? { mimeType } : {}),
      };
      const current = new MediaRecorder(stream, recorderOptions);

      current.ondataavailable = (e) => {
        if (recorderRef.current === current && e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };
      current.onerror = (ev) => {
        console.error('MediaRecorder error:', ev);
        if (mountedRef.current) {
          setListening(false);
          setError('Microphone recording failed. Please try clicking Record again.');
        }
      };

      recorderRef.current = current;
      // Timeslice ensures chunks are continuously flushed during recording
      current.start(250);
      setListening(true);
      startCaption();
    } catch (err) {
      console.error(err);
      wantMicRef.current = false;
      if (mountedRef.current) {
        setListening(false);
        setError('Microphone is not available. Check the browser permission.');
      }
    }
  }, [ensureMicStream, startCaption]);

  const stopListening = useCallback(() => {
    // Pauses and keeps what was said
    wantMicRef.current = false;
    setListening(false);
    stopCaption();
    const rec = recorderRef.current;
    if (rec?.state === 'recording') {
      rec.pause();
    }
  }, [stopCaption]);

  const resetAnswer = useCallback(() => {
    // Discards the recording
    const old = recorderRef.current;
    recorderRef.current = null;
    chunksRef.current = [];
    if (old && old.state !== 'inactive') {
      old.ondataavailable = null;
      old.onstop = null;
      old.stop();
    }
    setAnswer('');
  }, []);

  const getAnswer = useCallback(async (): Promise<string> => {
    wantMicRef.current = false;
    setListening(false);
    const rec = recorderRef.current;

    if (rec && rec.state !== 'inactive') {
      await new Promise<void>((done) => {
        const timer = window.setTimeout(done, 1500);
        rec.onstop = () => {
          window.clearTimeout(timer);
          done();
        };
        try {
          rec.stop();
        } catch {
          window.clearTimeout(timer);
          done();
        }
      });
    }

    const recordedChunks = chunksRef.current;
    const mimeType = rec?.mimeType || recordedChunks[0]?.type || 'audio/webm';
    recorderRef.current = null;
    chunksRef.current = [];

    if (!recordedChunks.length) return '';
    const audio = new Blob(recordedChunks, { type: mimeType });
    if (audio.size < 100) return '';
    if (audio.size > MAX_AUDIO_BYTES) {
      throw new Error(
        'That recording is too large to upload (max 4 MB). Please record a shorter answer or type it below.'
      );
    }

    const res = await fetch('/api/interview/transcribe', {
      method: 'POST',
      headers: {
        'Content-Type': audio.type || 'audio/webm',
        'x-language': language,
        ...(interviewId ? { 'x-interview-id': interviewId } : {}),
      },
      body: audio,
    });
    if (res.status === 413) {
      throw new Error(
        'That recording is too large to upload (max 4 MB). Please record a shorter answer or type it below.'
      );
    }
    const data = (await res.json()) as { transcript?: string; error?: string };
    if (!res.ok) throw new Error(data.error || `Transcription failed (${res.status})`);
    return (data.transcript || '').trim();
  }, [interviewId, language]);

  const stopQuestionAudio = useCallback(() => {
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (currentAudioRef.current) {
      currentAudioRef.current.onended = null;
      currentAudioRef.current.onerror = null;
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
    }
    if (currentAudioUrlRef.current) {
      URL.revokeObjectURL(currentAudioUrlRef.current);
      currentAudioUrlRef.current = null;
    }
    setSpeakingQuestion(false);
  }, []);

  const speakQuestion = useCallback(
    async (text: string, { onStart, onEnd }: { onStart?: () => void; onEnd?: () => void } = {}) => {
      stopQuestionAudio();
      const controller = new AbortController();
      ttsAbortRef.current = controller;

      onStart?.();
      setSpeakingQuestion(true);
      try {
        const res = await fetch('/api/voice/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, language, pace: voiceSpeed }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`TTS failed: ${res.status}`);
        const blob = await res.blob();
        if (controller.signal.aborted || !mountedRef.current) return;

        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        // Pace is applied once on the server by Sarvam TTS; apply only volume here
        audio.volume = Math.min(1, Math.max(0, voiceVolume));
        currentAudioUrlRef.current = url;
        currentAudioRef.current = audio;

        const finish = () => {
          if (currentAudioRef.current === audio) {
            currentAudioRef.current = null;
          }
          if (currentAudioUrlRef.current === url) {
            URL.revokeObjectURL(url);
            currentAudioUrlRef.current = null;
          }
          if (ttsAbortRef.current === controller) {
            ttsAbortRef.current = null;
          }
          if (mountedRef.current && !controller.signal.aborted) {
            setSpeakingQuestion(false);
            onEnd?.();
          }
        };

        audio.onended = finish;
        audio.onerror = finish;
        await audio.play();
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error(err);
        stopQuestionAudio();
        if (mountedRef.current) {
          onEnd?.();
        }
      }
    },
    [language, stopQuestionAudio, voiceSpeed, voiceVolume]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopQuestionAudio();
      wantMicRef.current = false;
      const old = recorderRef.current;
      recorderRef.current = null;
      chunksRef.current = [];
      if (old && old.state !== 'inactive') {
        old.ondataavailable = null;
        old.onstop = null;
        old.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [stopQuestionAudio]);

  // Prefill from student profile when signed in
  useEffect(() => {
    if (!user) return;
    fetch('/api/profile')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { profile?: StudentProfile } | null) => {
        if (!data?.profile) return;
        if (data.profile.course) setCourse((prev) => prev || data.profile!.course);
        if (data.profile.goal) setTargetRole((prev) => prev || data.profile!.goal);
      })
      .catch(() => {});
  }, [user]);

  const postInterview = async (
    path: 'start' | 'answer',
    body: Record<string, unknown>
  ): Promise<InterviewStepResponse> => {
    const res = await fetch(`/api/interview/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as InterviewStepResponse;
    if (!res.ok) throw new Error(data.error || `Interview request failed (${res.status})`);
    return data;
  };

  const askQuestion = useCallback(
    (data: { question: string; number: number; total: number }) => {
      stopListening();
      resetAnswer();
      clearCaption();
      setAnswerStage('recording');
      setQuestionNumber(data.number);
      setTotalQuestions(data.total);
      setCurrentQuestion(data.question);
      if (voiceEnabled) {
        void speakQuestion(data.question, {
          onStart: () => stopListening(),
          onEnd: () => void startListening(),
        });
      }
    },
    [clearCaption, resetAnswer, speakQuestion, startListening, stopListening, voiceEnabled]
  );

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetRole.trim()) return;
    stopQuestionAudio();
    stopListening();
    setReport(null);
    setError(null);
    resetAnswer();
    setAnswerStage('recording');
    setLoadingQuestion(true);
    setPhase('active');

    // Request mic permission during the user's click gesture so it works reliably after TTS
    if (voiceEnabled) {
      try {
        await ensureMicStream();
      } catch {
        setError('Microphone permission is blocked. Allow mic access in your browser or type your answers.');
      }
    }

    try {
      const langName = LANGUAGE_NAME_MAP[language] ?? 'English';
      const data = await postInterview('start', {
        role: targetRole.trim(),
        course: course.trim(),
        language: langName,
        total: totalQuestions,
      });
      if (!data.id || !data.question) {
        throw new Error('Could not start the interview.');
      }
      setInterviewId(data.id);
      askQuestion({
        question: data.question,
        number: data.number ?? 1,
        total: data.total ?? totalQuestions,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start interview.');
      setPhase('setup');
    } finally {
      setLoadingQuestion(false);
    }
  };

  const handleStopAndReview = async () => {
    if (!interviewId || transcribing || checkingAnswer) return;
    stopQuestionAudio();
    stopCaption();
    setError(null);
    setTranscribing(true);

    try {
      const recordedTranscript = await getAnswer();
      if (!recordedTranscript && !answer.trim()) {
        resetAnswer();
        setAnswerStage('recording');
        void startListening();
        setError("I couldn't hear an answer. Please say it again, then tap Stop & review.");
        return;
      }
      if (recordedTranscript) {
        setAnswer(recordedTranscript);
      }
      setAnswerStage('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not transcribe audio. Please try again.');
    } finally {
      setTranscribing(false);
    }
  };

  const handleRecordAgain = () => {
    stopQuestionAudio();
    setError(null);
    resetAnswer();
    setAnswerStage('recording');
    void startListening();
  };

  const handleSubmitAnswer = async () => {
    if (!interviewId || sendingRef.current) return;
    sendingRef.current = true;
    setCheckingAnswer(true);
    setError(null);

    stopQuestionAudio();
    stopListening();

    try {
      // Score exactly the edited text in the textarea
      const data = await postInterview('answer', {
        id: interviewId,
        answer: answer.trim(),
      });
      if (!data.done) {
        if (!data.question) {
          throw new Error('Could not load next question.');
        }
        askQuestion({
          question: data.question,
          number: data.number ?? questionNumber + 1,
          total: data.total ?? totalQuestions,
        });
        return;
      }

      setInterviewId(null);
      setReport({
        marks: data.marks ?? 0,
        outOf: data.outOf ?? totalQuestions * 10,
        results: data.results ?? [],
        saved: Boolean(data.saved),
      });
      setPhase('report');
    } catch (err) {
      // Keep the edited text intact so the user can retry
      setError(
        err instanceof Error ? err.message : 'Could not check the answer. Please submit again.'
      );
    } finally {
      sendingRef.current = false;
      setCheckingAnswer(false);
    }
  };

  const handleVoiceInput = () => {
    if (listening) {
      stopListening();
      return;
    }
    stopQuestionAudio();
    void startListening();
  };

  if (phase === 'setup') {
    return (
      <div className="mx-auto flex w-full max-w-[740px] flex-1 flex-col justify-center py-4">
        <div className="glass-panel rounded-[26px] p-7">
          <h1 className="text-[26px] font-bold text-white">Mock Interview</h1>
          <p className="mt-1.5 text-[14px] text-ascend-muted">
            Adaptive questions tailored to your course and target role, followed by a rubric-based
            report with direct evidence from your answers.
          </p>

          <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-400/20 bg-emerald-500/10 px-3.5 py-2.5 text-[12.5px] text-emerald-200">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              Fair evaluation: scores are based only on answer content — never confidence or
              personality from voice.
            </span>
          </div>

          <form onSubmit={handleStart} className="mt-6 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[12.5px] text-[#c8cde3]">Course / Degree</label>
                <input
                  type="text"
                  value={course}
                  onChange={(e) => setCourse(e.target.value)}
                  placeholder="e.g. B.Tech CSE"
                  className="w-full rounded-xl border border-white/12 bg-white/[0.045] px-3.5 py-2.5 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[12.5px] text-[#c8cde3]">Target role *</label>
                <input
                  type="text"
                  required
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value)}
                  placeholder="e.g. Software Engineer Intern"
                  className="w-full rounded-xl border border-white/12 bg-white/[0.045] px-3.5 py-2.5 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[12.5px] text-[#c8cde3]">Difficulty</label>
                <select
                  value={difficulty}
                  onChange={(e) =>
                    setDifficulty(e.target.value as 'beginner' | 'intermediate' | 'advanced')
                  }
                  className="w-full rounded-xl border border-white/12 bg-[#14152b] px-3.5 py-2.5 text-[14px] text-white focus:border-violet-400/60 focus:outline-none"
                >
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[12.5px] text-[#c8cde3]">Questions</label>
                <select
                  value={totalQuestions}
                  onChange={(e) => setTotalQuestions(Number(e.target.value))}
                  className="w-full rounded-xl border border-white/12 bg-[#14152b] px-3.5 py-2.5 text-[14px] text-white focus:border-violet-400/60 focus:outline-none"
                >
                  {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                    <option key={n} value={n}>
                      {n} questions
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-[13px] text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              className="voice-orb-btn inline-flex items-center gap-2 rounded-full px-6 py-2.5 text-[14px] font-semibold text-white"
            >
              <Play className="h-4 w-4" />
              <span>Start interview</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (phase === 'evaluating') {
    return (
      <div className="mx-auto flex w-full max-w-[680px] flex-1 flex-col items-center justify-center py-8">
        <div className="glass-panel flex flex-col items-center rounded-[26px] p-10 text-center">
          <Loader2 className="h-9 w-9 animate-spin text-sky-300" />
          <h2 className="mt-4 text-[20px] font-semibold text-white">
            Scoring your answers against the rubric…
          </h2>
          <p className="mt-2 max-w-[400px] text-[13.5px] text-ascend-muted">
            Checking relevance, clarity, structure, technical accuracy, and communication using
            direct evidence from your responses.
          </p>
        </div>
      </div>
    );
  }

  if (phase === 'report' && report) {
    return (
      <div className="mx-auto flex w-full max-w-[860px] flex-1 flex-col gap-5 py-3">
        <div className="glass-panel rounded-[24px] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-[12px] font-medium uppercase tracking-wider text-sky-300">
                Mock Interview Report · {targetRole}
              </p>
              <h1 className="mt-1 text-[26px] font-bold text-white">
                Total: {report.marks}/{report.outOf}
              </h1>
              <p className="mt-2 max-w-[580px] text-[14px] leading-relaxed text-[#cfd4eb]">
                Scored across {report.results.length} adaptive questions (correctness 5,
                completeness 3, clarity 2).
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setPhase('setup');
                  setInterviewId(null);
                  setReport(null);
                  resetAnswer();
                }}
                className="glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>New interview</span>
              </button>
              <button
                type="button"
                onClick={onViewReports}
                className="voice-orb-btn inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold text-white"
              >
                <span>All reports</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <p className="mt-3 text-[12px] text-ascend-dim">
            Evaluated on answer content only. Small speech-to-text errors are ignored, and voice
            confidence or personality are never scored.
            {report.saved && (
              <span className="ml-2 text-emerald-300">• Saved to Reports</span>
            )}
          </p>
        </div>

        {/* Per-question results */}
        <div className="grid grid-cols-1 gap-4">
          {report.results.map((r, i) => (
            <div key={`${i}-${r.question.slice(0, 24)}`} className="glass-panel rounded-[22px] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[15.5px] font-semibold text-white">
                  Q{i + 1}: {r.question}
                </h2>
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                      r.sufficient
                        ? 'border border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                        : 'border border-amber-400/25 bg-amber-500/10 text-amber-200'
                    }`}
                  >
                    {r.sufficient ? 'Sufficient' : 'Needs more'}
                  </span>
                  <span className="text-[15px] font-bold text-sky-300">{r.score}/10</span>
                </div>
              </div>
              <div className="mt-2 h-[6px] w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${r.score * 10}%`,
                    background: 'linear-gradient(90deg, #8b5cf6 0%, #38bdf8 100%)',
                  }}
                />
              </div>
              <div className="mt-3.5 space-y-2 text-[13.5px] leading-relaxed">
                <p className="text-[#b8c0dd]">
                  <span className="font-semibold text-[#dce0f5]">Your answer: </span>
                  {r.answer || '(No answer)'}
                </p>
                <p className="text-[#dce0f5]">
                  <span className="font-semibold text-violet-300">Feedback: </span>
                  {r.feedback}
                </p>
                <p className="text-[#c5cce6]">
                  <span className="font-semibold text-emerald-300">Better answer: </span>
                  {r.betterAnswer}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Active interview
  return (
    <div className="mx-auto flex w-full max-w-[780px] flex-1 flex-col gap-4 py-3">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[12px] font-medium uppercase tracking-wider text-sky-300">
            Question {Math.min(questionNumber, totalQuestions)} of {totalQuestions}
          </p>
          <h1 className="text-[20px] font-bold text-white">{targetRole}</h1>
        </div>
        <button
          type="button"
          onClick={() => {
            stopQuestionAudio();
            stopListening();
            setInterviewId(null);
            setPhase('setup');
          }}
          className="glass-pill rounded-full px-3.5 py-1.5 text-[12px] text-ascend-muted hover:text-white"
        >
          End session
        </button>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${((Math.max(questionNumber, 1) - 1) / totalQuestions) * 100}%`,
            background: 'linear-gradient(90deg, #8b5cf6 0%, #38bdf8 100%)',
          }}
        />
      </div>

      <div className="glass-panel rounded-[24px] p-6">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[12px] text-ascend-muted">
            Interviewer
            {speakingQuestion && <span className="ml-2 text-sky-300">Speaking…</span>}
          </p>
          <div className="flex items-center gap-2">
            {currentQuestion && !loadingQuestion && (
              <button
                type="button"
                onClick={() => {
                  if (speakingQuestion) {
                    stopQuestionAudio();
                  } else {
                    void speakQuestion(currentQuestion, {
                      onStart: () => stopListening(),
                      onEnd: () => void startListening(),
                    });
                  }
                }}
                className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] text-[#dce0f5] hover:text-white"
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span>{speakingQuestion ? 'Stop' : 'Replay'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setVoiceEnabled((prev) => {
                  const next = !prev;
                  if (!next) stopQuestionAudio();
                  return next;
                });
              }}
              className="glass-pill inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] text-ascend-muted hover:text-white"
              title={voiceEnabled ? 'Mute interviewer voice' : 'Unmute interviewer voice'}
            >
              {voiceEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
        {loadingQuestion || checkingAnswer || transcribing ? (
          <div className="mt-3 flex items-center gap-2 text-sky-300">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>
              {transcribing
                ? 'Transcribing your answer…'
                : checkingAnswer
                  ? 'Checking your answer…'
                  : 'Preparing adaptive question…'}
            </span>
          </div>
        ) : (
          <p className="mt-2 text-[17.5px] font-medium leading-relaxed text-white">
            {currentQuestion}
          </p>
        )}
      </div>

      <div className="glass-panel flex flex-col gap-3 rounded-[24px] p-5">
        {liveCaptionsEnabled && answerStage === 'recording' && (
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5 text-[13px] text-[#dce0f5]">
            <p className="text-[11px] uppercase tracking-wider text-sky-300">
              Live caption (preview only)
            </p>
            <p className="mt-1 min-h-[18px]">
              {liveCaption || (
                <span className="text-ascend-dim">
                  {speakingQuestion
                    ? 'Waiting for the question to finish…'
                    : 'Listening for speech…'}
                </span>
              )}
            </p>
          </div>
        )}
        <div className="flex items-center justify-between text-[12px] text-ascend-muted">
          <span>
            {answerStage === 'review'
              ? 'Review & edit your transcript before submitting'
              : listening
                ? 'Recording your voice — tap Stop & review when done'
                : 'Speak your answer or type directly below'}
          </span>
          {listening && answerStage === 'recording' && (
            <span className="inline-flex items-center gap-1.5 text-rose-300">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
              Recording
            </span>
          )}
        </div>

        <textarea
          rows={5}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          disabled={transcribing || checkingAnswer}
          placeholder={
            answerStage === 'review'
              ? 'Edit your answer here before submitting…'
              : 'Your transcript will appear here after you tap Stop & review (or type directly)…'
          }
          className="w-full resize-none bg-transparent text-[14.5px] leading-relaxed text-white placeholder-[#7d84a6] focus:outline-none disabled:opacity-60"
        />

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-[12.5px] text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3">
          {answerStage === 'review' ? (
            <>
              <button
                type="button"
                disabled={checkingAnswer || transcribing}
                onClick={handleRecordAgain}
                className="glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] text-[#dce0f5] hover:text-white disabled:opacity-45"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Record again</span>
              </button>

              <button
                type="button"
                disabled={loadingQuestion || checkingAnswer || !interviewId}
                onClick={() => void handleSubmitAnswer()}
                className="voice-orb-btn inline-flex items-center gap-2 rounded-full px-5 py-2 text-[13.5px] font-semibold text-white disabled:opacity-45"
              >
                <span>{checkingAnswer ? 'Checking…' : 'Submit answer'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={transcribing || checkingAnswer}
                onClick={handleVoiceInput}
                className={`glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] disabled:opacity-45 ${
                  listening ? 'border-cyan-400/50 text-cyan-200' : 'text-[#dce0f5]'
                }`}
              >
                {listening && (
                  <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
                )}
                <Mic className="h-4 w-4" />
                <span>
                  {listening
                    ? 'Pause mic'
                    : speakingQuestion
                      ? 'Interrupt & speak'
                      : 'Start mic'}
                </span>
              </button>

              <button
                type="button"
                disabled={loadingQuestion || transcribing || checkingAnswer || !interviewId}
                onClick={() => void handleStopAndReview()}
                className="voice-orb-btn inline-flex items-center gap-2 rounded-full px-5 py-2 text-[13.5px] font-semibold text-white disabled:opacity-45"
              >
                <span>{transcribing ? 'Transcribing…' : 'Stop & review'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
