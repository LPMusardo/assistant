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

function setup(
  opts: {
    decisions?: AgentAction[];
    settings?: Partial<Settings>;
    history?: AgentSession[];
    blockLlm?: boolean;
    /** Ces phrases restent « en cours de lecture » jusqu'à cancel() (pour dire « silence » pendant). */
    holdSpeech?: (text: string) => boolean;
  } = {},
) {
  const events: AgentEvent[] = [];
  const decisions = [...(opts.decisions ?? [])];
  const requests: string[] = [];
  const spoken: string[] = [];
  const listen = vi.fn();
  let held: (() => void)[] = [];
  const cancel = vi.fn(() => {
    held.forEach((r) => r());
    held = [];
  });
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
      clear: vi.fn(async () => undefined),
    } satisfies HistoryRepository,
    getSettings: async () => ({ ...DEFAULT_SETTINGS, llmMinIntervalMs: 0, llmMaxCallsPerMinute: 0, ...opts.settings }),
    createLlm: () => ({
      id: 'fake',
      decide: (req, signal) => {
        requests.push(req.observation);
        if (opts.blockLlm)
          return new Promise<AgentDecision>((_, reject) => signal.addEventListener('abort', () => reject(new Error('abort'))));
        const action = decisions.shift() ?? { type: 'done', summary: 'Fini.' };
        return Promise.resolve({ thought: '', action });
      },
    }),
    speech: {
      lastSpoken: '',
      speak: (t: string) => {
        spoken.push(t);
        return opts.holdSpeech?.(t) ? new Promise<void>((r) => held.push(r)) : Promise.resolve();
      },
      cancel: () => cancel(),
    },
    getUserId: async () => 'u',
    emit: (e) => events.push(e),
    ui: { listen },
  };
  const runner = new AgentRunner(deps);
  const ended = () => vi.waitFor(() => expect(runner.view() && !['running', 'awaiting_user'].includes(runner.view()!.status)).toBe(true));
  return { runner, events, requests, spoken, ended, cancel, listen, history: deps.history };
}

describe('AgentRunner — fin de tâche', () => {
  it('après done : demande la tâche suivante puis rouvre le micro', async () => {
    const t = setup({ decisions: [{ type: 'done', summary: 'Bottes trouvées.' }] });
    await t.runner.start('cherche des bottes');
    await t.ended();
    await vi.waitFor(() => expect(t.listen).toHaveBeenCalledWith('follow-up'));
    expect(t.spoken.at(-1)).toBe(`Bottes trouvées. ${NEXT_TASK_PROMPT}`);
  });

  it('après fail : rouvre aussi le micro', async () => {
    const t = setup({ decisions: [{ type: 'fail', reason: 'Captcha.' }] });
    await t.runner.start('cherche des bottes');
    await t.ended();
    await vi.waitFor(() => expect(t.listen).toHaveBeenCalledWith('follow-up'));
  });

  it('après stop : coupe la voix, demande la suite puis rouvre le micro', async () => {
    const t = setup({ blockLlm: true });
    await t.runner.start('cherche des bottes');
    await vi.waitFor(() => expect(t.requests).toHaveLength(1));
    await t.runner.stop();
    expect(t.runner.view()?.status).toBe('stopped');
    expect(t.cancel).toHaveBeenCalled();
    expect(t.spoken.at(-1)).toBe(`Tâche arrêtée à votre demande. ${NEXT_TASK_PROMPT}`);
    expect(t.listen).toHaveBeenCalledWith('follow-up');
  });

  it('nouvelle tâche pendant une tâche (« Relancer ») : remplace sans annonce ni fenêtre micro', async () => {
    const t = setup({ blockLlm: true });
    await t.runner.start('cherche des bottes');
    await vi.waitFor(() => expect(t.requests).toHaveLength(1));
    const first = t.runner.view()!;
    await t.runner.start('cherche des chaussettes');
    expect(first.status).toBe('stopped');
    expect(t.runner.view()?.goal).toBe('cherche des chaussettes');
    expect(t.runner.view()?.status).toBe('running');
    expect(t.cancel).toHaveBeenCalled();
    expect(t.spoken.some((x) => x.includes(NEXT_TASK_PROMPT))).toBe(false);
    expect(t.listen).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(t.requests).toHaveLength(2));
    expect(t.requests[1]).toContain('cherche des bottes'); // tâche remplacée = contexte de la nouvelle
  });

  it('« silence » pendant la lecture du résultat : pas de fenêtre micro', async () => {
    const t = setup({ holdSpeech: (x) => x.endsWith(NEXT_TASK_PROMPT) });
    await t.runner.start('cherche des bottes');
    await vi.waitFor(() => expect(t.spoken.at(-1)).toBe(`Fini. ${NEXT_TASK_PROMPT}`));
    await t.runner.silence();
    await new Promise((r) => setTimeout(r, 0));
    expect(t.listen).not.toHaveBeenCalled();
  });

  it('réglage désactivé : ne rouvre pas le micro, ni après done ni après stop', async () => {
    const t = setup({ settings: { autoListenAfterTask: false } });
    await t.runner.start('cherche des bottes');
    await t.ended();
    await vi.waitFor(() => expect(t.spoken).toEqual(['Fini.']));

    const s = setup({ settings: { autoListenAfterTask: false }, blockLlm: true });
    await s.runner.start('cherche des bottes');
    await vi.waitFor(() => expect(s.requests).toHaveLength(1));
    await s.runner.stop();
    expect(s.spoken.at(-1)).toBe('Tâche arrêtée à votre demande.');
    expect(t.listen).not.toHaveBeenCalled();
    expect(s.listen).not.toHaveBeenCalled();
  });
});

