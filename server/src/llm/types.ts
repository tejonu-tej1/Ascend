export type SupportedLanguage = 'en' | 'te' | 'hi' | 'mixed';

export interface LLMMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface StreamChatRequest {
  /** Base64 JPEG from the camera, for the latest message only */
  image?: string;
  systemPrompt: string;
  messages: LLMMessage[];
  signal?: AbortSignal;
  temperature?: number;
  maxOutputTokens?: number;
}

export interface LLMProvider {
  readonly name: 'gemini' | 'anthropic';
  readonly model: string;
  isConfigured(): boolean;
  streamChat(request: StreamChatRequest): AsyncGenerator<string, void, unknown>;
}
