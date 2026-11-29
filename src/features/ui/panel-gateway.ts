import { browser } from 'wxt/browser';
import type { ListenReason, PanelPort } from '@/features/actions/action-context';
import type { AgentEvent, AgentSession } from '@/features/agent/agent-state';
import { AGENT_PORT_NAME, type PortMessage } from '@/shared/messaging/protocol';

type PanelCommand = Extract<PortMessage, { kind: 'command' }>['command'];

/** Ce dont la passerelle a besoin d'un runtime.Port (permet de la tester sans navigateur). */
export interface PanelConnection {
  readonly name: string;
  postMessage(message: PortMessage): void;
  onDisconnect: { addListener(callback: () => void): void };
}

/**
 * Côté background du lien avec le(s) side panel(s) (l'autre bout : hooks/useAgentConnection.ts).
 * Ports long-lived : poussent les AgentEvent et les commandes. Un port ouvert ne garde pas le SW éveillé ; s'il est tué,
 * le panneau se reconnecte (ce qui le relance) et attach() le resynchronise.
 */
export class PanelGateway implements PanelPort {
  private readonly ports = new Set<PanelConnection>();
  private pendingCommand: PanelCommand | null = null;

  constructor(private readonly currentSession: () => AgentSession | null) {}

  /** À appeler de façon synchrone au démarrage du service worker (MV3). */
  start(): void {
    browser.runtime.onConnect.addListener((port) => this.attach(port));
  }

  /** Nouveau panneau : on le resynchronise (session en cours, commande restée en attente). */
  attach(port: PanelConnection): void {
    if (port.name !== AGENT_PORT_NAME) return;
    this.ports.add(port);
    port.onDisconnect.addListener(() => this.ports.delete(port));
    const session = this.currentSession();
    if (session) port.postMessage({ kind: 'event', event: { type: 'session', session } });
    if (this.pendingCommand) {
      port.postMessage({ kind: 'command', command: this.pendingCommand });
      this.pendingCommand = null;
    }
  }

  get connected(): boolean {
    return this.ports.size > 0;
  }

  emit(event: AgentEvent): void {
    this.broadcast({ kind: 'event', event });
  }

  /**
   * Le micro vit dans le panneau : chemin unique pour l'ouvrir (dictée + bip). Panneau fermé : une demande
   * explicite ou une question attend qu'il se connecte ; une fenêtre de follow-up périmée est abandonnée.
   */
  listen(reason: ListenReason): void {
    if (this.connected) this.broadcast({ kind: 'command', command: 'start-listening' });
    else if (reason !== 'follow-up') this.pendingCommand = 'start-listening';
  }

  private broadcast(message: PortMessage) {
    this.ports.forEach((p) => p.postMessage(message));
  }
}
