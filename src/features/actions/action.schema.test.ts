import { describe, expect, it } from 'vitest';
import { DecisionParseError, parseDecision } from './action.schema';

describe('parseDecision', () => {
  it('accepte un objet déjà parsé', () => {
    const d = parseDecision({ thought: 't', action: { type: 'click', index: 3 } });
    expect(d.action).toEqual({ type: 'click', index: 3 });
  });

  it('extrait le JSON entouré de fences markdown et de texte', () => {
    const raw =
      'Voici :\n```json\n{"thought":"x","speak":"Je cherche","action":{"type":"type","index":0,"text":"bottes","submit":true}}\n```';
    const d = parseDecision(raw);
    expect(d.speak).toBe('Je cherche');
    expect(d.action).toMatchObject({ type: 'type', text: 'bottes', submit: true });
  });

  it('met thought à "" par défaut', () => {
    expect(parseDecision({ action: { type: 'go_back' } }).thought).toBe('');
  });

  it('rejette un type d’action inconnu', () => {
    expect(() => parseDecision({ action: { type: 'hack' } })).toThrow(DecisionParseError);
  });

  it('rejette une action de contrôle (réservée aux déclencheurs humains)', () => {
    expect(() => parseDecision({ action: { type: 'stop_task' } })).toThrow(DecisionParseError);
  });

  it('rejette un index négatif', () => {
    expect(() => parseDecision({ action: { type: 'click', index: -1 } })).toThrow(/index/);
  });

  it('rejette un texte sans JSON', () => {
    expect(() => parseDecision('je ne sais pas')).toThrow(DecisionParseError);
  });
});
