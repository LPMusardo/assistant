import { describe, expect, it } from 'vitest';
import { DEFAULT_TRIGGERS } from '../commands';
import type { Utterance } from '../trigger';
import { routeUtterance } from './utterance-router';
import type { AgentStatus } from '@/features/agent/agent-state';

const say = (text: string, mode: Utterance['mode'] = 'dictation', isFinal = true): Utterance => ({ id: '1:0', text, isFinal, mode });
const route = (u: Utterance, status: AgentStatus = 'idle', isEcho = false, triggers = DEFAULT_TRIGGERS) =>
  routeUtterance(u, { status, isEcho: () => isEcho, assistantSpeaking: false }, triggers);
const type = (r: ReturnType<typeof routeUtterance>) => (r.kind === 'dispatch' ? r.request.type : r.kind);

describe('routeUtterance — dictée', () => {
  it('démarre une tâche quand rien ne tourne', () => {
    expect(route(say('achète des bottes'))).toEqual({
      kind: 'dispatch',
      request: { type: 'start_task', args: { goal: 'achète des bottes' }, source: 'voice' },
    });
    expect(type(route(say('achète des bottes'), 'done'))).toBe('start_task');
  });
  it('« stop » / « arrête » stoppe une tâche active', () => {
    expect(type(route(say('Stop'), 'running'))).toBe('stop_task');
    expect(type(route(say('arrête tout'), 'awaiting_user'))).toBe('stop_task');
  });
  it('répond à une question en attente', () => {
    expect(route(say('oui'), 'awaiting_user')).toEqual({
      kind: 'dispatch',
      request: { type: 'reply', args: { text: 'oui' }, source: 'voice' },
    });
    expect(type(route(say('non merci'), 'awaiting_user'))).toBe('reply');
  });
  it('signale occupé pendant une tâche', () => {
    expect(route(say('autre chose'), 'running')).toEqual({ kind: 'busy' });
    expect(route(say('rien'), 'running')).toEqual({ kind: 'busy' });
  });
  it('en pause : une demande dictée devient une consigne, une phrase entendue en écoute permanente est ignorée', () => {
    expect(route(say('plutôt la version rouge'), 'paused')).toEqual({
      kind: 'dispatch',
      request: { type: 'instruct_task', args: { text: 'plutôt la version rouge' }, source: 'voice' },
    });
    expect(route(say('plutôt la version rouge', 'command'), 'paused')).toEqual({ kind: 'ignore', reason: 'not-a-command' });
    expect(type(route(say('reprends', 'command'), 'paused'))).toBe('resume_task');
  });
  it('« assistant » ouvre la dictée aussi en pause, pas pendant que l’agent agit', () => {
    expect(type(route(say('assistant', 'command'), 'paused'))).toBe('start_dictation');
    expect(type(route(say('assistant', 'command'), 'idle'))).toBe('start_dictation');
    expect(route(say('assistant', 'command'), 'running')).toEqual({ kind: 'ignore', reason: 'not-a-command' });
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

describe('routeUtterance — pendant que l’assistant parle (haut-parleurs)', () => {
  const spoken = 'je clique sur le bouton suivant';
  const speaking = (u: Utterance, status: AgentStatus = 'running') =>
    routeUtterance(u, { status, isEcho: (t) => ` ${spoken} `.includes(` ${t.toLowerCase()} `), assistantSpeaking: true }, DEFAULT_TRIGGERS);

  it('n’envoie pas de réponse ni de tâche : ce serait sa propre voix mal transcrite', () => {
    expect(speaking(say('voulez vous confirmer l’achat'), 'awaiting_user')).toEqual({ kind: 'ignore', reason: 'speaking' });
    expect(speaking(say('achète des bottes'), 'done')).toEqual({ kind: 'ignore', reason: 'speaking' });
    expect(speaking(say('descends', 'command'), 'idle')).toEqual({ kind: 'ignore', reason: 'speaking' });
  });
  it('laisse passer les interruptions, même en fin de transcription mêlée à sa voix', () => {
    expect(type(speaking(say('stop', 'command', false)))).toBe('stop_task');
    expect(type(speaking(say('je clique sur le bouton stop', 'command')))).toBe('stop_task');
    expect(type(speaking(say('chut', 'command'), 'awaiting_user'))).toBe('silence');
    expect(type(speaking(say('le bouton suivant pause', 'command')))).toBe('toggle_pause');
  });
  it('ignore une commande en fin de phrase si ce sont les mots que l’assistant prononce', () => {
    const r = routeUtterance(
      say('appuyez sur stop', 'command'),
      { status: 'running', isEcho: (t) => t === 'stop', assistantSpeaking: true },
      DEFAULT_TRIGGERS,
    );
    expect(r).toEqual({ kind: 'ignore', reason: 'speaking' });
  });
});

describe('routeUtterance — nouvelle tâche après un stop', () => {
  it('« assistant » ouvre la dictée, « assistant + demande » lance la tâche', () => {
    expect(type(route(say('assistant', 'command'), 'stopped'))).toBe('start_dictation');
    expect(route(say('assistant, achète des bottes', 'command'), 'stopped')).toMatchObject({
      kind: 'dispatch',
      request: { type: 'start_task', args: { goal: 'achète des bottes' } },
    });
  });
  it('ignoré pendant que l’assistant parle', () => {
    const r = routeUtterance(
      say('assistant', 'command'),
      { status: 'stopped', isEcho: () => false, assistantSpeaking: true },
      DEFAULT_TRIGGERS,
    );
    expect(r).toEqual({ kind: 'ignore', reason: 'speaking' });
  });
});
