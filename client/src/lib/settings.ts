export type ThemeMode = 'dark' | 'light' | 'system';
export type FontSizeMode = 'small' | 'medium' | 'large';
export type SimpleLanguage = 'en' | 'te';

export interface AvatarPreset {
  id: string;
  label: string;
  gradient: string;
}

export const AVATAR_PRESETS: AvatarPreset[] = [
  { id: 'violet', label: 'Violet', gradient: 'from-violet-500 to-indigo-500' },
  { id: 'sky', label: 'Sky', gradient: 'from-sky-400 to-blue-600' },
  { id: 'emerald', label: 'Emerald', gradient: 'from-emerald-400 to-teal-600' },
  { id: 'rose', label: 'Rose', gradient: 'from-rose-400 to-pink-600' },
  { id: 'amber', label: 'Amber', gradient: 'from-amber-400 to-orange-500' },
  { id: 'fuchsia', label: 'Fuchsia', gradient: 'from-fuchsia-400 to-purple-600' },
];

export interface AscendSettings {
  profile: {
    displayName: string;
    avatar: string;
    photoUrl: string;
  };
  appearance: {
    theme: ThemeMode;
    fontSize: FontSizeMode;
  };
  language: SimpleLanguage;
  voice: {
    enabled: boolean;
    volume: number; // 0 to 1
    speed: number; // 0.5 to 2.0
  };
  interview: {
    defaultRole: string;
    totalQuestions: number; // 3 to 10
    language: SimpleLanguage;
    liveCaptions: boolean;
  };
}

export const SETTINGS_STORAGE_KEY = 'ascend_settings';
export const CHAT_STORAGE_KEY = 'ascend_chat_history';
export const TTS_PACE_KEY = 'ascend_tts_pace';
export const TTS_SPEAKER_KEY = 'ascend_tts_speaker';

function scopeSuffix(userId?: string | null): string {
  return userId ? userId : 'guest';
}

export function getSettingsStorageKey(userId?: string | null): string {
  return `${SETTINGS_STORAGE_KEY}:${scopeSuffix(userId)}`;
}

export function getChatStorageKey(userId?: string | null): string {
  return `${CHAT_STORAGE_KEY}:${scopeSuffix(userId)}`;
}

export function getTtsPaceKey(userId?: string | null): string {
  return `${TTS_PACE_KEY}:${scopeSuffix(userId)}`;
}

export function getTtsSpeakerKey(userId?: string | null): string {
  return `${TTS_SPEAKER_KEY}:${scopeSuffix(userId)}`;
}

/**
 * One-time non-destructive migration of legacy unscoped localStorage keys
 * into the guest bucket so existing data is preserved without leaking to users.
 */
function migrateLegacyKeyToGuest(legacyKey: string, guestKey: string): void {
  try {
    if (window.localStorage.getItem(guestKey) !== null) return;
    const legacyValue = window.localStorage.getItem(legacyKey);
    if (legacyValue !== null) {
      window.localStorage.setItem(guestKey, legacyValue);
    }
  } catch {
    // ignore storage errors
  }
}

