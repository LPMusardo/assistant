import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeWait, ThrottledLlmProvider } from './throttled.provider';
import type { DecideRequest, LlmProvider } from '../llm.service';

describe('computeWait', () => {
  it('ne bloque pas sans historique ni quand désactivé', () => {
    expect(computeWait(1000, [], { minIntervalMs: 3000, maxCallsPerMinute: 10 })).toBe(0);
    expect(computeWait(1000, [999], { minIntervalMs: 0, maxCallsPerMinute: 0 })).toBe(0);
  });
  it('respecte l’intervalle minimum', () => {
    expect(computeWait(10_000, [9_000], { minIntervalMs: 3000, maxCallsPerMinute: 0 })).toBe(2000);
  });
  it('respecte le quota par minute (fenêtre glissante)', () => {
    const ts = [0, 10_000, 20_000];
    expect(computeWait(30_000, ts, { minIntervalMs: 0, maxCallsPerMinute: 3 })).toBe(30_000);
    expect(computeWait(30_000, ts, { minIntervalMs: 0, maxCallsPerMinute: 4 })).toBe(0);
  });
});

describe('ThrottledLlmProvider', () => {
  afterEach(() => vi.useRealTimers());
  const req = {} as DecideRequest;
  const inner: LlmProvider = { id: 'fake', decide: vi.fn(async () => ({ thought: '', action: { type: 'go_back' as const } })) };

  it('attend avant le 2e appel', async () => {
    vi.useFakeTimers();
    const p = new ThrottledLlmProvider(inner, { minIntervalMs: 3000, maxCallsPerMinute: 0 }, []);
    await p.decide(req, new AbortController().signal);
    let done = false;
    const second = p.decide(req, new AbortController().signal).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(2900);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    await second;
    expect(done).toBe(true);
  });

  it('l’attente est annulable (bouton stop)', async () => {
    vi.useFakeTimers();
    const p = new ThrottledLlmProvider(inner, { minIntervalMs: 10_000, maxCallsPerMinute: 0 }, [Date.now()]);
    const ctrl = new AbortController();
    const call = p.decide(req, ctrl.signal);
    ctrl.abort(new Error('stop'));
    await expect(call).rejects.toThrow('stop');
  });
});
