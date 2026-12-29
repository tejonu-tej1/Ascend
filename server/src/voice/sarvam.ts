import { SupportedLanguage } from '../llm/types.js';

const SARVAM_BASE = 'https://api.sarvam.ai';

/** Official valid lowercase speaker names for Sarvam bulbul:v3 (docs.sarvam.ai) */
export const BULBUL_V3_SPEAKERS = new Set<string>([
  'shubh',
  'aditya',
  'ritu',
  'priya',
  'neha',
  'rahul',
  'pooja',
  'rohan',
  'simran',
  'kavya',
  'amit',
  'dev',
  'ishita',
  'shreya',
  'ratan',
  'varun',
  'manan',
  'sumit',
  'roopa',
  'kabir',
  'aayan',
  'ashutosh',
  'advait',
  'anand',
  'tanya',
  'tarun',
  'sunny',
  'mani',
  'gokul',
  'vijay',
  'shruti',
  'suhani',
  'mohit',
  'kavitha',
  'rehan',
  'soham',
  'rupali',
]);

function isPlaceholderOrEmptyKey(raw: string): boolean {
  const cleaned = raw.trim().replace(/^["']|["']$/g, '').trim();
  if (!cleaned) return true;
  const lower = cleaned.toLowerCase();
  return (
    lower.startsWith('your_') ||
    lower.startsWith('your-') ||
    lower.startsWith('<') ||
    lower.includes('placeholder') ||
    lower.includes('replace_me') ||
    lower.includes('replace-me') ||
    lower.includes('api_key_here') ||
    lower.includes('enter_') ||
    lower === 'none' ||
    lower === 'null' ||
    lower === 'changeme' ||
    lower === 'change-me' ||
    lower === 'xxx' ||
    lower === 'todo'
  );
}

export function getSarvamConfig() {
  const voiceProvider = (process.env.VOICE_PROVIDER || 'sarvam').trim().toLowerCase();
  const apiKey = (process.env.SARVAM_API_KEY || '').trim().replace(/^["']|["']$/g, '').trim();
  const sttModel = (process.env.SARVAM_STT_MODEL || 'saaras:v4').trim();
  const ttsModel = (process.env.SARVAM_TTS_MODEL || 'bulbul:v3').trim();
  const ttsSpeaker = (process.env.SARVAM_TTS_SPEAKER || 'priya').trim();
  const hasRealKey = !isPlaceholderOrEmptyKey(apiKey);
  const configured = voiceProvider !== 'browser' && hasRealKey;

  return {
    apiKey,
    sttModel,
    ttsModel,
    ttsSpeaker,
    configured,
  };
}

export function mapLanguageToSarvamCode(language: SupportedLanguage): string | undefined {
  switch (language) {
    case 'te':
      return 'te-IN';
    case 'hi':
      return 'hi-IN';
    case 'en':
      return 'en-IN';
    case 'mixed':
      // Omit language_code for automatic detection in mixed speech (Tenglish/Hinglish)
      return undefined;
  }
}

export interface SarvamSTTResult {
  transcript: string;
  languageCode?: string;
}

/**
 * Transcribe audio using Sarvam AI Saaras STT (`POST /speech-to-text`).
 * Supports English, Telugu, Hindi, and `codemix` mode for Tenglish/Hinglish.
 */
export async function transcribeWithSarvam(
  audioBuffer: Buffer,
  mimeType: string,
  language: SupportedLanguage
): Promise<SarvamSTTResult> {
  const cfg = getSarvamConfig();
  if (!cfg.configured) {
    throw new Error('SARVAM_API_KEY is not configured on the server.');
  }

  const ext = mimeType.includes('ogg')
    ? 'ogg'
    : mimeType.includes('wav')
      ? 'wav'
      : mimeType.includes('mp4') || mimeType.includes('m4a')
        ? 'm4a'
        : 'webm';

  const form = new FormData();
  const blob = new Blob([new Uint8Array(audioBuffer)], {
    type: mimeType || 'audio/webm',
  });
  form.append('file', blob, `audio.${ext}`);
  form.append('model', cfg.sttModel);
  form.append('mode', language === 'mixed' ? 'codemix' : 'transcribe');

  const langCode = mapLanguageToSarvamCode(language);
  if (langCode) {
    form.append('language_code', langCode);
  }

  const res = await fetch(`${SARVAM_BASE}/speech-to-text`, {
    method: 'POST',
    headers: {
      'api-subscription-key': cfg.apiKey,
    },
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Sarvam STT error (${res.status}): ${errText || res.statusText}`);
  }

  const data = (await res.json()) as {
    transcript?: string;
    language_code?: string;
  };

  return {
    transcript: (data.transcript || '').trim(),
    languageCode: data.language_code,
  };
}

export interface SarvamTTSOptions {
  speaker?: string;
  pace?: number;
}

/**
 * Synthesize speech using Sarvam AI Bulbul TTS (`POST /text-to-speech`).
 * Returns raw WAV audio buffer ready to stream to the browser.
 */
export async function synthesizeWithSarvam(
  text: string,
  language: SupportedLanguage,
  signal?: AbortSignal,
  options: SarvamTTSOptions = {}
): Promise<Buffer> {
  const cfg = getSarvamConfig();
  if (!cfg.configured) {
    throw new Error('SARVAM_API_KEY is not configured on the server.');
  }

  // Detect Telugu/Hindi script for mixed speech normalization
  let langCode = mapLanguageToSarvamCode(language) ?? 'en-IN';
  if (language === 'mixed') {
    if (/[\u0C00-\u0C7F]/.test(text)) langCode = 'te-IN';
    else if (/[\u0900-\u097F]/.test(text)) langCode = 'hi-IN';
    else langCode = 'en-IN';
  }

  const requestedSpeaker = (options.speaker || '').trim().toLowerCase();
  const speaker =
    requestedSpeaker && BULBUL_V3_SPEAKERS.has(requestedSpeaker)
      ? requestedSpeaker
      : cfg.ttsSpeaker;
  const rawPace = typeof options.pace === 'number' && Number.isFinite(options.pace) ? options.pace : 1.0;
  const pace = Math.min(2.0, Math.max(0.5, rawPace));

  const res = await fetch(`${SARVAM_BASE}/text-to-speech`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-subscription-key': cfg.apiKey,
    },
    signal,
    body: JSON.stringify({
      text: text.slice(0, 1500),
      language_code: langCode,
      model: cfg.ttsModel,
      speaker,
      pace,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Sarvam TTS error (${res.status}): ${errText || res.statusText}`);
  }

  const data = (await res.json()) as { audios?: string[] };
  const base64Audio = data.audios?.[0];
  if (!base64Audio) {
    throw new Error('Sarvam TTS returned no audio data.');
  }

  return Buffer.from(base64Audio, 'base64');
}
