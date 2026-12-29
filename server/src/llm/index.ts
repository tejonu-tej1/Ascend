import { AnthropicProvider } from './anthropic.js';
import { GeminiProvider } from './gemini.js';
import { LLMProvider } from './types.js';

export type ProviderName = 'gemini' | 'anthropic';

export function getLLMProvider(override?: ProviderName): LLMProvider {
  const selected = (
    override ||
    process.env.LLM_PROVIDER ||
    'gemini'
  ).toLowerCase() as ProviderName;

  if (selected === 'anthropic') {
    return new AnthropicProvider();
  }
  return new GeminiProvider();
}

export * from './types.js';