describe('AgentRunner — remise à zéro', () => {
  it('abandonne la tâche sans rien annoncer, efface l’historique et repart sans contexte', async () => {
    const t = setup({ blockLlm: true });
    await t.runner.start('cherche des bottes');
    await vi.waitFor(() => expect(t.requests).toHaveLength(1));
    const spokenBefore = t.spoken.length;
    await t.runner.reset();
    expect(t.runner.view()).toBeNull();
    expect(t.cancel).toHaveBeenCalled();
    expect(t.history.clear).toHaveBeenCalledWith('u');
    expect(t.events.at(-1)).toEqual({ type: 'session', session: null });
    await new Promise((r) => setTimeout(r, 0));
    expect(t.spoken).toHaveLength(spokenBefore);
    expect(t.listen).not.toHaveBeenCalled();

    await t.runner.start('autre chose');
    expect(t.runner.view()?.previousTasks).toEqual([]);
  });
});

describe('AgentRunner — question', () => {
  it('ouvre le micro après la question, même en silence', async () => {
    const t = setup({ decisions: [{ type: 'ask_user', question: 'Quelle taille ?' }] });
    t.runner['deps'].executor = {
      execute: async (a, ctx) => (a.type === 'ask_user' ? ok(await ctx.user.ask('ask', 'Quelle taille ?', ctx.signal)) : ok('ok')),
    };
    await t.runner.start('cherche des bottes');
    await t.runner.silence();
    await vi.waitFor(() => expect(t.listen).toHaveBeenCalledWith('question'));
    expect(t.spoken).toContain('Quelle taille ?');
    expect(t.runner.reply('42')).toBe(true);
    await t.ended();
  });
});

describe('AgentRunner — silence', () => {
  it('coupe les annonces d’étapes sans arrêter la tâche, mais lit encore le résultat', async () => {
    const t = setup({
      decisions: [
        { type: 'scroll', direction: 'down' },
        { type: 'scroll', direction: 'up' },
        { type: 'done', summary: 'Fini.' },
      ],
    });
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
    // Les détails d'étape ne montrent que ce qui a vraiment été prononcé (rien pendant le silence, le résultat à la fin).
    expect(t.runner.view()!.steps.map((s) => s.spoken)).toEqual([['étape 0'], [], [`Fini. ${NEXT_TASK_PROMPT}`]]);
    expect(t.requests[0]).not.toContain('# Mode silence');
    expect(t.requests[2]).toContain('# Mode silence'); // le LLM sait qu'il ne doit parler que si c'est important
  });
});

describe('AgentRunner — contexte de conversation', () => {
  it('la tâche suivante reçoit la tâche précédente et ses notes', async () => {
    const t = setup({
      decisions: [
        { type: 'save_note', content: 'Aigle : 89 €' },
        { type: 'done', summary: 'Bottes Aigle à 89 €.' },
      ],
    });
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
      id: 'old',
      userId: 'u',
      goal: 'cherche des bottes',
      status: 'done',
      summary: 'Trouvées.',
      startedAt: 0,
      endedAt,
      activeTabId: 1,
      windowId: 1,
      steps: [],
      notes: ['n'],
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
    const t = setup({
      decisions: [
        { type: 'scroll', direction: 'down' },
        { type: 'done', summary: 'Fini.' },
      ],
    });
    const decide = t.runner['deps'].createLlm;
    t.runner['deps'].createLlm = (s, w) => {
      const llm = decide(s, w);
      return {
        id: 'fake',
        decide: async (req, signal) => (req.stepIndex === 0 && (waiting = true) && (await gate), llm.decide(req, signal)),
      };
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

  it('consigne dictée pendant la pause : ajoutée à la tâche, qui reprend', async () => {
    const t = setup({
      decisions: [
        { type: 'scroll', direction: 'down' },
        { type: 'done', summary: 'Fini.' },
      ],
    });
    expect((await t.runner.instruct('plutôt la rouge')).success).toBe(false); // rien en pause
    await t.runner.start('cherche');
    await t.runner.pause();
    await vi.waitFor(() => expect(t.runner.view()!.status).toBe('paused'));
    expect((await t.runner.instruct('plutôt la version rouge')).message).toBe('Bien noté, je reprends.');
    await t.ended();
    expect(t.runner.view()!.status).toBe('done');
    expect(t.requests.at(-1)).toContain("# Consignes de l'utilisateur");
    expect(t.requests.at(-1)).toContain('1. plutôt la version rouge');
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
