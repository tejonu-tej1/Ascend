import { db } from './db.js';
import { CONFIG } from './config.js';
import { decryptSecret } from './crypto.js';

export type ProviderId = 'gemini' | 'openai' | 'anthropic' | 'openrouter' | 'ollama';

export interface ModelDescriptor {
  id: string; // e.g. "gemini:gemini-2.5-flash"
  provider: ProviderId;
  model: string;
  label: string;
  description: string;
  configured: boolean;
  source: 'user' | 'env' | 'local' | 'none';
}

export interface ChatMessageInput {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export class ProviderNotConfiguredError extends Error {
  code = 'PROVIDER_NOT_CONFIGURED';
  provider: string;
  constructor(message: string, provider = 'none') {
    super(message);
    this.provider = provider;
  }
}

export const MODEL_CATALOG: Array<{
  provider: ProviderId;
  model: string;
  label: string;
  description: string;
}> = [
  { provider: 'gemini', model: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', description: 'Fast multimodal reasoning & streaming' },
  { provider: 'gemini', model: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', description: 'Deep analysis, coding & orchestration' },
  { provider: 'openai', model: 'gpt-4o-mini', label: 'GPT-4o mini', description: 'Fast, cost-efficient general intelligence' },
  { provider: 'openai', model: 'gpt-4o', label: 'GPT-4o', description: 'Flagship reasoning, vision & tools' },
  { provider: 'openai', model: 'o3-mini', label: 'o3-mini', description: 'Structured STEM & coding reasoning' },
  { provider: 'anthropic', model: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet', description: 'Strong coding, writing & nuanced synthesis' },
  { provider: 'anthropic', model: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku', description: 'Low-latency everyday assistant' },
  { provider: 'openrouter', model: 'openai/gpt-4o-mini', label: 'OpenRouter · GPT-4o mini', description: 'Unified gateway model routing' },
  { provider: 'openrouter', model: 'anthropic/claude-3.5-sonnet', label: 'OpenRouter · Claude 3.5 Sonnet', description: 'Unified gateway model routing' },
  { provider: 'openrouter', model: 'meta-llama/llama-3.3-70b-instruct', label: 'OpenRouter · Llama 3.3 70B', description: 'Open-weights flagship via OpenRouter' },
  { provider: 'ollama', model: 'llama3.2', label: 'Ollama · Llama 3.2 (Local)', description: 'Local inference endpoint' },
  { provider: 'ollama', model: 'qwen2.5-coder:7b', label: 'Ollama · Qwen2.5 Coder (Local)', description: 'Local coding inference endpoint' },
];

export function resolveProviderCredential(
  userId: string,
  provider: ProviderId | 'tavily' | 'brave'
): { key: string; baseUrl?: string; source: 'user' | 'env' | 'local' | 'none' } {
  const row = db
    .prepare('SELECT encrypted_value, base_url FROM provider_keys WHERE user_id = ? AND provider = ?')
    .get(userId, provider) as { encrypted_value: string; base_url: string | null } | undefined;

  if (row) {
    try {
      const decrypted = decryptSecret(row.encrypted_value);
      if (provider === 'ollama') {
        return { key: 'local', baseUrl: row.base_url || decrypted || CONFIG.envKeys.ollamaBaseUrl, source: 'user' };
      }
      if (decrypted) return { key: decrypted, baseUrl: row.base_url || undefined, source: 'user' };
    } catch {
      // fall through to env key
    }
  }

  if (provider === 'ollama') {
    const baseUrl = CONFIG.envKeys.ollamaBaseUrl;
    return { key: baseUrl ? 'local' : '', baseUrl, source: 'local' };
  }

  const envVal = CONFIG.envKeys[provider] || '';
  if (envVal) return { key: envVal, source: 'env' };
  return { key: '', source: 'none' };
}

export function listModelsForUser(userId: string): ModelDescriptor[] {
  const providers: ProviderId[] = ['gemini', 'openai', 'anthropic', 'openrouter', 'ollama'];
  const status = new Map<ProviderId, { configured: boolean; source: 'user' | 'env' | 'local' | 'none' }>();
  for (const p of providers) {
    const cred = resolveProviderCredential(userId, p);
    // Ollama is only marked configured if user explicitly saved an endpoint or env differs/reachable; show as 'local'
    if (p === 'ollama') {
      status.set(p, { configured: cred.source === 'user', source: cred.source === 'user' ? 'user' : 'local' });
    } else {
      status.set(p, { configured: Boolean(cred.key), source: cred.source });
    }
  }
  return MODEL_CATALOG.map((m) => {
    const st = status.get(m.provider)!;
    return {
      id: `${m.provider}:${m.model}`,
      provider: m.provider,
      model: m.model,
      label: m.label,
      description: m.description,
      configured: st.configured,
      source: st.source,
    };
  });
}

export function pickExecutableModel(
  userId: string,
  requestedModel?: string
): { provider: ProviderId; model: string; apiKey: string; baseUrl?: string } {
  const catalog = listModelsForUser(userId);
  const req = (requestedModel || 'auto').trim();

  if (req && req !== 'auto' && req.includes(':')) {
    const [rawProvider, ...rest] = req.split(':');
    const provider = rawProvider as ProviderId;
    const model = rest.join(':');
    const cred = resolveProviderCredential(userId, provider);
    if (provider === 'ollama') {
      return { provider, model, apiKey: 'local', baseUrl: cred.baseUrl || CONFIG.envKeys.ollamaBaseUrl };
    }
    if (cred.key) return { provider, model, apiKey: cred.key, baseUrl: cred.baseUrl };
    throw new ProviderNotConfiguredError(
      `Provider "${provider.toUpperCase()}" is not configured. Add a ${provider.toUpperCase()} API key in Settings -> Providers (or set ${provider.toUpperCase()}_API_KEY in .env) to run ${model}.`,
      provider
    );
  }

  // Auto: pick first configured cloud provider in preferred order
  const firstConfigured = catalog.find((m) => m.configured && m.provider !== 'ollama');
  if (firstConfigured) {
    const cred = resolveProviderCredential(userId, firstConfigured.provider);
    return {
      provider: firstConfigured.provider,
      model: firstConfigured.model,
      apiKey: cred.key,
      baseUrl: cred.baseUrl,
    };
  }

  throw new ProviderNotConfiguredError(
    'No AI model provider is configured yet. Open Settings -> Providers to add your Gemini, OpenAI, Anthropic, OpenRouter API key, or configure a local Ollama endpoint.',
    'none'
  );
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export async function* streamChatCompletion(params: {
  userId: string;
  modelId: string;
  messages: ChatMessageInput[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}): AsyncGenerator<{ delta?: string; done?: boolean; provider: ProviderId; model: string; inputTokens: number; outputTokens: number }> {
  const { provider, model, apiKey, baseUrl } = pickExecutableModel(params.userId, params.modelId);
  const temperature = params.temperature ?? 0.4;
  const maxTokens = params.maxTokens ?? 4096;

  const systemParts = params.messages.filter((m) => m.role === 'system').map((m) => m.content);
  const systemText = systemParts.join('\n\n').trim();
  const convo = params.messages.filter((m) => m.role !== 'system');
  const inputTokens = estimateTokens(systemText + convo.map((m) => m.content).join(' '));
  let outputText = '';

  if (provider === 'gemini') {
    const contents = convo.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));
    const body: Record<string, unknown> = {
      contents,
      generationConfig: { temperature, maxOutputTokens: maxTokens },
    };
    if (systemText) {
      body.systemInstruction = { parts: [{ text: systemText }] };
    }
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: params.signal,
    });
    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 400)}`);
    }
    for await (const data of readSseData(res.body)) {
      if (data === '[DONE]') break;
      try {
        const json = JSON.parse(data);
        const parts = json?.candidates?.[0]?.content?.parts || [];
        for (const p of parts) {
          if (typeof p?.text === 'string' && p.text) {
            outputText += p.text;
            yield { delta: p.text, provider, model, inputTokens, outputTokens: estimateTokens(outputText) };
          }
        }
      } catch {
        // skip malformed SSE chunk
      }
    }
  } else if (provider === 'anthropic') {
    const messages = convo.map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content,
    }));
    const body: Record<string, unknown> = {
      model,
      max_tokens: maxTokens,
      temperature,
      stream: true,
      messages,
    };
    if (systemText) body.system = systemText;
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
      signal: params.signal,
    });
    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Anthropic API error (${res.status}): ${errText.slice(0, 400)}`);
    }
    for await (const data of readSseData(res.body)) {
      try {
        const json = JSON.parse(data);
        if (json?.type === 'content_block_delta' && typeof json?.delta?.text === 'string') {
          outputText += json.delta.text;
          yield { delta: json.delta.text, provider, model, inputTokens, outputTokens: estimateTokens(outputText) };
        }
      } catch {
        // skip
      }
    }
  } else {
    // OpenAI, OpenRouter, Ollama (OpenAI-compatible /v1/chat/completions)
    let endpoint = 'https://api.openai.com/v1/chat/completions';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (provider === 'openai') {
      headers.Authorization = `Bearer ${apiKey}`;
    } else if (provider === 'openrouter') {
      endpoint = 'https://openrouter.ai/api/v1/chat/completions';
      headers.Authorization = `Bearer ${apiKey}`;
      headers['HTTP-Referer'] = 'http://localhost:5173';
      headers['X-Title'] = 'ASCEND AI Platform';
    } else if (provider === 'ollama') {
      const base = (baseUrl || CONFIG.envKeys.ollamaBaseUrl || 'http://localhost:11434').replace(/\/+$/, '');
      endpoint = base.endsWith('/v1') ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
    }

    const body: Record<string, unknown> = {
      model,
      stream: true,
      messages: params.messages.map((m) => ({ role: m.role, content: m.content })),
    };
    if (!model.startsWith('o3') && !model.startsWith('o1')) {
      body.temperature = temperature;
      body.max_tokens = maxTokens;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: params.signal,
    });
    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`${provider.toUpperCase()} API error (${res.status}): ${errText.slice(0, 400)}`);
    }
    for await (const data of readSseData(res.body)) {
      if (data === '[DONE]') break;
      try {
        const json = JSON.parse(data);
        const delta = json?.choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta) {
          outputText += delta;
          yield { delta, provider, model, inputTokens, outputTokens: estimateTokens(outputText) };
        }
      } catch {
        // skip
      }
    }
  }

  yield { done: true, provider, model, inputTokens, outputTokens: estimateTokens(outputText) };
}

