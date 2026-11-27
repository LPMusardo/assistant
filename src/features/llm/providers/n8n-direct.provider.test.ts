import { afterEach, describe, expect, it, vi } from 'vitest';
import { N8nDirectProvider } from './n8n-direct.provider';
import type { DecideRequest } from '../llm.service';

const req = { goal: 'g', observation: 'o' } as DecideRequest;
const provider = new N8nDirectProvider({
  n8nWebhookUrl: 'http://n8n/webhook',
  n8nAuthHeaderName: 'X-Agent-Key',
  n8nAuthHeaderValue: 'secret',
});
const mockFetch = (body: unknown, status = 200) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })),
  );

afterEach(() => vi.unstubAllGlobals());

describe('N8nDirectProvider', () => {
  it('envoie le header d’auth et parse une décision directe', async () => {
    mockFetch({ thought: 't', action: { type: 'done', summary: 'fini' } });
    const d = await provider.decide(req, new AbortController().signal);
    expect(d.action).toEqual({ type: 'done', summary: 'fini' });
    const init = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>)['X-Agent-Key']).toBe('secret');
  });

  it('déballe la sortie brute d’un nœud LLM n8n ({ text: "```json…" })', async () => {
    mockFetch([{ text: '```json\n{"thought":"","action":{"type":"scroll","direction":"down"}}\n```' }]);
    const d = await provider.decide(req, new AbortController().signal);
    expect(d.action).toEqual({ type: 'scroll', direction: 'down' });
  });

  it('remonte une erreur HTTP', async () => {
    mockFetch('boom', 500);
    await expect(provider.decide(req, new AbortController().signal)).rejects.toThrow(/500/);
  });
});
