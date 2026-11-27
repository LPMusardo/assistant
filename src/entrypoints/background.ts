import { browser, type Browser } from 'wxt/browser';
import { AgentRunner } from '@/features/agent/agent-runner';
import type { AgentEvent } from '@/features/agent/agent-state';
import type { UiChannel } from '@/features/actions/action-context';
import { ActionDispatcher } from '@/features/actions/action-dispatcher';
import { DomGateway } from '@/features/dom/dom-gateway';
import { limitSnapshot } from '@/features/dom/snapshot-limit';
import { TabService } from '@/features/tabs/tab.service';
import { createLlmProvider } from '@/features/llm/llm-factory';
import { SpeechOutput } from '@/features/speech/speech-output';
import { createSynthesizer } from '@/features/speech/synthesis/synthesizer-factory';
import { getHistoryRepository } from '@/features/session/history/history-factory';
import { getOrCreateUserId } from '@/features/session/user-id';
import { findCommandByGlobalName, getCommand } from '@/features/triggers/commands';
import { routeUtterance } from '@/features/triggers/voice/utterance-router';
import { getSettings } from '@/shared/config';
import { logger } from '@/shared/logger';
import { AGENT_PORT_NAME, agentMessaging, type PortMessage } from '@/shared/messaging/protocol';

export default defineBackground(() => {
  // --- Ports vers le(s) side panel(s) : événements + keep-alive du service worker ---
  const ports = new Set<Browser.runtime.Port>();
  let pendingCommand: Extract<PortMessage, { kind: 'command' }>['command'] | null = null;

  const broadcast = (msg: PortMessage) => ports.forEach((p) => p.postMessage(msg));
  const emit = (event: AgentEvent) => broadcast({ kind: 'event', event });

  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== AGENT_PORT_NAME) return;
    ports.add(port);
    port.onDisconnect.addListener(() => ports.delete(port));
    const current = runner.view();
    if (current) port.postMessage({ kind: 'event', event: { type: 'session', session: current } } satisfies PortMessage);
    if (pendingCommand) {
      port.postMessage({ kind: 'command', command: pendingCommand } satisfies PortMessage);
      pendingCommand = null;
    }
  });

  /**
   * Le micro vit dans le panneau : chemin unique pour l'ouvrir (dictée + bip). Panneau fermé : une demande
   * explicite ou une question attend qu'il se connecte ; une fenêtre de follow-up périmée est abandonnée.
   */
  const ui: UiChannel = {
    listen(reason) {
      if (ports.size > 0) broadcast({ kind: 'command', command: 'start-listening' });
      else if (reason !== 'follow-up') pendingCommand = 'start-listening';
    },
  };

  // --- Composition root : c'est ici qu'on choisit les stratégies et qu'on branche les déclencheurs ---
  const tabs = new TabService();
  const dom = new DomGateway();
  const speech = new SpeechOutput(getSettings, createSynthesizer);
  const dispatcher = new ActionDispatcher({ dom, tabs, speech, getSettings, emit, ui });
  const runner = new AgentRunner({
    dom,
    tabs,
    executor: dispatcher,
    history: getHistoryRepository(),
    speech,
    getSettings,
    createLlm: createLlmProvider,
    getUserId: getOrCreateUserId,
    emit,
    ui,
  });
  dispatcher.attachAgent(runner);

  // --- Déclencheur « panneau » : boutons et raccourcis locaux ---
  agentMessaging.onMessage('dispatchAction', ({ data }) => dispatcher.dispatch(data));

  // --- Déclencheur « voix » : transcriptions du panneau, reconnues localement (aucun appel n8n) ---
  /** Segments déjà traités sur une transcription partielle : on ignore leur version finale. */
  const handledUtterances = new Set<string>();
  agentMessaging.onMessage('utterance', async ({ data }) => {
    if (handledUtterances.has(data.id)) return;
    const settings = await getSettings();
    const route = routeUtterance(
      data,
      { status: runner.view()?.status ?? 'idle', isEcho: (text) => speech.isEcho(text), assistantSpeaking: speech.speakingNow },
      settings.triggers,
    );
    logger.debug('utterance', data, route);
    if (route.kind === 'busy') return dispatcher.announce('Une tâche est en cours. Dites « pause » ou « stop ».', { interrupt: true });
    if (route.kind !== 'dispatch') return;
    if (!data.isFinal) {
      handledUtterances.add(data.id);
      if (handledUtterances.size > 200) handledUtterances.delete(handledUtterances.values().next().value!);
    }
    await dispatcher.dispatch(route.request);
  });

  // --- Déclencheur « clavier global » : commands du manifest (générées depuis le catalogue) ---
  browser.commands.onCommand.addListener((name, tab) => {
    const id = findCommandByGlobalName(name);
    if (!id) return;
    const command = getCommand(id);
    // Ouvrir le panneau doit se faire tout de suite (geste utilisateur), avant tout await.
    if (command.opensPanel && ports.size === 0 && tab?.windowId != null) void browser.sidePanel.open({ windowId: tab.windowId });
    void dispatcher.dispatch({ type: command.request.type, args: command.request.args, source: 'keyboard' });
  });

  agentMessaging.onMessage('getAgentView', () => ({ session: runner.view() }));
  agentMessaging.onMessage('debugSnapshot', async () => {
    const active = await tabs.getActive();
    if (!active) throw new Error('Aucun onglet actif');
    // Même troncature que la boucle : le debug montre exactement ce que reçoit le LLM.
    return limitSnapshot(await dom.snapshot(active.tabId), (await getSettings()).llmMaxPageChars);
  });

  // --- Installation / démarrage ---
  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    await getOrCreateUserId();
    if (reason === 'install') await browser.tabs.create({ url: browser.runtime.getURL('/onboarding.html') });
  });
  void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  void runner.restoreCheckpoint();
});
