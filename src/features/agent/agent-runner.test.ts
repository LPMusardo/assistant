import { describe, expect, it, vi } from 'vitest';
import type { AgentAction, AgentDecision } from '@/features/actions/action.schema';
import type { ActionExecutor } from '@/features/actions/action-dispatcher';
import type { DomGateway } from '@/features/dom/dom-gateway';
import type { TabService } from '@/features/tabs/tab.service';
import type { HistoryRepository } from '@/features/session/history/history.repository';
import { DEFAULT_SETTINGS, type Settings } from '@/shared/config';
import { ok } from '@/shared/result';
import { AgentRunner, NEXT_TASK_PROMPT, PAUSED_PROMPT, type AgentDeps } from './agent-runner';
import type { AgentEvent, AgentSession } from './agent-state';

function setup(opts: { decisions?: AgentAction[]; settings?: Partial<Settings>; history?: AgentSession[]; blockLlm?: boolean } = {}) {
  const events: AgentEvent[] = [];
  const decisions = [...(opts.decisions ?? [])];
  const requests: string[] = [];
  const spoken: string[] = [];
  const cancel = vi.fn();
  const deps: AgentDeps = {
    dom: {
      snapshot: async () => ({ url: 'https://shop.test', title: 'Shop', header: '', content: '', footer: '' }),
      waitForSettle: async () => undefined,
    } as unknown as DomGateway,
    tabs: {
      getActive: async () => ({ tabId: 1, windowId: 1 }),
      list: async () => [{ id: 1, title: 'Shop', url: 'https://shop.test', active: true }],
    } as unknown as TabService,
    executor: {
      execute: async (a, ctx) => {
        const action = a as AgentAction;
        if (action.type === 'save_note') ctx.session.notes.push(action.content);
        return ok('ok');
      },
    } satisfies ActionExecutor,
    history: {
      save: async () => undefined,
      list: async () => opts.history ?? [],
      get: async () => undefined,
      remove: async () => undefined,
    } satisfies HistoryRepository,
    getSettings: async () => ({ ...DEFAULT_SETTINGS, llmMinIntervalMs: 0, llmMaxCallsPerMinute: 0, ...opts.settings }),
    createLlm: () => ({
      id: 'fake',
      decide: (req, signal) => {
        requests.push(req.observation);
        if (opts.blockLlm) return new Promise<AgentDecision>((_, reject) => signal.addEventListener('abort', () => reject(new Error('abort'))));
        const action = decisions.shift() ?? { type: 'done', summary: 'Fini.' };
        return Promise.resolve({ thought: '', action });
      },
    }),
    speech: {
      lastSpoken: '',
      speak: async (t: string) => void spoken.push(t),
      cancel: () => cancel(),
    },
    getUserId: async () => 'u',
    emit: (e) => events.push(e),
  };
  const runner = new AgentRunner(deps);
  const ended = () => vi.waitFor(() => expect(runner.view() && !['running', 'awaiting_user'].includes(runner.view()!.status)).toBe(true));
  return { runner, events, requests, spoken, ended, cancel };
}

describe('AgentRunner — fin de tâche', () => {
  it('après done : demande la tâche suivante puis rouvre le micro', async () => {
    const t = setup({ decisions: [{ type: 'done', summary: 'Bottes trouvées.' }] });
    await t.runner.start('cherche des bottes');
    await t.ended();
    await vi.waitFor(() => expect(t.events.at(-1)).toEqual({ type: 'listen' }));
    expect(t.spoken.at(-1)).toBe(`Bottes trouvées. ${NEXT_TASK_PROMPT}`);
  });

  it('après fail : rouvre aussi le micro', async () => {
    const t = setup({ decisions: [{ type: 'fail', reason: 'Captcha.' }] });
    await t.runner.start('cherche des bottes');
    await t.ended();
    await vi.waitFor(() => expect(t.events.at(-1)).toEqual({ type: 'listen' }));
  });

  it('après stop : ne rouvre pas le micro', async () => {
    const t = setup({ blockLlm: true });
    await t.runner.start('cherche des bottes');
    await vi.waitFor(() => expect(t.requests).toHaveLength(1));
    await t.runner.stop();
    expect(t.runner.view()?.status).toBe('stopped');
    expect(t.events).not.toContainEqual({ type: 'listen' });
    expect(t.spoken.at(-1)).toBe('Tâche arrêtée à votre demande.');
  });

  it('réglage désactivé : ne rouvre pas le micro', async () => {
    const t = setup({ settings: { autoListenAfterTask: false } });
    await t.runner.start('cherche des bottes');
    await t.ended();
    await vi.waitFor(() => expect(t.spoken).toEqual(['Fini.']));
    expect(t.events).not.toContainEqual({ type: 'listen' });
  });
});

