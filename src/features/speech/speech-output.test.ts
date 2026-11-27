import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@/shared/config';
import { SpeechOutput } from './speech-output';

function setup() {
  let now = 0;
  let finish!: () => void;
  const synth = { id: 'fake', speak: vi.fn(() => new Promise<void>((r) => (finish = r))), cancel: vi.fn() };
  const out = new SpeechOutput(async () => DEFAULT_SETTINGS, () => synth, () => now);
  return { out, synth, finish: () => finish(), advance: (ms: number) => (now += ms) };
}

describe('SpeechOutput', () => {
  it('mémorise la dernière phrase et détecte l’écho pendant et juste après la phrase', async () => {
    const t = setup();
    const done = t.out.speak('Je descends la page.');
    await vi.waitFor(() => expect(t.synth.speak).toHaveBeenCalled());
    expect(t.out.lastSpoken).toBe('Je descends la page.');
    expect(t.out.speaking).toBe(true);
    expect(t.out.isEcho('descends la page')).toBe(true);
    expect(t.out.isEcho('stop')).toBe(false);
    t.finish();
    await done;
    t.advance(1000);
    expect(t.out.isEcho('je descends')).toBe(true);
    t.advance(5000);
    expect(t.out.isEcho('je descends')).toBe(false);
  });

  it('ne compte que des mots entiers', async () => {
    const t = setup();
    void t.out.speak('Tâche arrêtée.');
    await vi.waitFor(() => expect(t.synth.speak).toHaveBeenCalled());
    expect(t.out.isEcho('tache arretee')).toBe(true);
    expect(t.out.isEcho('arret')).toBe(false);
  });
});