export const DEFAULT_SETTINGS: AscendSettings = {
  profile: {
    displayName: '',
    avatar: 'violet',
    photoUrl: '',
  },
  appearance: {
    theme: 'dark',
    fontSize: 'medium',
  },
  language: 'en',
  voice: {
    enabled: true,
    volume: 1.0,
    speed: 1.0,
  },
  interview: {
    defaultRole: '',
    totalQuestions: 6,
    language: 'en',
    liveCaptions: false,
  },
};

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function loadSettings(userId?: string | null): AscendSettings {
  try {
    if (!userId) {
      migrateLegacyKeyToGuest(SETTINGS_STORAGE_KEY, getSettingsStorageKey(null));
      migrateLegacyKeyToGuest(TTS_PACE_KEY, getTtsPaceKey(null));
      migrateLegacyKeyToGuest(TTS_SPEAKER_KEY, getTtsSpeakerKey(null));
    }

    const raw = window.localStorage.getItem(getSettingsStorageKey(userId));
    const savedPaceRaw = window.localStorage.getItem(getTtsPaceKey(userId));
    const savedPace = savedPaceRaw ? parseFloat(savedPaceRaw) : NaN;
    const parsed = raw ? (JSON.parse(raw) as Partial<AscendSettings>) : {};

    const theme = parsed.appearance?.theme;
    const fontSize = parsed.appearance?.fontSize;
    const lang = parsed.language;
    const interviewLang = parsed.interview?.language;
    const avatar = parsed.profile?.avatar;

    return {
      profile: {
        displayName:
          typeof parsed.profile?.displayName === 'string' ? parsed.profile.displayName : '',
        avatar:
          avatar && AVATAR_PRESETS.some((a) => a.id === avatar)
            ? avatar
            : DEFAULT_SETTINGS.profile.avatar,
        photoUrl:
          typeof parsed.profile?.photoUrl === 'string' &&
          parsed.profile.photoUrl.startsWith('data:image/')
            ? parsed.profile.photoUrl
            : '',
      },
      appearance: {
        theme: theme === 'light' || theme === 'dark' || theme === 'system' ? theme : 'dark',
        fontSize:
          fontSize === 'small' || fontSize === 'medium' || fontSize === 'large'
            ? fontSize
            : 'medium',
      },
      language: lang === 'te' ? 'te' : 'en',
      voice: {
        enabled:
          typeof parsed.voice?.enabled === 'boolean'
            ? parsed.voice.enabled
            : DEFAULT_SETTINGS.voice.enabled,
        volume:
          typeof parsed.voice?.volume === 'number' && Number.isFinite(parsed.voice.volume)
            ? clamp(parsed.voice.volume, 0, 1)
            : DEFAULT_SETTINGS.voice.volume,
        speed:
          typeof parsed.voice?.speed === 'number' && Number.isFinite(parsed.voice.speed)
            ? clamp(parsed.voice.speed, 0.5, 2.0)
            : Number.isFinite(savedPace)
              ? clamp(savedPace, 0.5, 2.0)
              : DEFAULT_SETTINGS.voice.speed,
      },
      interview: {
        defaultRole:
          typeof parsed.interview?.defaultRole === 'string' ? parsed.interview.defaultRole : '',
        totalQuestions:
          typeof parsed.interview?.totalQuestions === 'number' &&
          Number.isFinite(parsed.interview.totalQuestions)
            ? Math.round(clamp(parsed.interview.totalQuestions, 3, 10))
            : DEFAULT_SETTINGS.interview.totalQuestions,
        language: interviewLang === 'te' ? 'te' : 'en',
        liveCaptions:
          typeof parsed.interview?.liveCaptions === 'boolean'
            ? parsed.interview.liveCaptions
            : DEFAULT_SETTINGS.interview.liveCaptions,
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AscendSettings, userId?: string | null): boolean {
  try {
    window.localStorage.setItem(getSettingsStorageKey(userId), JSON.stringify(settings));
    window.localStorage.setItem(getTtsPaceKey(userId), String(settings.voice.speed));
    return true;
  } catch {
    return false;
  }
}

export function loadChatHistory<T>(userId?: string | null): T[] | null {
  try {
    if (!userId) {
      migrateLegacyKeyToGuest(CHAT_STORAGE_KEY, getChatStorageKey(null));
    }
    const saved = window.localStorage.getItem(getChatStorageKey(userId));
    if (!saved) return null;
    const parsed = JSON.parse(saved) as T[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function saveChatHistory<T>(messages: T[], userId?: string | null): void {
  try {
    window.localStorage.setItem(getChatStorageKey(userId), JSON.stringify(messages));
  } catch {
    // ignore storage errors
  }
}

export function resolveEffectiveTheme(theme: ThemeMode): 'light' | 'dark' {
  if (theme === 'system') {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    return 'dark';
  }
  return theme;
}

export function applyAppearance(appearance: AscendSettings['appearance']): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const effectiveTheme = resolveEffectiveTheme(appearance.theme);
  root.setAttribute('data-theme', effectiveTheme);
  root.setAttribute('data-font-size', appearance.fontSize);
}
