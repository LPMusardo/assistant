import { describe, expect, it } from 'vitest';
import { DEFAULT_TRIGGERS } from '../commands';
import { normalizeUtterance } from './normalize';
import { matchCommand, rawRemainder } from './voice-matcher';

const final = (text: string, mode: 'command' | 'dictation' = 'command') => ({ text, isFinal: true, mode });
const id = (text: string, status: Parameters<typeof matchCommand>[1] = 'idle', mode: 'command' | 'dictation' = 'command') =>
  matchCommand(final(text, mode), status)?.id ?? null;

describe('normalizeUtterance', () => {
  it('ignore accents, majuscules, ponctuation, adresse et politesse', () => {
    expect(normalizeUtterance('Assistant, arrête-toi !')).toBe('arrete toi');
    expect(normalizeUtterance('Descends, s’il te plaît.')).toBe('descends');
  });
});

describe('matchCommand', () => {
  it('prefix (stop, silence) : mot entier en début de phrase', () => {
    expect(id('Arrête tout !', 'running')).toBe('stop');
    expect(id('arrete', 'running')).toBe('stop');
    expect(id('Tais-toi.', 'running')).toBe('silence');
    expect(id('stopper', 'running')).toBeNull();
    expect(id('cherche un stop', 'running')).toBeNull();
  });

  it('exact : la phrase entière doit correspondre (pas de déclenchement au milieu d’une demande)', () => {
    expect(id('descends')).toBe('scrollDown');
    expect(id('Descends s’il te plaît')).toBe('scrollDown');
    expect(id('descends voir les chaussures')).toBeNull();
    expect(id('où suis-je ?')).toBe('whereAmI');
    expect(id('onglet suivant')).toBe('nextTab');
  });

  it('les commandes partielles se limitent à celles marquées onPartial', () => {
    expect(matchCommand({ text: 'stop', isFinal: false, mode: 'command' }, 'running')?.id).toBe('stop');
    expect(matchCommand({ text: 'descends', isFinal: false, mode: 'command' }, 'idle')).toBeNull();
  });

  it('respecte l’état de l’agent', () => {
    expect(id('pause', 'running')).toBe('pause');
    expect(id('pause', 'idle')).toBeNull();
    expect(id('reprends', 'paused')).toBe('resume');
    expect(id('continue', 'awaiting_user')).toBeNull(); // « continue » est alors une réponse
    expect(id('descends', 'running')).toBeNull(); // l'agent pilote : pas de navigation manuelle
    expect(id('descends', 'paused')).toBe('scrollDown');
  });

  it('respecte le mode d’écoute (formule de fin seulement en dictée)', () => {
    expect(id('non merci', 'idle', 'command')).toBeNull();
    expect(id('Non, merci.', 'idle', 'dictation')).toBe('dismiss');
    expect(id('rien de plus cher que 50 €', 'idle', 'dictation')).toBeNull();
  });

  it('extrait les arguments depuis le texte brut', () => {
    expect(matchCommand(final('Recherche web chaussures à talons'), 'idle')?.args).toEqual({ query: 'chaussures à talons' });
    expect(matchCommand(final('va sur Amazon.fr'), 'idle')?.args).toEqual({ url: 'amazon.fr' });
    expect(matchCommand(final('va sur leboncoin point fr'), 'idle')?.args).toEqual({ url: 'leboncoin.fr' });
    // Pas une adresse : ce n'est pas la commande « aller sur » (la demande ira au LLM en dictée).
    expect(matchCommand(final('va sur amazon et achète des bottes'), 'idle')).toBeNull();
    expect(matchCommand(final('recherche web'), 'idle')).toBeNull();
  });

  it('ajoute les arguments fixes de la commande', () => {
    expect(matchCommand(final('remonte'), 'idle')?.args).toEqual({ direction: 'up' });
  });

  it('utilise les phrases réglées par l’utilisateur', () => {
    const triggers = { ...DEFAULT_TRIGGERS, stop: { voice: ['halte'], panelKey: '' } };
    expect(matchCommand(final('halte'), 'running', triggers)?.id).toBe('stop');
    expect(matchCommand(final('stop'), 'running', triggers)).toBeNull();
    expect(matchCommand(final('stop'), 'running', { ...triggers, silence: { voice: [''], panelKey: '' } })).toBeNull();
  });
});

describe('rawRemainder', () => {
  it('garde la casse et la ponctuation de la fin de phrase', () => {
    expect(rawRemainder('Va sur Amazon.fr, s’il te plaît', 'va sur')).toBe('Amazon.fr');
    expect(rawRemainder('Assistant, recherche web : bottes 42', 'recherche web')).toBe('bottes 42');
  });
});
