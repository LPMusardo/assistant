import { describe, expect, it } from 'vitest';
import { DEFAULT_TRIGGERS } from '../commands';
import type { Utterance } from '../trigger';
import { routeUtterance } from './utterance-router';
import type { AgentStatusLike } from './voice-matcher';

const say = (text: string, mode: Utterance['mode'] = 'dictation', isFinal = true): Utterance => ({ id: '1:0', text, isFinal, mode });
const route = (u: Utterance, status: AgentStatusLike = 'idle', isEcho = false, triggers = DEFAULT_TRIGGERS) =>
  routeUtterance(u, { status, isEcho }, triggers);
const type = (r: ReturnType<typeof routeUtterance>) => (r.kind === 'dispatch' ? r.request.type : r.kind);

describe('routeUtterance — dictée', () => {
  it('démarre une tâche quand rien ne tourne', () => {
    expect(route(say('achète des bottes'))).toEqual({ kind: 'dispatch', request: { type: 'start_task', args: { goal: 'achète des bottes' }, source: 'voice' } });
    expect(type(route(say('achète des bottes'), 'done'))).toBe('start_task');
  });
  it('« stop » / « arrête » stoppe une tâche active', () => {
    expect(type(route(say('Stop'), 'running'))).toBe('stop_task');
    expect(type(route(say('arrête tout'), 'awaiting_user'))).toBe('stop_task');
  });
  it('répond à une question en attente', () => {
    expect(route(say('oui'), 'awaiting_user')).toEqual({ kind: 'dispatch', request: { type: 'reply', args: { text: 'oui' }, source: 'voice' } });
    expect(type(route(say('non merci'), 'awaiting_user'))).toBe('reply');
  });
  it('signale occupé pendant une tâche', () => {
    expect(route(say('autre chose'), 'running')).toEqual({ kind: 'busy' });
    expect(route(say('rien'), 'running')).toEqual({ kind: 'busy' });
  });
  it('clôt la conversation sur une formule de fin quand rien ne tourne', () => {
    for (const t of ['non merci', 'Non, merci.', 'c’est tout', "C'est tout merci", 'rien', 'au revoir', 'non']) {
      expect(type(route(say(t), 'done'))).toBe('dismiss');
    }
  });
  it('ne confond pas un objectif avec une formule de fin', () => {
    expect(type(route(say('rien de plus cher que 50 €'), 'done'))).toBe('start_task');
    expect(type(route(say('non, cherche plutôt des baskets'), 'done'))).toBe('start_task');
  });
  it('« silence » coupe la voix, même pendant une tâche ou une question', () => {
    expect(type(route(say('Silence !'), 'running'))).toBe('silence');
    expect(type(route(say('chut'), 'awaiting_user'))).toBe('silence');
    expect(type(route(say('tais-toi'), 'idle'))).toBe('silence');
  });
  it('utilise les déclencheurs réglés', () => {
    const triggers = { ...DEFAULT_TRIGGERS, stop: { voice: ['halte'], panelKey: '' }, silence: { voice: ['calme'], panelKey: '' } };
    expect(type(route(say('halte'), 'running', false, triggers))).toBe('stop_task');
    expect(route(say('stop'), 'running', false, triggers)).toEqual({ kind: 'busy' });
    expect(type(route(say('calme toi'), 'running', false, triggers))).toBe('silence');
  });
});

describe('routeUtterance — écoute permanente', () => {
  it('reconnaît les commandes locales sans appel LLM', () => {
    expect(type(route(say('descends', 'command')))).toBe('scroll');
    expect(type(route(say('stop', 'command'), 'running'))).toBe('stop_task');
  });
  it('ignore toute autre phrase (pas de tâche lancée)', () => {
    expect(route(say('achète des bottes', 'command'))).toEqual({ kind: 'ignore', reason: 'not-a-command' });
  });
  it('accepte une réponse à une question (follow-up)', () => {
    expect(type(route(say('taille 42', 'command'), 'awaiting_user'))).toBe('reply');
  });
  it('ignore l’écho de la synthèse vocale', () => {
    expect(route(say('stop', 'command'), 'running', true)).toEqual({ kind: 'ignore', reason: 'echo' });
  });
  it('les partiels ne déclenchent que stop / silence', () => {
    expect(type(route(say('stop', 'command', false), 'running'))).toBe('stop_task');
    expect(route(say('taille 42', 'command', false), 'awaiting_user')).toEqual({ kind: 'ignore', reason: 'partial' });
  });
});
