import React, { useRef, useState } from 'react';
import {
  User,
  Palette,
  Globe,
  Volume2,
  MessageSquareCode,
  ShieldAlert,
  Trash2,
  RotateCcw,
  Check,
  Loader2,
  AlertCircle,
  Sun,
  Moon,
  Monitor,
  Upload,
} from 'lucide-react';
import {
  AscendSettings,
  AVATAR_PRESETS,
  FontSizeMode,
  saveSettings,
  SimpleLanguage,
  ThemeMode,
} from '../lib/settings';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

async function processProfilePhoto(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image file.'));
      el.src = objectUrl;
    });

    const size = Math.min(img.naturalWidth, img.naturalHeight);
    if (!size) throw new Error('Invalid image dimensions.');
    const sx = (img.naturalWidth - size) / 2;
    const sy = (img.naturalHeight - size) / 2;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not process image in this browser.');
    ctx.drawImage(img, sx, sy, size, size, 0, 0, 256, 256);

    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

interface SettingsViewProps {
  userId: string | null;
  settings: AscendSettings;
  onUpdate: (patch: {
    profile?: Partial<AscendSettings['profile']>;
    appearance?: Partial<AscendSettings['appearance']>;
    language?: SimpleLanguage;
    voice?: Partial<AscendSettings['voice']>;
    interview?: Partial<AscendSettings['interview']>;
  }) => void;
  onClearChatHistory: () => void;
  onResetSettings: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  userId,
  settings,
  onUpdate,
  onClearChatHistory,
  onResetSettings,
}) => {
  const [testingVoice, setTestingVoice] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const testAudioRef = useRef<HTMLAudioElement | null>(null);
  const testUrlRef = useRef<string | null>(null);

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setPhotoError(null);
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setPhotoError('Please choose a JPG, PNG, or WEBP image.');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError('That image is too large (max 5 MB). Please choose a smaller photo.');
      return;
    }

    setProcessingPhoto(true);
    try {
      const dataUrl = await processProfilePhoto(file);
      const nextSettings: AscendSettings = {
        ...settings,
        profile: {
          ...settings.profile,
          photoUrl: dataUrl,
        },
      };
      if (!saveSettings(nextSettings, userId)) {
        setPhotoError('Browser storage is full. Please clear some space or try a smaller image.');
        return;
      }
      onUpdate({ profile: { photoUrl: dataUrl } });
      showNotice('Profile photo updated');
    } catch (err) {
      setPhotoError(
        err instanceof Error ? err.message : 'Could not process that photo. Please try another.'
      );
    } finally {
      setProcessingPhoto(false);
    }
  };

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 2800);
  };

  const handleTestVoice = async () => {
    if (!settings.voice.enabled) {
      setTestError('Turn on Speech above to test the voice.');
      return;
    }

    if (testAudioRef.current) {
      testAudioRef.current.pause();
      testAudioRef.current = null;
    }
    if (testUrlRef.current) {
      URL.revokeObjectURL(testUrlRef.current);
      testUrlRef.current = null;
    }

    setTestingVoice(true);
    setTestError(null);
    const sampleText =
      settings.language === 'te'
        ? 'నమస్కారం! నేను అసెండ్, మీ AI కెరీర్ మెంటర్.'
        : 'Hi! I am Ascend, your AI career mentor. This is a voice test.';

    try {
      const res = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: sampleText,
          language: settings.language,
          pace: settings.voice.speed,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `Voice test failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      // Pace is already applied by Sarvam TTS — do NOT set playbackRate again
      audio.volume = settings.voice.volume;
      testUrlRef.current = url;
      testAudioRef.current = audio;

      const cleanup = () => {
        if (testAudioRef.current === audio) testAudioRef.current = null;
        if (testUrlRef.current === url) {
          URL.revokeObjectURL(url);
          testUrlRef.current = null;
        }
        setTestingVoice(false);
      };
      audio.onended = cleanup;
      audio.onerror = cleanup;
      await audio.play();
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Unable to test voice.');
      setTestingVoice(false);
    }
  };

  const initials = settings.profile.displayName.trim()
    ? settings.profile.displayName
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() ?? '')
        .join('')
    : '';

  const selectedAvatar =
    AVATAR_PRESETS.find((a) => a.id === settings.profile.avatar) ?? AVATAR_PRESETS[0];

  const themeOptions: { id: ThemeMode; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'light', label: 'Light', icon: Sun },
    { id: 'dark', label: 'Dark', icon: Moon },
    { id: 'system', label: 'System', icon: Monitor },
  ];

  const fontSizeOptions: { id: FontSizeMode; label: string }[] = [
    { id: 'small', label: 'Small' },
    { id: 'medium', label: 'Medium' },
    { id: 'large', label: 'Large' },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[780px] flex-1 flex-col gap-4 py-4">
      <div className="glass-panel rounded-[24px] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[24px] font-bold text-white">Settings</h1>
            <p className="mt-1 text-[13.5px] text-ascend-muted">
              Changes apply immediately and are saved automatically in your browser.
            </p>
          </div>
          {notice && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3 py-1 text-[12px] text-emerald-200">
              <Check className="h-3.5 w-3.5" />
              {notice}
            </span>
          )}
        </div>
      </div>

      {/* Profile */}
      <section className="glass-panel rounded-[24px] p-5 sm:p-6">
        <div className="flex items-center gap-2 text-[15px] font-semibold text-white">
          <User className="h-4 w-4 text-violet-300" />
          <h2>Profile</h2>
        </div>

        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center">
          <div
            className={`flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br ${selectedAvatar.gradient} text-[18px] font-bold text-white shadow-lg`}
          >
            {settings.profile.photoUrl ? (
              <img
                src={settings.profile.photoUrl}
                alt="Profile photo"
                className="h-full w-full object-cover"
              />
            ) : (
              initials || <User className="h-6 w-6" />
            )}
          </div>
          <div className="flex-1">
            <label className="mb-1 block text-[12.5px] text-[#c8cde3]">Display name</label>
            <input
              type="text"
              value={settings.profile.displayName}
              onChange={(e) => onUpdate({ profile: { displayName: e.target.value } })}
              placeholder="Enter your display name"
              className="w-full rounded-xl border border-white/12 bg-white/[0.045] px-3.5 py-2.5 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => void handlePhotoSelect(e)}
          />
          <button
            type="button"
            disabled={processingPhoto}
            onClick={() => fileInputRef.current?.click()}
            className="glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12.5px] font-medium text-white disabled:opacity-50"
          >
            {processingPhoto ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-300" />
            ) : (
              <Upload className="h-3.5 w-3.5 text-sky-300" />
            )}
            <span>{processingPhoto ? 'Processing…' : 'Upload photo'}</span>
          </button>

          {settings.profile.photoUrl && (
            <button
              type="button"
              onClick={() => {
                setPhotoError(null);
                onUpdate({ profile: { photoUrl: '' } });
                showNotice('Photo removed');
              }}
              className="glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12.5px] text-rose-200"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Remove photo</span>
            </button>
          )}

          <span className="text-[11.5px] text-ascend-dim">
            JPG, PNG or WEBP · max 5 MB · saved locally only
          </span>
        </div>

        {photoError && (
          <p className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] text-rose-300">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            {photoError}
          </p>
        )}

        <div className="mt-4">
          <p className="mb-2 text-[12.5px] text-[#c8cde3]">Avatar style</p>
          <div className="flex flex-wrap gap-2.5">
            {AVATAR_PRESETS.map((preset) => {
              const active = settings.profile.avatar === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onUpdate({ profile: { avatar: preset.id, photoUrl: '' } })}
                  aria-label={`${preset.label} avatar`}
                  aria-pressed={active}
                  className={`flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br ${preset.gradient} text-white transition ${
                    active
                      ? 'ring-2 ring-white ring-offset-2 ring-offset-[#14152b]'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  {active && <Check className="h-4 w-4" />}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Appearance */}
      <section className="glass-panel rounded-[24px] p-5 sm:p-6">
        <div className="flex items-center gap-2 text-[15px] font-semibold text-white">
          <Palette className="h-4 w-4 text-sky-300" />
          <h2>Appearance</h2>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <p className="mb-2 text-[12.5px] text-[#c8cde3]">Theme</p>
            <div className="grid grid-cols-3 gap-2">
              {themeOptions.map(({ id, label, icon: Icon }) => {
                const active = settings.appearance.theme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onUpdate({ appearance: { theme: id } })}
                    aria-pressed={active}
                    className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-medium transition ${
                      active ? 'nav-item-active text-white' : 'glass-pill text-[#c8cde3]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="mb-2 text-[12.5px] text-[#c8cde3]">Font size</p>
            <div className="grid grid-cols-3 gap-2">
              {fontSizeOptions.map(({ id, label }) => {
                const active = settings.appearance.fontSize === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onUpdate({ appearance: { fontSize: id } })}
                    aria-pressed={active}
                    className={`rounded-xl px-3 py-2 text-[13px] font-medium transition ${
                      active ? 'nav-item-active text-white' : 'glass-pill text-[#c8cde3]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Language */}
      <section className="glass-panel rounded-[24px] p-5 sm:p-6">
        <div className="flex items-center gap-2 text-[15px] font-semibold text-white">
          <Globe className="h-4 w-4 text-emerald-300" />
          <h2>Language</h2>
        </div>
        <p className="mt-1 text-[12.5px] text-ascend-muted">
          Applies to AI replies, voice input, and speech. Mock interviews can override this below.
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:max-w-[340px]">
          {(
            [
              { code: 'en', label: 'English' },
              { code: 'te', label: 'తెలుగు (Telugu)' },
            ] as const
          ).map(({ code, label }) => {
            const active = settings.language === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => onUpdate({ language: code })}
                aria-pressed={active}
                className={`rounded-xl px-4 py-2.5 text-[13.5px] font-medium transition ${
                  active ? 'nav-item-active text-white' : 'glass-pill text-[#c8cde3]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Voice */}
      <section className="glass-panel rounded-[24px] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[15px] font-semibold text-white">
            <Volume2 className="h-4 w-4 text-sky-300" />
            <h2>Voice</h2>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={settings.voice.enabled}
            onClick={() => onUpdate({ voice: { enabled: !settings.voice.enabled } })}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${
              settings.voice.enabled ? 'bg-violet-500' : 'bg-white/20'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                settings.voice.enabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[12.5px]">
              <span className="text-[#c8cde3]">Volume</span>
              <span className="font-medium text-white">
                {Math.round(settings.voice.volume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.voice.volume}
              onChange={(e) => onUpdate({ voice: { volume: Number(e.target.value) } })}
              className="w-full accent-violet-400"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-[12.5px]">
              <span className="text-[#c8cde3]">Playback speed</span>
              <span className="font-medium text-white">{settings.voice.speed.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={2.0}
              step={0.05}
              value={settings.voice.speed}
              onChange={(e) => onUpdate({ voice: { speed: Number(e.target.value) } })}
              className="w-full accent-sky-400"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={testingVoice}
            onClick={() => void handleTestVoice()}
            className="glass-pill inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium text-white disabled:opacity-50"
          >
            {testingVoice ? (
              <Loader2 className="h-4 w-4 animate-spin text-sky-300" />
            ) : (
              <Volume2 className="h-4 w-4 text-sky-300" />
            )}
            <span>{testingVoice ? 'Playing…' : 'Test voice'}</span>
          </button>

          {testError && (
            <span className="inline-flex items-center gap-1.5 text-[12.5px] text-rose-300">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              {testError}
            </span>
          )}
        </div>
      </section>

      {/* Mock interview */}
      <section className="glass-panel rounded-[24px] p-5 sm:p-6">
        <div className="flex items-center gap-2 text-[15px] font-semibold text-white">
          <MessageSquareCode className="h-4 w-4 text-violet-300" />
          <h2>Mock interview</h2>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[12.5px] text-[#c8cde3]">Default job role</label>
            <input
              type="text"
              value={settings.interview.defaultRole}
              onChange={(e) => onUpdate({ interview: { defaultRole: e.target.value } })}
              placeholder="e.g. Frontend Developer"
              className="w-full rounded-xl border border-white/12 bg-white/[0.045] px-3.5 py-2.5 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[12.5px] text-[#c8cde3]">
              Number of questions ({settings.interview.totalQuestions})
            </label>
            <select
              value={settings.interview.totalQuestions}
              onChange={(e) =>
                onUpdate({ interview: { totalQuestions: Number(e.target.value) } })
              }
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

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 sm:items-center">
          <div>
            <p className="mb-2 text-[12.5px] text-[#c8cde3]">Interview language (overrides global)</p>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { code: 'en', label: 'English' },
                  { code: 'te', label: 'Telugu' },
                ] as const
              ).map(({ code, label }) => {
                const active = settings.interview.language === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => onUpdate({ interview: { language: code } })}
                    aria-pressed={active}
                    className={`rounded-xl px-3 py-2 text-[13px] font-medium transition ${
                      active ? 'nav-item-active text-white' : 'glass-pill text-[#c8cde3]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3">
            <div>
              <p className="text-[13px] font-medium text-white">Live captions</p>
              <p className="text-[11.5px] text-ascend-muted">
                Preview-only while recording (never scored)
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.interview.liveCaptions}
              onClick={() =>
                onUpdate({ interview: { liveCaptions: !settings.interview.liveCaptions } })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                settings.interview.liveCaptions ? 'bg-violet-500' : 'bg-white/20'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                  settings.interview.liveCaptions ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      {/* Data & privacy */}
      <section className="glass-panel rounded-[24px] p-5 sm:p-6">
        <div className="flex items-center gap-2 text-[15px] font-semibold text-white">
          <ShieldAlert className="h-4 w-4 text-rose-300" />
          <h2>Data & privacy</h2>
        </div>

        <div className="mt-4 flex flex-col gap-3">
          {/* Clear chat history */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
            <div>
              <p className="text-[13.5px] font-medium text-white">Clear chat history</p>
              <p className="text-[12px] text-ascend-muted">
                Deletes saved voice mentor chats only. Your settings remain unchanged.
              </p>
            </div>
            {confirmClearChat ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClearChat(false)}
                  className="glass-pill rounded-full px-3.5 py-1.5 text-[12px] text-[#c8cde3]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearChatHistory();
                    setConfirmClearChat(false);
                    showNotice('Chat history cleared');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/40 bg-rose-500/20 px-3.5 py-1.5 text-[12px] font-medium text-rose-200 hover:bg-rose-500/30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Confirm clear
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearChat(true)}
                className="glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12.5px] text-rose-200"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear chat history</span>
              </button>
            )}
          </div>

          {/* Reset settings */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
            <div>
              <p className="text-[13.5px] font-medium text-white">Reset settings to default</p>
              <p className="text-[12px] text-ascend-muted">
                Restores default preferences. Saved chat history will be kept.
              </p>
            </div>
            {confirmReset ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="glass-pill rounded-full px-3.5 py-1.5 text-[12px] text-[#c8cde3]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onResetSettings();
                    setConfirmReset(false);
                    showNotice('Settings reset to default');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/20 px-3.5 py-1.5 text-[12px] font-medium text-amber-200 hover:bg-amber-500/30"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Confirm reset
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12.5px] text-amber-200"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset settings</span>
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
