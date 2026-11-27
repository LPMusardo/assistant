import { DecisionParseError, type AgentAction, type AgentDecision } from '@/features/actions/action.schema';
import type { ActionExecutor } from '@/features/actions/action-dispatcher';
import type { ActionContext, AgentControl, UserChannel } from '@/features/actions/action-context';
import { getAction } from '@/features/actions/action-registry';
import type { DomGateway } from '@/features/dom/dom-gateway';
import type { PageSnapshot } from '@/features/dom/page-driver';
import { limitSnapshot } from '@/features/dom/snapshot-limit';
import type { TabService } from '@/features/tabs/tab.service';
import type { LlmProvider } from '@/features/llm/llm.service';
import type { SpeechPort } from '@/features/speech/speech-output';
import type { HistoryRepository } from '@/features/session/history/history.repository';
import { sessionStore } from '@/features/session/session.store';
import type { TriggerSource } from '@/features/triggers/trigger';
import type { Settings } from '@/shared/config';
import { errorMessage, fail, ok, type ActionOutcome } from '@/shared/result';
import { logger } from '@/shared/logger';
import { isActive, type AgentEvent, type AgentSession, type AgentStatus, type PreviousTask } from './agent-state';
import { detectLoop, renderObservation } from './observation';

export interface AgentDeps {
  dom: DomGateway;
  tabs: TabService;
  executor: ActionExecutor;
  history: HistoryRepository;
  speech: SpeechPort;
  getSettings(): Promise<Settings>;
  createLlm(settings: Settings, onWait?: (ms: number) => void): LlmProvider;
  getUserId(): Promise<string>;
  emit(event: AgentEvent): void;
}

/** Une tâche terminée depuis moins longtemps que ça fait partie de la même conversation. */
export const CONVERSATION_WINDOW_MS = 30 * 60_000;
/** Nombre max de tâches précédentes données au LLM comme contexte. */
export const MAX_PREVIOUS_TASKS = 3;
export const NEXT_TASK_PROMPT = 'Que voulez-vous faire maintenant ?';
export const PAUSED_PROMPT = 'Tâche en pause. Vous pouvez naviguer vous-même ; dites « reprends » pour continuer.';

class StoppedError extends Error {
  constructor() {
    super('Tâche arrêtée');
  }
}

/**
 * Boucle agentique (tourne dans le service worker) :
 * [pause ?] → snapshot → LLM → validation → exécution (dispatcher) → checkpoint → attente stabilisation → …
 */
export class AgentRunner implements AgentControl {
  private session: AgentSession | null = null;
  private abort: AbortController | null = null;
  private pendingReply: { resolve(text: string): void; reject(e: Error): void } | null = null;
  /** « Silence » demandé : plus d'annonces d'étapes pour la tâche en cours (questions et résultat restent lus). */
  private muted = false;
  /** Pause demandée : prise en compte au début de l'étape suivante (l'étape en cours se termine). */
  private pauseRequested = false;
  private releasePause: (() => void) | null = null;

  constructor(private readonly deps: AgentDeps) {}

  view(): AgentSession | null {
    return this.session;
  }

  async start(goal: string): Promise<string> {
    if (this.session && isActive(this.session.status)) await this.stop();
    this.muted = false;
    this.pauseRequested = false;
    const active = await this.deps.tabs.getActive();
    const userId = await this.deps.getUserId();
    const context = await this.conversationContext(userId);
    this.session = {
      id: crypto.randomUUID(),
      userId,
      goal,
      status: 'running',
      startedAt: Date.now(),
      activeTabId: active?.tabId ?? null,
      windowId: active?.windowId ?? null,
      steps: [],
      // Les notes (prix, caractéristiques…) de la dernière tâche restent utiles pour une demande de suite.
      notes: context.notes,
      previousTasks: context.previousTasks,
    };
    await this.persist();
    void this.loop();
    return this.session.id;
  }

  /**
   * Contexte de la conversation en cours : tâches terminées récemment (les plus anciennes d'abord) et notes de la
   * dernière. La session en mémoire suffit d'habitude ; l'historique prend le relais si le service worker a été tué
   * entre deux tâches.
   */
  private async conversationContext(userId: string): Promise<{ previousTasks: PreviousTask[]; notes: string[] }> {
    const since = Date.now() - CONVERSATION_WINDOW_MS;
    const isRecent = (s: AgentSession) => !isActive(s.status) && (s.endedAt ?? 0) >= since;
    let last: AgentSession | undefined = this.session && isRecent(this.session) ? this.session : undefined;
    if (!last) {
      const history = await this.deps.history.list(userId, 1).catch(() => [] as AgentSession[]);
      last = history.find(isRecent);
    }
    if (!last) return { previousTasks: [], notes: [] };
    const { goal, status, summary } = last;
    return {
      previousTasks: [...(last.previousTasks ?? []), { goal, status, summary }].slice(-MAX_PREVIOUS_TASKS),
      notes: [...last.notes],
    };
  }

