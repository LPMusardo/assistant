import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Utterance } from '@/features/triggers/trigger';
import type { RecognitionHandlers, SpeechRecognizer } from './speech-recognizer';
import { VoiceListener } from './voice-listener';

class FakeRecognizer implements SpeechRecognizer {
  id = 'fake';
  isSupported = true;
  handlers: RecognitionHandlers | null = null;
  starts: { continuous: boolean }[] = [];
  start(_lang: string, handlers: RecognitionHandlers, options = { continuous: false }) {
    this.handlers = handlers;
    this.starts.push(options);
  }
  stop() {
    this.handlers?.onEnd?.();
  }
  abort() {
    this.handlers = null;
  }
  say(text: string, isFinal = true, index = 0) {
    this.handlers!.onResult({ index, text, isFinal });
  }
}

function setup(mode: 'always-on' | 'push-to-talk') {
  const rec = new FakeRecognizer();
  const utterances: Utterance[] = [];
  const errors: string[] = [];
  const cues: string[] = [];
  const listener = new VoiceListener(
    rec,
    { onUtterance: (u) => utterances.push(u), onState: () => undefined, onError: (e) => errors.push(e), onCue: (c) => cues.push(c) },
    { lang: 'fr-FR', mode },
  );
  return { rec, listener, utterances, errors, cues };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('VoiceListener', () => {
  it('always-on : écoute en continu, phrases en mode command, relance après la fin', () => {
    const t = setup('always-on');
    t.listener.start();
    expect(t.rec.starts).toEqual([{ continuous: true }]);
    t.rec.say('descends');
    expect(t.utterances.at(-1)).toMatchObject({ text: 'descends', mode: 'command', isFinal: true });
    t.rec.handlers!.onEnd!();
    vi.advanceTimersByTime(400);
    expect(t.rec.starts).toHaveLength(2);
  });

  it('dictate() : seule la phrase suivante part en dictée', () => {
    const t = setup('always-on');
    t.listener.start();
    t.listener.dictate();
    t.rec.say('achète des bottes');
    t.rec.say('descends', true, 1);
    expect(t.utterances.map((u) => u.mode)).toEqual(['dictation', 'command']);
  });

  it('bip à chaque ouverture du micro, même déjà ouvert, avec un délai relancé', () => {
    const t = setup('always-on');
    t.listener.start();
    t.listener.dictate();
    vi.advanceTimersByTime(10_000);
    t.listener.dictate();
    expect(t.cues).toEqual(['start', 'start']);
    vi.advanceTimersByTime(10_000); // 20 s après la 1re ouverture, 10 s après la 2de : toujours en dictée
    t.rec.say('achète des bottes');
    expect(t.utterances.at(-1)?.mode).toBe('dictation');
    expect(t.cues).toEqual(['start', 'start', 'stop']);
    t.listener.stopDictation(); // déjà fermée : pas de second bip de fin
    expect(t.cues).toEqual(['start', 'start', 'stop']);
  });

  it('dictée sans rien dire : fermée après le délai', () => {
    const t = setup('always-on');
    t.listener.start();
    t.listener.dictate();
    vi.advanceTimersByTime(12_000);
    expect(t.cues).toEqual(['start', 'stop']);
    t.rec.say('achète des bottes');
    expect(t.utterances.at(-1)?.mode).toBe('command');
  });

  it('phrase commencée juste avant la fin du délai : la dictée attend qu’elle se termine', () => {
    const t = setup('always-on');
    t.listener.start();
    t.listener.dictate();
    vi.advanceTimersByTime(11_000);
    t.rec.say('achète des', false);
    vi.advanceTimersByTime(2_000); // 13 s : au-delà du délai initial
    t.rec.say('achète des bottes en cuir', false);
    vi.advanceTimersByTime(3_000);
    expect(t.cues).toEqual(['start']);
    t.rec.say('achète des bottes en cuir');
    expect(t.utterances.at(-1)).toMatchObject({ text: 'achète des bottes en cuir', mode: 'dictation', isFinal: true });
    expect(t.cues).toEqual(['start', 'stop']);
  });

  it('partiel sans phrase finale : la dictée se ferme après un silence', () => {
    const t = setup('always-on');
    t.listener.start();
    t.listener.dictate();
    vi.advanceTimersByTime(11_000);
    t.rec.say('euh', false);
    vi.advanceTimersByTime(4_000);
    expect(t.cues).toEqual(['start', 'stop']);
  });

  it('un partiel en début de dictée ne raccourcit pas le délai', () => {
    const t = setup('always-on');
    t.listener.start();
    t.listener.dictate();
    t.rec.say('euh', false);
    vi.advanceTimersByTime(11_000);
    expect(t.cues).toEqual(['start']);
  });

  it('push-to-talk : pas d’écoute avant dictate(), une phrase en dictée', () => {
    const t = setup('push-to-talk');
    t.listener.start();
    expect(t.rec.starts).toHaveLength(0);
    t.listener.dictate();
    expect(t.rec.starts).toEqual([{ continuous: false }]);
    t.rec.say('achète des bottes');
    expect(t.utterances[0]).toMatchObject({ mode: 'dictation' });
  });

  it('push-to-talk : micro coupé en pleine phrase, la phrase finalisée reste une dictée', () => {
    const t = setup('push-to-talk');
    t.rec.stop = () => undefined; // comme Chrome : stop() finalise d'abord le segment, puis onend
    t.listener.dictate();
    t.rec.say('achète des', false);
    t.listener.stopDictation();
    expect(t.cues).toEqual(['start', 'stop']);
    t.rec.say('achète des bottes');
    t.rec.handlers!.onEnd!();
    expect(t.utterances.at(-1)).toMatchObject({ text: 'achète des bottes', mode: 'dictation', isFinal: true });
  });

  it('push-to-talk : délai écoulé en pleine phrase, la phrase finalisée reste une dictée', () => {
    const t = setup('push-to-talk');
    t.rec.stop = () => undefined;
    t.listener.dictate();
    vi.advanceTimersByTime(11_000);
    t.rec.say('achète des', false);
    vi.advanceTimersByTime(4_000);
    expect(t.cues).toEqual(['start', 'stop']);
    t.rec.say('achète des bottes');
    expect(t.utterances.at(-1)).toMatchObject({ mode: 'dictation', isFinal: true });
  });

  it('push-to-talk : après la fin de session, plus de dictée résiduelle', () => {
    const t = setup('push-to-talk');
    t.rec.stop = () => undefined;
    t.listener.dictate();
    t.listener.stopDictation();
    t.rec.handlers!.onEnd!();
    t.rec.say('achète des bottes');
    expect(t.utterances.at(-1)?.mode).toBe('command');
  });

  it('micro refusé : erreur remontée, pas de relance', () => {
    const t = setup('always-on');
    t.listener.start();
    t.rec.handlers!.onError!('not-allowed');
    t.rec.handlers!.onEnd!();
    vi.advanceTimersByTime(20_000);
    expect(t.errors).toEqual(['mic-permission']);
    expect(t.rec.starts).toHaveLength(1);
  });

  it('n’envoie pas les longs partiels (ce ne sont pas des commandes)', () => {
    const t = setup('always-on');
    t.listener.start();
    t.rec.say('stop', false);
    t.rec.say('je voudrais acheter des bottes en cuir marron pas trop chères', false);
    expect(t.utterances.map((u) => u.text)).toEqual(['stop']);
  });

  it('dictate() en always-on repart d’une session neuve (pas de fin de voix de l’assistant en dictée)', () => {
    const t = setup('always-on');
    t.listener.start();
    const old = t.rec.handlers!;
    t.listener.dictate();
    expect(t.rec.starts).toHaveLength(2);
    old.onResult({ index: 0, text: 'que voulez-vous faire', isFinal: true });
    expect(t.utterances).toEqual([]);
    t.rec.say('achète des bottes');
    expect(t.utterances).toMatchObject([{ text: 'achète des bottes', mode: 'dictation' }]);
  });
});
