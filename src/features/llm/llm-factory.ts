import type { Settings } from '@/shared/config';
import type { LlmProvider } from './llm.service';
import { N8nDirectProvider } from './providers/n8n-direct.provider';
import { ThrottledLlmProvider } from './providers/throttled.provider';

export function createLlmProvider(settings: Settings, onWait?: (ms: number) => void): LlmProvider {
  const provider = createBaseProvider(settings);
  const { llmMinIntervalMs: minIntervalMs, llmMaxCallsPerMinute: maxCallsPerMinute } = settings;
  return minIntervalMs > 0 || maxCallsPerMinute > 0
    ? new ThrottledLlmProvider(provider, { minIntervalMs, maxCallsPerMinute, onWait })
    : provider;
}

function createBaseProvider(settings: Settings): LlmProvider {
  switch (settings.llmProvider) {
    case 'n8n-direct':
      return new N8nDirectProvider(settings);
  }
}
