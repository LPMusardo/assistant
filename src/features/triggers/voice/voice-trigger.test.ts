import { describe, expect, it, vi } from 'vitest';
import type { AgentSession, AgentStatus } from '@/features/agent/agent-state';
import { DEFAULT_SETTINGS } from '@/shared/config';
import { ok } from '@/shared/result';
import { BUSY_VOICE_MESSAGE, createUtteranceHandler } from './voice-trigger';

function setup(status: AgentStatus | null = null) {
  const dispatcher = { dispatch: vi.fn(async () => ok('ok')), announce: vi.fn(async () => undefined) };
  const handle = createUtteranceHandler({
    dispatcher,
    speech: { isEcho: () => false, speakingNow: false },
    currentSession: () => (status ? ({ status } as AgentSession) : null),
    getSettings: async () => DEFAULT_SETTINGS,
  });
  return { dispatcher, handle };
}

describe('createUtteranceHandler', () => {
  it('commande reconnue sur un partiel : la version finale du même segment est ignorée', async () => {
    const t = setup('running');
    await t.handle({ id: 'u1', text: 'stop', isFinal: false, mode: 'command' });
    await t.handle({ id: 'u1', text: 'stop', isFinal: true, mode: 'command' });
    expect(t.dispatcher.dispatch).toHaveBeenCalledTimes(1);
    expect(t.dispatcher.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'stop_task', source: 'voice' }));
  });

  it('demande dictée pendant une tâche en cours : annonce « tâche en cours », rien n’est exécuté', async () => {
    const t = setup('running');
    await t.handle({ id: 'u2', text: 'cherche des chaussures', isFinal: true, mode: 'dictation' });
    expect(t.dispatcher.announce).toHaveBeenCalledWith(BUSY_VOICE_MESSAGE, { interrupt: true });
    expect(t.dispatcher.dispatch).not.toHaveBeenCalled();
  });

  it('hors tâche, en dictée : lance une tâche', async () => {
    const t = setup();
    await t.handle({ id: 'u3', text: 'cherche des chaussures', isFinal: true, mode: 'dictation' });
    expect(t.dispatcher.dispatch).toHaveBeenCalledWith({ type: 'start_task', args: { goal: 'cherche des chaussures' }, source: 'voice' });
  });
});