export async function generateText(params: {
  userId: string;
  modelId: string;
  messages: ChatMessageInput[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}): Promise<{ text: string; provider: ProviderId; model: string; inputTokens: number; outputTokens: number }> {
  let text = '';
  let lastMeta = { provider: 'gemini' as ProviderId, model: '', inputTokens: 0, outputTokens: 0 };
  for await (const chunk of streamChatCompletion(params)) {
    if (chunk.delta) text += chunk.delta;
    lastMeta = {
      provider: chunk.provider,
      model: chunk.model,
      inputTokens: chunk.inputTokens,
      outputTokens: chunk.outputTokens,
    };
  }
  return { text, ...lastMeta };
}

export async function testProviderConnection(
  userId: string,
  provider: ProviderId,
  overrideKey?: string,
  overrideBaseUrl?: string
): Promise<{ ok: boolean; message: string; latencyMs: number }> {
  const start = Date.now();
  const saved = resolveProviderCredential(userId, provider);
  const key = overrideKey?.trim() || saved.key;
  const baseUrl = overrideBaseUrl?.trim() || saved.baseUrl;

  if (provider !== 'ollama' && !key) {
    return { ok: false, message: `No ${provider.toUpperCase()} API key configured.`, latencyMs: 0 };
  }

  try {
    let res: Response;
    if (provider === 'gemini') {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`, {
        signal: AbortSignal.timeout(10000),
      });
    } else if (provider === 'openai') {
      res = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(10000),
      });
    } else if (provider === 'anthropic') {
      res = await fetch('https://api.anthropic.com/v1/models', {
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        signal: AbortSignal.timeout(10000),
      });
    } else if (provider === 'openrouter') {
      res = await fetch('https://openrouter.ai/api/v1/models', {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(10000),
      });
    } else {
      const base = (baseUrl || 'http://localhost:11434').replace(/\/+$/, '');
      res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(6000) });
    }
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { ok: false, message: `HTTP ${res.status}: ${body.slice(0, 180) || res.statusText}`, latencyMs };
    }
    return { ok: true, message: `Connected successfully (${latencyMs}ms).`, latencyMs };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err), latencyMs: Date.now() - start };
  }
}

async function* readSseData(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith(':')) continue;
        if (line.startsWith('data:')) {
          const payload = line.slice(5).trim();
          if (payload) yield payload;
        }
      }
    }
    if (buffer.trim().startsWith('data:')) {
      const payload = buffer.trim().slice(5).trim();
      if (payload) yield payload;
    }
  } finally {
    reader.releaseLock();
  }
}
