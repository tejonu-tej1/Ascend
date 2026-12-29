import { LLMProvider, StreamChatRequest } from './types.js';

/**
 * Anthropic Claude streaming provider.
 * Switch anytime by setting `LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` in `.env`.
 */
export class AnthropicProvider implements LLMProvider {
  readonly name = 'anthropic' as const;
  readonly model: string;

  constructor(model = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-6') {
    this.model = model;
  }

  private getApiKey(): string {
    return (process.env.ANTHROPIC_API_KEY || '').trim();
  }

  isConfigured(): boolean {
    const key = this.getApiKey();
    return Boolean(key && !key.startsWith('your_'));
  }

  async *streamChat(request: StreamChatRequest): AsyncGenerator<string, void, unknown> {
    const apiKey = this.getApiKey();
    if (!this.isConfigured()) {
      throw new Error(
        'Anthropic API key is not configured on the server. Set ANTHROPIC_API_KEY in .env.'
      );
    }

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      signal: request.signal,
      body: JSON.stringify({
        model: this.model,
        max_tokens: request.maxOutputTokens ?? 512,
        temperature: request.temperature ?? 0.65,
        stream: true,
        system: request.systemPrompt,
        messages: request.messages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
      }),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(
        `Anthropic API error (${response.status}): ${errorText || response.statusText}`
      );
    }

    if (!response.body) {
      throw new Error('Anthropic API returned an empty stream.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr || jsonStr === '[DONE]') continue;

        try {
          const payload = JSON.parse(jsonStr);
          if (payload?.type === 'content_block_delta' && payload?.delta?.text) {
            yield payload.delta.text as string;
          }
        } catch {
          // Ignore non-JSON SSE lines
        }
      }
    }
  }
}