describe('AgentRunner — silence', () => {
  it('coupe les annonces d’étapes sans arrêter la tâche, mais lit encore le résultat', async () => {
    const t = setup({ decisions: [{ type: 'scroll', direction: 'down' }, { type: 'scroll', direction: 'up' }, { type: 'done', summary: 'Fini.' }] });
    const decide = t.runner['deps'].createLlm;
    t.runner['deps'].createLlm = (s, w) => {
      const llm = decide(s, w);
      return {
        id: 'fake',
        decide: async (req, signal) => {
          if (req.stepIndex === 1) await gate; // la 2e décision attend que l'utilisateur ait dit « silence »
          return { ...(await llm.decide(req, signal)), speak: `étape ${req.stepIndex}` };
        },
      };
    };
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    await t.runner.start('cherche');
    await vi.waitFor(() => expect(t.spoken).toContain('étape 0'));
    await t.runner.silence();
    open();
    expect(t.cancel).toHaveBeenCalled();
    await t.ended();
    expect(t.runner.view()!.status).toBe('done');
    await vi.waitFor(() => expect(t.spoken.at(-1)).toBe(`Fini. ${NEXT_TASK_PROMPT}`));
    expect(t.spoken.filter((x) => x.startsWith('étape'))).toHaveLength(1);
  });
});

describe('AgentRunner — contexte de conversation', () => {
  it('la tâche suivante reçoit la tâche précédente et ses notes', async () => {
    const t = setup({ decisions: [{ type: 'save_note', content: 'Aigle : 89 €' }, { type: 'done', summary: 'Bottes Aigle à 89 €.' }] });
    await t.runner.start('cherche des bottes');
    await t.ended();
    await t.runner.start('ajoute-les au panier');
    const s = t.runner.view()!;
    expect(s.previousTasks).toEqual([{ goal: 'cherche des bottes', status: 'done', summary: 'Bottes Aigle à 89 €.' }]);
    expect(s.notes).toEqual(['Aigle : 89 €']);
    await vi.waitFor(() => expect(t.requests.at(-1)).toContain('1. cherche des bottes → réussie : Bottes Aigle à 89 €.'));
  });

  it('se rabat sur l’historique après un redémarrage du service worker, mais pas pour une vieille tâche', async () => {
    const past = (endedAt: number): AgentSession => ({
      id: 'old', userId: 'u', goal: 'cherche des bottes', status: 'done', summary: 'Trouvées.', startedAt: 0, endedAt,
      activeTabId: 1, windowId: 1, steps: [], notes: ['n'],
    });
    const recent = setup({ history: [past(Date.now() - 60_000)] });
    await recent.runner.start('ajoute-les');
    expect(recent.runner.view()!.previousTasks).toHaveLength(1);

    const old = setup({ history: [past(Date.now() - 2 * 60 * 60_000)] });
    await old.runner.start('ajoute-les');
    expect(old.runner.view()!.previousTasks).toEqual([]);
    expect(old.runner.view()!.notes).toEqual([]);
  });
});

describe('AgentRunner — pause', () => {
  it('se met en pause après l’étape en cours, journalise une action manuelle, puis reprend', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const t = setup({ decisions: [{ type: 'scroll', direction: 'down' }, { type: 'done', summary: 'Fini.' }] });
    const decide = t.runner['deps'].createLlm;
    t.runner['deps'].createLlm = (s, w) => {
      const llm = decide(s, w);
      return { id: 'fake', decide: async (req, signal) => (req.stepIndex === 0 && (waiting = true) && (await gate), llm.decide(req, signal)) };
    };
    let waiting = false;
    await t.runner.start('cherche');
    await vi.waitFor(() => expect(waiting).toBe(true)); // 1re décision en cours
    expect((await t.runner.pause()).success).toBe(true);
    release();
    await vi.waitFor(() => expect(t.runner.view()!.status).toBe('paused'));
    expect(t.runner.view()!.steps).toHaveLength(1); // l'étape en cours s'est terminée
    expect(t.spoken.at(-1)).toBe(PAUSED_PROMPT);

    await t.runner.recordManualStep({ type: 'go_back' }, ok('Retour.'), 'voice');
    expect(t.runner.view()!.steps.at(-1)).toMatchObject({ source: 'voice', decision: { action: { type: 'go_back' } } });

    expect((await t.runner.resume()).message).toBe('Je reprends.');
    await t.ended();
    expect(t.runner.view()!.status).toBe('done');
    expect(t.requests.at(-1)).toContain("go_back() (fait par l'utilisateur, voix)");
  });

  it('stop pendant la pause termine la tâche', async () => {
    const t = setup({ decisions: [{ type: 'scroll', direction: 'down' }] });
    await t.runner.pause().then((r) => expect(r.success).toBe(false)); // rien à mettre en pause
    await t.runner.start('cherche');
    await t.runner.pause();
    await vi.waitFor(() => expect(t.runner.view()!.status).toBe('paused'));
    await t.runner.stop();
    expect(t.runner.view()!.status).toBe('stopped');
  });
});
