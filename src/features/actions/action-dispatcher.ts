import type { ActionContext, AgentControl, UiChannel } from './action-context';
import type { AgentAction } from './action.schema';
import { getAction } from './action-registry';
import type { AnyActionDefinition } from './define-action';
import { isActive, type AgentEvent, type AgentSession } from '@/features/agent/agent-state';
import type { DomGateway } from '@/features/dom/dom-gateway';
import type { TabService } from '@/features/tabs/tab.service';
import type { SpeechPort } from '@/features/speech/speech-output';
import type { ActionRequest } from '@/features/triggers/trigger';
import type { Settings } from '@/shared/config';
import { errorMessage, fail, type ActionOutcome } from '@/shared/result';

export interface DispatcherDeps {
  dom: DomGateway;
  tabs: TabService;
  speech: SpeechPort;
  getSettings(): Promise<Settings>;
  emit(event: AgentEvent): void;
  ui: UiChannel;
}

/** Ce que la boucle agent attend de l'exécuteur (permet de la tester sans le registre complet). */
export interface ActionExecutor {
  execute(action: { type: string }, ctx: ActionContext): Promise<ActionOutcome>;
}

export const BUSY_MESSAGE = 'Je suis en train d’agir. Dites « pause » d’abord, ou « stop » pour arrêter.';

/**
 * Point de passage unique de toutes les actions, quelle que soit leur source (LLM, voix, clavier, bouton) :
 * recherche dans le registre → validation → disponibilité → exécution → journalisation → retour vocal.
 */
export class ActionDispatcher implements ActionExecutor {
  private agent: AgentControl | null = null;

  constructor(private readonly deps: DispatcherDeps) {}

  /** Le runner dépend du dispatcher et inversement : branché après construction (composition root). */
  attachAgent(agent: AgentControl) {
    this.agent = agent;
  }

  /** Exécution dans un contexte déjà construit (boucle agent). */
  async execute(action: { type: string }, ctx: ActionContext): Promise<ActionOutcome> {
    const definition = getAction(action.type);
    if (!definition) return fail(`Action inconnue : ${action.type}`);
    try {
      return await definition.execute(action, ctx);
    } catch (e) {
      if (ctx.signal.aborted) throw e;
      return fail(`Erreur pendant ${action.type}: ${errorMessage(e)}`);
    }
  }

  /** Déclenchement par un humain (voix, clavier, bouton). */
  async dispatch(request: ActionRequest): Promise<ActionOutcome> {
    const agent = this.requireAgent();
    const definition = getAction(request.type);
    if (!definition) return fail(`Action inconnue : ${request.type}`);
    if (definition.availability === 'llm-only' && request.source !== 'llm') {
      return this.report(definition, request, fail('Cette action est réservée à l’assistant.'));
    }

    const parsed = definition.schema.safeParse({ ...request.args, type: request.type });
    if (!parsed.success) {
      return this.report(
        definition,
        request,
        fail(`Commande incomplète : ${parsed.error.issues.map((i: { message: string }) => i.message).join(', ')}`),
      );
    }

    const task = agent.view();
    const taskInProgress = task && isActive(task.status) ? task : null;
    if (definition.availability === 'manual-when-idle' && taskInProgress?.status === 'running') {
      return this.report(definition, request, fail(BUSY_MESSAGE), true);
    }

    const settings = await this.deps.getSettings();
    const session = taskInProgress ?? (await this.ephemeralSession());
    const ctx: ActionContext = {
      session,
      dom: this.deps.dom,
      tabs: this.deps.tabs,
      speech: this.deps.speech,
      agent,
      settings,
      source: request.source,
      signal: new AbortController().signal,
      ui: this.deps.ui,
      user: {
        say: (text) => this.announce(text),
        ask: () => Promise.reject(new Error('Pas de question possible en dehors d’une tâche.')),
      },
    };
    const outcome = await this.execute(parsed.data, ctx);

    // Une action de navigation faite à la main pendant une tâche (en pause, ou pendant une question) entre dans
    // l'historique : le LLM saura à la reprise que l'utilisateur a changé de page.
    if (taskInProgress && isBrowserAction(definition)) {
      await agent.recordManualStep(parsed.data as AgentAction, outcome, request.source);
    }
    return this.report(definition, request, outcome, false, parsed.data);
  }

  /** Affiche et prononce un message (retours de commandes, « tâche en cours »…). */
  async announce(text: string, options: { interrupt?: boolean } = {}): Promise<void> {
    this.deps.emit({ type: 'speak', text });
    if (options.interrupt) this.deps.speech.cancel();
    await this.deps.speech.speak(text, { enqueue: !options.interrupt });
  }

  private async report(definition: AnyActionDefinition, request: ActionRequest, outcome: ActionOutcome, force = false, action?: unknown) {
    if (request.source === 'llm') return outcome;
    const text = force ? outcome.message : feedbackText(definition, action ?? request, outcome);
    if (text) await this.announce(text, { interrupt: true });
    else this.deps.emit({ type: 'notice', text: outcome.message });
    return outcome;
  }

  private async ephemeralSession(): Promise<AgentSession> {
    const active = await this.deps.tabs.getActive();
    return {
      id: 'manual',
      userId: '',
      goal: '',
      status: 'idle',
      startedAt: Date.now(),
      activeTabId: active?.tabId ?? null,
      windowId: active?.windowId ?? null,
      steps: [],
      notes: [],
    };
  }

  private requireAgent(): AgentControl {
    if (!this.agent) throw new Error('ActionDispatcher : agent non branché (attachAgent)');
    return this.agent;
  }
}

const isBrowserAction = (d: AnyActionDefinition) => d.category === 'page' || d.category === 'navigation' || d.category === 'tabs';

function feedbackText(definition: AnyActionDefinition, action: unknown, outcome: ActionOutcome): string | undefined {
  const policy = definition.manualFeedback ?? 'failure-only';
  if (typeof policy === 'function') return policy(action, outcome);
  if (policy === 'outcome') return outcome.message;
  if (policy === 'failure-only') return outcome.success ? undefined : outcome.message;
  return undefined;
}