  /** Reprise après redémarrage du service worker (checkpoint chrome.storage.session). */
  async restoreCheckpoint(): Promise<void> {
    const saved = await sessionStore.load();
    if (!saved || !isActive(saved.status) || this.abort) return;
    logger.info('Reprise de la session', saved.id);
    // Une question en attente est reposée : la décision qui l'avait déclenchée sera re-demandée au LLM.
    // Une tâche en pause le reste : la boucle s'arrêtera tout de suite à la porte de pause.
    this.pauseRequested = saved.status === 'paused';
    this.session = { ...saved, status: 'running', pendingQuestion: undefined };
    await this.persist();
    void this.loop();
  }

  async stop(): Promise<void> {
    if (!this.session || !isActive(this.session.status)) return;
    this.abort?.abort();
    this.pendingReply?.reject(new StoppedError());
    this.pendingReply = null;
    await this.finish('stopped', 'Tâche arrêtée à votre demande.');
  }

  async pause(): Promise<ActionOutcome> {
    const s = this.session;
    if (!s || !isActive(s.status)) return fail('Aucune tâche en cours.');
    if (s.status === 'paused') return ok('La tâche est déjà en pause.');
    this.pauseRequested = true;
    return ok('Pause demandée : je m’arrête après l’étape en cours.');
  }

  async resume(): Promise<ActionOutcome> {
    const s = this.session;
    if (!s || !isActive(s.status)) return fail('Aucune tâche à reprendre.');
    if (s.status === 'paused') {
      this.pauseRequested = false;
      s.status = 'running';
      await this.persist();
      this.releasePause?.();
      return ok('Je reprends.');
    }
    if (this.pauseRequested) {
      this.pauseRequested = false;
      return ok('D’accord, je continue.');
    }
    return fail('La tâche n’est pas en pause.');
  }

  /** Coupe la synthèse en cours sans arrêter la tâche. */
  async silence(): Promise<void> {
    if (this.session && isActive(this.session.status)) this.muted = true;
    this.deps.speech.cancel();
  }

  reply(text: string): boolean {
    if (!this.pendingReply || !this.session) return false;
    this.session.pendingQuestion = undefined;
    this.session.status = 'running';
    const r = this.pendingReply;
    this.pendingReply = null;
    r.resolve(text);
    void this.persist();
    return true;
  }

  async recordManualStep(action: AgentAction, outcome: ActionOutcome, source: TriggerSource): Promise<void> {
    const s = this.session;
    if (!s || !isActive(s.status)) return;
    const tab = (await this.deps.tabs.list(s.windowId)).find((t) => t.id === s.activeTabId);
    s.steps.push({
      index: s.steps.length + 1,
      at: Date.now(),
      tabId: s.activeTabId,
      url: tab?.url ?? '',
      decision: { thought: '', action },
      outcome,
      source,
    });
    await this.persist();
  }

  private async loop(): Promise<void> {
    const session = this.session!;
    const abort = (this.abort = new AbortController());
    const settings = await this.deps.getSettings();
    const emitLlm = (state: 'idle' | 'thinking' | 'throttled', waitMs?: number) => this.deps.emit({ type: 'llm', state, waitMs });
    const llm = this.deps.createLlm(settings, (ms) => (ms > 0 ? emitLlm('throttled', ms) : emitLlm('thinking')));
    const say = (text: string, force = false) => {
      this.deps.emit({ type: 'speak', text });
      if (force || (!settings.quietMode && !this.muted)) return this.deps.speech.speak(text);
      return Promise.resolve();
    };
    const user: UserChannel = {
      say: (text) => say(text, true),
      ask: (kind, text, signal) => {
        if (signal.aborted) return Promise.reject(new StoppedError());
        session.status = 'awaiting_user';
        session.pendingQuestion = { kind, text };
        void this.persist();
        void say(text, true).then(() => !signal.aborted && this.deps.emit({ type: 'listen' }));
        return new Promise<string>((resolve, reject) => (this.pendingReply = { resolve, reject }));
      },
    };
    const ctx = (): ActionContext => ({
      session,
      dom: this.deps.dom,
      tabs: this.deps.tabs,
      speech: this.deps.speech,
      user,
      agent: this,
      settings,
      signal: abort.signal,
      source: 'llm',
      ui: { startDictation: () => this.deps.emit({ type: 'listen' }) },
    });

    let lastError: string | undefined;
    try {
      while (!abort.signal.aborted) {
        await this.pauseGate(session, abort.signal, () => say(PAUSED_PROMPT, true));

        if (session.steps.length >= settings.maxSteps) {
          return await this.finish('failed', `J'ai atteint la limite de ${settings.maxSteps} étapes sans terminer.`);
        }
        if (detectLoop(session.steps, 5)) {
          return await this.finish('failed', 'Je tourne en rond sur cette page, je préfère m’arrêter.');
        }

        await this.ensureActiveTab(session);
        const snapshot = limitSnapshot(await this.snapshot(session), settings.llmMaxPageChars);
        const tabs = await this.deps.tabs.list(session.windowId);
        const warning = [
          detectLoop(session.steps) && 'Tu as répété la même action 3 fois sans effet. Change de stratégie (autre élément, scroll, autre page) ou demande à l’utilisateur.',
          lastError && `Ta réponse précédente était invalide : ${lastError}. Réponds uniquement avec le JSON demandé.`,
        ]
          .filter(Boolean)
          .join('\n');

        let decision: AgentDecision;
        emitLlm('thinking');
        try {
          decision = await llm.decide(
            {
              userId: session.userId,
              sessionId: session.id,
              stepIndex: session.steps.length,
              goal: session.goal,
              language: settings.language,
              observation: renderObservation({ session, snapshot, tabs, maxSteps: settings.maxSteps, warning: warning || undefined }),
              context: { url: snapshot.url, title: snapshot.title, tabs, notes: session.notes, lastError },
            },
            abort.signal,
          );
          lastError = undefined;
          emitLlm('idle');
        } catch (e) {
          emitLlm('idle');
          if (abort.signal.aborted) throw new StoppedError();
          if (e instanceof DecisionParseError && !lastError) {
            lastError = e.message; // un seul retry avec le message d'erreur
            continue;
          }
          return await this.finish('failed', `Le service d'intelligence artificielle ne répond pas correctement : ${errorMessage(e)}`);
        }

        const { action } = decision;
        if (decision.speak && action.type !== 'done' && action.type !== 'fail') void say(decision.speak);

        const outcome = await this.deps.executor.execute(action, ctx());
        if (abort.signal.aborted) throw new StoppedError();

        session.steps.push({
          index: session.steps.length + 1,
          at: Date.now(),
          tabId: session.activeTabId,
          url: snapshot.url,
          decision,
          outcome,
          source: 'llm',
        });
        await this.persist();

        if (action.type === 'done') return await this.finish('done', action.summary);
        if (action.type === 'fail') return await this.finish('failed', action.reason);

        if (getAction(action.type)?.changesPage && session.activeTabId != null) {
          await this.deps.dom.waitForSettle(session.activeTabId);
        }
      }
    } catch (e) {
      if (e instanceof StoppedError || abort.signal.aborted) return; // stop() a déjà finalisé la session
      logger.error('Boucle agent', e);
      await this.finish('failed', `Erreur inattendue : ${errorMessage(e)}`);
    } finally {
      if (this.abort === abort) this.abort = null;
    }
  }

