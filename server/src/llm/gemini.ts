import { LLMProvider, StreamChatRequest } from './types.js';

/**
 * Gemini API streaming provider (works on the free tier).
 * Reads `GEMINI_API_KEY` or `Gemini_API` from the server environment.
 */
export class GeminiProvider implements LLMProvider {
  readonly name = 'gemini' as const;
  readonly model: string;

  constructor(model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite') {
    this.model = model;
  }

  private getApiKey(): string {
    return (process.env.GEMINI_API_KEY || process.env.Gemini_API || '').trim();
  }

  isConfigured(): boolean {
    const key = this.getApiKey();
    return Boolean(key && !key.startsWith('your_'));
  }

  async *streamChat(request: StreamChatRequest): AsyncGenerator<string, void, unknown> {
    const apiKey = this.getApiKey();
    if (!this.isConfigured()) {
      throw new Error(
        'Gemini API key is not configured on the server. Set GEMINI_API_KEY (or Gemini_API) in .env.'
      );
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      this.model
    )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

    const contents = request.messages.map((m, i) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [
        { text: m.content },
        ...(request.image && i === request.messages.length - 1
          ? [{ inlineData: { mimeType: 'image/jpeg', data: request.image } }]
          : []),
      ],
    }));

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: request.signal,
      body: JSON.stringify({
        system_instruction: {
          parts: [{ text: request.systemPrompt }],
        },
        contents,
        generationConfig: {
          temperature: request.temperature ?? 0.65,
          maxOutputTokens: request.maxOutputTokens ?? 512,
        },
      }),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(`Gemini API error (${response.status}): ${errorText || response.statusText}`);
    }

    if (!response.body) {
      throw new Error('Gemini API returned an empty stream.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let emittedText = false;
    let lastFinishReason = '';
    let lastBlockReason = '';

    const processLine = function* (rawLine: string): Generator<string, void, unknown> {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) return;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr || jsonStr === '[DONE]') return;

      let payload: {
        error?: { message?: string; code?: number };
        promptFeedback?: { blockReason?: string };
        candidates?: Array<{
          finishReason?: string;
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      try {
        payload = JSON.parse(jsonStr);
      } catch {
        // Skip malformed SSE keepalive/partial chunks
        return;
      }

      if (payload?.error?.message) {
        throw new Error(
          `Gemini API error (${payload.error.code ?? 'stream'}): ${payload.error.message}`
        );
      }

      if (payload?.promptFeedback?.blockReason) {
        lastBlockReason = payload.promptFeedback.blockReason;
      }

      const candidate = payload?.candidates?.[0];
      if (candidate?.finishReason) {
        lastFinishReason = candidate.finishReason;
      }

      const parts = candidate?.content?.parts;
      if (Array.isArray(parts)) {
        for (const part of parts) {
          if (typeof part?.text === 'string' && part.text.length > 0) {
            emittedText = true;
            yield part.text;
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
        yield* processLine(rawLine);
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      yield* processLine(buffer);
    }

    if (!emittedText && !request.signal?.aborted) {
      const detail = lastBlockReason
        ? `Blocked: ${lastBlockReason}`
        : lastFinishReason
          ? `finishReason: ${lastFinishReason}`
          : 'no text candidates returned';
      throw new Error(`Gemini (${this.model}) returned an empty response (${detail}).`);
    }
  }
}
