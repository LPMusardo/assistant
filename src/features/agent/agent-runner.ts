import { DecisionParseError, type AgentAction, type AgentDecision } from '@/features/actions/action.schema';
import type { ActionExecutor } from '@/features/actions/action-dispatcher';
import type { ActionContext, AgentControl, ListenReason, PanelPort, UserChannel } from '@/features/actions/action-context';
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
import { isActive, type AgentSession, type AgentStatus, type AgentStep, type PreviousTask } from './agent-state';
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
  /** Événements vers le panneau et ouverture du micro (dictée + bip). */
  panel: PanelPort;
}

/** Une tâche terminée depuis moins longtemps que ça fait partie de la même conversation. */
export const CONVERSATION_WINDOW_MS = 30 * 60_000;
/** Nombre max de tâches précédentes données au LLM comme contexte. */
export const MAX_PREVIOUS_TASKS = 3;
export const NEXT_TASK_PROMPT = 'Que voulez-vous faire maintenant ?';
export const PAUSED_PROMPT = 'Tâche en pause. Vous pouvez naviguer vous-même ; dites « reprends » pour continuer.';

/** État d'une tâche partagé par ses étapes (créé par loop()). */
interface TaskRun {
  session: AgentSession;
  settings: Settings;
  llm: LlmProvider;
  signal: AbortSignal;
  /** Textes réellement prononcés pendant l'étape en cours (affichés dans les détails de l'étape). */
  spoken: string[];
}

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
  /** Incrémenté à chaque « silence » : une fenêtre de follow-up demandée avant est annulée. */
  private silenceEpoch = 0;

  constructor(private readonly deps: AgentDeps) {}

  view(): AgentSession | null {
    return this.session;
  }

  async start(goal: string): Promise<string> {
    if (this.session && isActive(this.session.status)) {
      // Remplacée (ex. « Relancer » dans l'historique) : pas de « Que voulez-vous faire maintenant ? », on enchaîne.
      this.interruptLoop();
      await this.finish('stopped', 'Remplacée par une nouvelle tâche.', { announce: false });
    }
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
    this.interruptLoop();
    await this.finish('stopped', 'Tâche arrêtée à votre demande.');
  }

  async reset(): Promise<void> {
    this.interruptLoop();
    // Plus de session : la boucle interrompue ne persiste ni ne finalise plus rien (persist/finish sont sans effet).
    this.session = null;
    this.muted = false;
    this.pauseRequested = false;
    this.silenceEpoch++; // annule une fenêtre de follow-up en attente
    this.deps.speech.cancel();
    const userId = await this.deps.getUserId();
    await Promise.all([sessionStore.clear(), this.deps.history.clear(userId)]);
    this.deps.panel.emit({ type: 'session', session: null });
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
    this.silenceEpoch++;
    this.deps.speech.cancel();
  }

  async instruct(text: string): Promise<ActionOutcome> {
    const s = this.session;
    if (!s || s.status !== 'paused') return fail('Aucune tâche en pause.');
    (s.instructions ??= []).push({ at: Date.now(), text });
    const resumed = await this.resume();
    return resumed.success ? ok('Bien noté, je reprends.') : resumed;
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
    await this.appendStep(s, { url: tab?.url ?? '', decision: { thought: '', action }, outcome, source });
  }

  private async loop(): Promise<void> {
    const session = this.session!;
    const abort = (this.abort = new AbortController());
    const settings = await this.deps.getSettings();
    const llm = this.deps.createLlm(settings, (ms) => (ms > 0 ? this.emitLlm('throttled', ms) : this.emitLlm('thinking')));
    const run: TaskRun = { session, settings, llm, signal: abort.signal, spoken: [] };

    let lastError: string | undefined;
    try {
      while (!abort.signal.aborted) {
        await this.pauseGate(session, abort.signal, () => this.say(run, PAUSED_PROMPT, true));

        if (session.steps.length >= settings.maxSteps) {
          return await this.finish('failed', `J'ai atteint la limite de ${settings.maxSteps} étapes sans terminer.`);
        }
        if (detectLoop(session.steps, 5)) {
          return await this.finish('failed', 'Je tourne en rond sur cette page, je préfère m’arrêter.');
        }

        let next: { decision: AgentDecision; url: string };
        try {
          next = await this.decideNext(run, lastError);
          lastError = undefined;
        } catch (e) {
          if (abort.signal.aborted) throw new StoppedError();
          if (e instanceof DecisionParseError && !lastError) {
            lastError = e.message; // un seul retry avec le message d'erreur
            continue;
          }
          return await this.finish('failed', `Le service d'intelligence artificielle ne répond pas correctement : ${errorMessage(e)}`);
        }

        const { decision, url } = next;
        const { action } = decision;
        run.spoken = [];
        if (decision.speak && action.type !== 'done' && action.type !== 'fail') void this.say(run, decision.speak);

        const outcome = await this.deps.executor.execute(action, this.actionContext(run));
        if (abort.signal.aborted) throw new StoppedError();
        await this.appendStep(session, { url, decision, outcome, source: 'llm', spoken: run.spoken });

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

  /** Observe la page de l'onglet de travail et demande au LLM l'action suivante (lève DecisionParseError si invalide). */
  private async decideNext(run: TaskRun, lastError: string | undefined): Promise<{ decision: AgentDecision; url: string }> {
    const { session, settings } = run;
    await this.ensureActiveTab(session);
    const snapshot = limitSnapshot(await this.snapshot(session), settings.llmMaxPageChars);
    const tabs = await this.deps.tabs.list(session.windowId);
    const warning = [
      detectLoop(session.steps) &&
        'Tu as répété la même action 3 fois sans effet. Change de stratégie (autre élément, scroll, autre page) ou demande à l’utilisateur.',
      lastError && `Ta réponse précédente était invalide : ${lastError}. Réponds uniquement avec le JSON demandé.`,
    ]
      .filter(Boolean)
      .join('\n');

    this.emitLlm('thinking');
    try {
      const decision = await run.llm.decide(
        {
          userId: session.userId,
          sessionId: session.id,
          stepIndex: session.steps.length,
          goal: session.goal,
          language: settings.language,
          observation: renderObservation({
            session,
            snapshot,
            tabs,
            maxSteps: settings.maxSteps,
            warning: warning || undefined,
            silenced: this.isSilenced(run),
          }),
        },
        run.signal,
      );
      return { decision, url: snapshot.url };
    } finally {
      this.emitLlm('idle');
    }
  }

  private async appendStep(session: AgentSession, step: Omit<AgentStep, 'index' | 'at' | 'tabId'>) {
    session.steps.push({ index: session.steps.length + 1, at: Date.now(), tabId: session.activeTabId, ...step });
    await this.persist();
  }

  private emitLlm(state: 'idle' | 'thinking' | 'throttled', waitMs?: number) {
    this.deps.panel.emit({ type: 'llm', state, waitMs });
  }

  private isSilenced(run: TaskRun) {
    return this.muted || run.settings.quietMode;
  }

  /** Annonce d'étape : affichée, et lue sauf en silence (force = lue quand même : pause, message du LLM). */
  private say(run: TaskRun, text: string, force = false): Promise<void> {
    // En silence, seulement affichée ; sinon SpeechOutput l'affiche en la prononçant.
    if (!force && this.isSilenced(run)) {
      this.deps.panel.emit({ type: 'speak', text });
      return Promise.resolve();
    }
    run.spoken.push(text);
    return this.deps.speech.speak(text);
  }

  /** Contexte des actions demandées par le LLM. */
  private actionContext(run: TaskRun): ActionContext {
    const user: UserChannel = {
      say: (text) => this.say(run, text, true),
      ask: (kind, text, signal) => {
        if (signal.aborted) return Promise.reject(new StoppedError());
        run.session.status = 'awaiting_user';
        run.session.pendingQuestion = { kind, text };
        run.spoken.push(text);
        void this.persist();
        void this.speakThenListen(run.session, text, 'question');
        return new Promise<string>((resolve, reject) => (this.pendingReply = { resolve, reject }));
      },
    };
    const { dom, tabs, speech, panel } = this.deps;
    return {
      session: run.session,
      dom,
      tabs,
      speech,
      user,
      agent: this,
      settings: run.settings,
      signal: run.signal,
      source: 'llm',
      ui: panel,
    };
  }

  /** Interrompt la boucle en cours : appel LLM / action annulés, question en attente rejetée. */
  private interruptLoop() {
    this.abort?.abort();
    this.pendingReply?.reject(new StoppedError());
    this.pendingReply = null;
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

  private async finish(status: Extract<AgentStatus, 'done' | 'failed' | 'stopped'>, summary: string, { announce = true } = {}) {
    const session = this.session;
    if (!session || !isActive(session.status)) return;
    session.status = status;
    session.summary = summary;
    session.endedAt = Date.now();
    session.pendingQuestion = undefined;
    this.pauseRequested = false;
    if (!announce) {
      this.deps.speech.cancel();
      await this.persist();
      await sessionStore.clear();
      return;
    }

    const settings = await this.deps.getSettings();
    // Fin de tâche (réussie, échouée ou arrêtée) : on rend la main pour la suite (fenêtre de follow-up).
    const handBack = settings.autoListenAfterTask;
    const spoken = handBack ? `${summary} ${NEXT_TASK_PROMPT}` : summary;
    // Le résumé prononcé appartient à l'étape done/fail qui a terminé la tâche.
    const last = session.steps.at(-1);
    if (last?.spoken && (last.decision.action.type === 'done' || last.decision.action.type === 'fail')) last.spoken.push(spoken);
    await this.persist();
    await sessionStore.clear();
    // Un stop interrompt ce qui était en train d'être dit.
    if (status === 'stopped') this.deps.speech.cancel();
    const enqueue = status !== 'stopped';
    if (handBack) await this.speakThenListen(session, spoken, 'follow-up', { enqueue });
    else await this.deps.speech.speak(spoken, { enqueue });
  }

  /**
   * Parle, puis ouvre le micro une fois la voix finie (pour ne pas se capter soi-même), si c'est encore pertinent :
   * même session ; question toujours en attente ; pour un follow-up, pas de « silence » demandé entre-temps.
   */
  private async speakThenListen(session: AgentSession, text: string, reason: ListenReason, { enqueue = true } = {}) {
    const epoch = this.silenceEpoch;
    await this.deps.speech.speak(text, { enqueue });
    if (this.session !== session) return;
    if (reason === 'question' && session.status !== 'awaiting_user') return;
    if (reason === 'follow-up' && epoch !== this.silenceEpoch) return;
    this.deps.panel.listen(reason);
  }

  private async persist() {
    const s = this.session;
    if (!s) return;
    this.deps.panel.emit({ type: 'session', session: s });
    await Promise.all([
      isActive(s.status) ? sessionStore.save(s) : Promise.resolve(),
      this.deps.history.save(s).catch((e) => logger.warn('Historique non sauvegardé', e)),
    ]);
  }
}
