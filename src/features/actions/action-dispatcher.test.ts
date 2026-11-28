import { describe, expect, it, vi } from 'vitest';
import { ActionDispatcher, BUSY_MESSAGE } from './action-dispatcher';
import type { AgentControl } from './action-context';
import type { AgentSession, AgentStatus } from '@/features/agent/agent-state';
import type { DomGateway } from '@/features/dom/dom-gateway';
import type { TabService } from '@/features/tabs/tab.service';
import { DEFAULT_SETTINGS } from '@/shared/config';
import { ok } from '@/shared/result';

function setup(status: AgentStatus | null) {
  const session: AgentSession | null = status
    ? { id: 's', userId: 'u', goal: 'g', status, startedAt: 0, activeTabId: 7, windowId: 1, steps: [], notes: [] }
    : null;
  const dom = { run: vi.fn(async () => ok('fait')) } as unknown as DomGateway;
  const tabs = {
    getActive: async () => ({ tabId: 3, windowId: 1 }),
    list: async () => [
      { id: 3, title: 'Shop', url: 'https://shop.test/', active: true },
      { id: 7, title: 'Mail', url: 'https://mail.test/', active: false },
    ],
    goBack: vi.fn(async () => undefined),
    switchTo: vi.fn(async () => undefined),
  } as unknown as TabService;
  const spoken: string[] = [];
  const speech = { lastSpoken: '', speak: vi.fn(async (t: string) => void spoken.push(t)), cancel: vi.fn() };
  const agent = {
    view: () => session,
    start: vi.fn(async () => 'id'),
    stop: vi.fn(async () => undefined),
    reset: vi.fn(async () => undefined),
    pause: vi.fn(async () => ok('Pause demandée')),
    resume: vi.fn(async () => ok('Je reprends.')),
    reply: vi.fn(() => true),
    silence: vi.fn(async () => undefined),
    instruct: vi.fn(async () => ok('Bien noté, je reprends.')),
    recordManualStep: vi.fn(async () => undefined),
  } satisfies AgentControl;
  const d = new ActionDispatcher({
    dom,
    tabs,
    speech,
    getSettings: async () => DEFAULT_SETTINGS,
    panel: { emit: () => undefined, listen: vi.fn() },
  });
  d.attachAgent(agent);
  return { d, dom, tabs, agent, spoken };
}

describe('ActionDispatcher.dispatch', () => {
  it('hors tâche : agit sur l’onglet actif et annonce le résultat', async () => {
    const t = setup(null);
    const out = await t.d.dispatch({ type: 'scroll', args: { direction: 'down' }, source: 'voice' });
    expect(out.success).toBe(true);
    expect(t.dom.run).toHaveBeenCalledWith(3, { kind: 'scroll', direction: 'down', amount: undefined });
    expect(t.spoken).toEqual(['Je descends.']);
    expect(t.agent.recordManualStep).not.toHaveBeenCalled();
  });

  it('refuse la navigation manuelle pendant que l’agent agit', async () => {
    const t = setup('running');
    const out = await t.d.dispatch({ type: 'go_back', source: 'voice' });
    expect(out).toEqual({ success: false, message: BUSY_MESSAGE });
    expect(t.tabs.goBack).not.toHaveBeenCalled();
    expect(t.spoken).toEqual([BUSY_MESSAGE]);
  });

  it('en pause : exécute sur l’onglet de la tâche et journalise l’étape pour le LLM', async () => {
    const t = setup('paused');
    await t.d.dispatch({ type: 'go_back', source: 'keyboard' });
    expect(t.tabs.goBack).toHaveBeenCalledWith(7);
    expect(t.agent.recordManualStep).toHaveBeenCalledWith({ type: 'go_back' }, expect.objectContaining({ success: true }), 'keyboard');
  });

  it('une lecture (list_tabs) pendant que l’agent agit est exécutée mais pas journalisée', async () => {
    const t = setup('running');
    const out = await t.d.dispatch({ type: 'list_tabs', source: 'voice' });
    expect(out.success).toBe(true);
    expect(t.spoken).toHaveLength(1);
    expect(t.agent.recordManualStep).not.toHaveBeenCalled();
  });

  it('en pause : seules les actions qui changent la page sont journalisées', async () => {
    const t = setup('paused');
    await t.d.dispatch({ type: 'list_tabs', source: 'voice' });
    expect(t.agent.recordManualStep).not.toHaveBeenCalled();
    await t.d.dispatch({ type: 'cycle_tab', args: { direction: 'next' }, source: 'keyboard' });
    expect(t.tabs.switchTo).toHaveBeenCalledWith(3);
    expect(t.agent.recordManualStep).toHaveBeenCalledWith(
      { type: 'cycle_tab', direction: 'next' },
      expect.objectContaining({ success: true }),
      'keyboard',
    );
  });

  it('les actions de contrôle passent toujours, même pendant que l’agent agit', async () => {
    const t = setup('running');
    await t.d.dispatch({ type: 'toggle_pause', source: 'voice' });
    expect(t.agent.pause).toHaveBeenCalled();
    await t.d.dispatch({ type: 'stop_task', source: 'ui' });
    expect(t.agent.stop).toHaveBeenCalled();
  });

  it('refuse les actions réservées au LLM et les arguments invalides', async () => {
    const t = setup(null);
    expect((await t.d.dispatch({ type: 'done', args: { summary: 'x' }, source: 'ui' })).success).toBe(false);
    expect((await t.d.dispatch({ type: 'scroll', args: { direction: 'sideways' }, source: 'ui' })).success).toBe(false);
    expect((await t.d.dispatch({ type: 'nope', source: 'ui' })).success).toBe(false);
  });

  it('start_task / reply passent par l’agent', async () => {
    const t = setup('awaiting_user');
    await t.d.dispatch({ type: 'reply', args: { text: 'oui' }, source: 'voice' });
    expect(t.agent.reply).toHaveBeenCalledWith('oui');
    const idle = setup(null);
    await idle.d.dispatch({ type: 'start_task', args: { goal: 'bottes 42' }, source: 'voice' });
    expect(idle.agent.start).toHaveBeenCalledWith('bottes 42');
  });
});
