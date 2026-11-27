import type { DecideRequest, LlmProvider } from '../llm.service';
import { parseDecision, type AgentDecision } from '@/features/actions/action.schema';
import type { Settings } from '@/shared/config';

/**
 * Appelle directement le webhook n8n. Accepte plusieurs formes de réponse :
 * - la décision elle-même `{ thought, speak, action }`
 * - `{ output: "..." }` / `{ text: "..." }` (sortie brute d'un nœud LLM n8n), ou un tableau d'items n8n.
 */
export class N8nDirectProvider implements LlmProvider {
  readonly id = 'n8n-direct';

  constructor(private readonly settings: Pick<Settings, 'n8nWebhookUrl' | 'n8nAuthHeaderName' | 'n8nAuthHeaderValue'>) {}

  async decide(req: DecideRequest, signal: AbortSignal): Promise<AgentDecision> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const { n8nAuthHeaderName, n8nAuthHeaderValue } = this.settings;
    if (n8nAuthHeaderName && n8nAuthHeaderValue) headers[n8nAuthHeaderName] = n8nAuthHeaderValue;

    const res = await fetch(this.settings.n8nWebhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(req),
      signal,
    });
    if (!res.ok) throw new Error(`n8n a répondu ${res.status} ${res.statusText}: ${(await res.text()).slice(0, 300)}`);

    const body = await res.text();
    return parseDecision(unwrap(safeJson(body)));
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function unwrap(value: unknown): unknown {
  if (Array.isArray(value)) return unwrap(value[0]);
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if ('action' in o) return o;
    for (const key of ['output', 'text', 'response', 'json']) {
      if (key in o) return unwrap(o[key]);
    }
  }
  return value;
}