  /** Si une pause est demandée, s'arrête ici jusqu'à resume() (ou stop()). */
  private async pauseGate(session: AgentSession, signal: AbortSignal, announce: () => Promise<void>) {
    if (!this.pauseRequested) return;
    this.pauseRequested = false;
    session.status = 'paused';
    await this.persist();
    void announce();
    await new Promise<void>((resolve) => {
      this.releasePause = resolve;
      signal.addEventListener('abort', () => resolve(), { once: true });
    });
    this.releasePause = null;
    if (signal.aborted) throw new StoppedError();
  }

  private async snapshot(session: AgentSession): Promise<PageSnapshot> {
    if (session.activeTabId == null) {
      return { url: '', title: '', header: 'Aucun onglet actif. Utilise open_tab ou web_search.', content: '', footer: '' };
    }
    try {
      return await this.deps.dom.snapshot(session.activeTabId);
    } catch (e) {
      return { url: '', title: '', header: `Lecture de la page impossible : ${errorMessage(e)}`, content: '', footer: '' };
    }
  }

  /** Si l'onglet de travail a été fermé par l'utilisateur, se rabattre sur l'onglet actif. */
  private async ensureActiveTab(session: AgentSession) {
    const tabs = await this.deps.tabs.list(session.windowId);
    if (session.activeTabId != null && tabs.some((t) => t.id === session.activeTabId)) return;
    session.activeTabId = tabs.find((t) => t.active)?.id ?? null;
  }

  private async finish(status: Extract<AgentStatus, 'done' | 'failed' | 'stopped'>, summary: string) {
    const session = this.session;
    if (!session || !isActive(session.status)) return;
    session.status = status;
    session.summary = summary;
    session.endedAt = Date.now();
    session.pendingQuestion = undefined;
    this.pauseRequested = false;
    await this.persist();
    await sessionStore.clear();

    const settings = await this.deps.getSettings();
    // Après un « stop » volontaire on se tait ; sinon on rend la main à l'utilisateur pour la tâche suivante.
    const handBack = status !== 'stopped' && settings.autoListenAfterTask;
    const spoken = handBack ? `${summary} ${NEXT_TASK_PROMPT}` : summary;
    this.deps.emit({ type: 'speak', text: spoken });
    if (status === 'stopped') this.deps.speech.cancel();
    await this.deps.speech.speak(spoken, { enqueue: status !== 'stopped' });
    // Micro ouvert seulement une fois la voix finie (pour ne pas se capter soi-même), et si aucune autre tâche
    // n'a démarré entre-temps.
    if (handBack && this.session === session) this.deps.emit({ type: 'listen' });
  }

  private async persist() {
    const s = this.session;
    if (!s) return;
    this.deps.emit({ type: 'session', session: s });
    await Promise.all([
      isActive(s.status) ? sessionStore.save(s) : Promise.resolve(),
      this.deps.history.save(s).catch((e) => logger.warn('Historique non sauvegardé', e)),
    ]);
  }
}
