import { defineExtensionMessaging } from '@webext-core/messaging';
import type { DomCommand, PageSnapshot } from '@/features/dom/page-driver';
import type { ActionOutcome } from '@/shared/result';
import type { AgentEvent, AgentView } from '@/features/agent/agent-state';
import type { ActionRequest, Utterance } from '@/features/triggers/trigger';

/** background → content script (un onglet). */
interface DomProtocol {
  ping(): 'pong';
  getSnapshot(): PageSnapshot;
  runDom(cmd: DomCommand): ActionOutcome;
  waitForIdle(data: { quietMs: number; timeoutMs: number }): void;
}

/** side panel / options → background. */
interface AgentProtocol {
  /** Toute action déclenchée par un bouton ou un raccourci du panneau. */
  dispatchAction(request: ActionRequest): ActionOutcome;
  /** Phrase transcrite : le background décide (commande locale, réponse, nouvelle tâche, ou rien). */
  utterance(utterance: Utterance): void;
  getAgentView(): AgentView;
  debugSnapshot(): PageSnapshot;
}

export const domMessaging = defineExtensionMessaging<DomProtocol>();
export const agentMessaging = defineExtensionMessaging<AgentProtocol>();

/** Port long-lived background → panel : pousse les AgentEvent et les commandes. Ne garde pas le SW éveillé à lui seul (pas de heartbeat) ; le panneau se reconnecte s'il est tué. */
export const AGENT_PORT_NAME = 'agent-events';

/** Messages poussés du background vers le panel via le port.
 * Les port sont similaires aux messages classiques mais ont plus de fonctionnalités (longue durée, push, life cycle, etc). */
export type PortMessage = { kind: 'event'; event: AgentEvent } | { kind: 'command'; command: 'start-listening' };
