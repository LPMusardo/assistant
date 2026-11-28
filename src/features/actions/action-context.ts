import type { AgentEvent, AgentSession } from '@/features/agent/agent-state';
import type { DomGateway } from '@/features/dom/dom-gateway';
import type { TabService } from '@/features/tabs/tab.service';
import type { SpeechPort } from '@/features/speech/speech-output';
import type { HumanSource, TriggerSource } from '@/features/triggers/trigger';
import type { Settings } from '@/shared/config';
import type { ActionOutcome } from '@/shared/result';
import type { AgentAction } from './action.schema';

/**
 * Pourquoi le micro s'ouvre (dictée + bip) :
 * - user : demandé explicitement (« assistant », Alt+Maj+V, bouton) ;
 * - question : l'assistant attend une réponse (ask_user / confirm), même en silence ;
 * - follow-up : fin de tâche (done, échec, stop) — optionnelle, annulée par « silence ».
 */
export type ListenReason = 'user' | 'question' | 'follow-up';

/** Lien du background vers le(s) side panel(s). Implémenté par PanelGateway. */
export interface PanelPort {
  /** Événement poussé au panneau (session, état LLM, texte affiché…). */
  emit(event: AgentEvent): void;
  /** Ouverture du micro dans le panneau : chemin unique pour tous les déclencheurs. */
  listen(reason: ListenReason): void;
}

/** Canal vers l'utilisateur pendant une tâche (voix + panel). */
export interface UserChannel {
  say(text: string): Promise<void>;
  /** Pose une question et attend la réponse (vocale ou tapée). Rejette si la tâche est stoppée. */
  ask(kind: 'ask' | 'confirm', text: string, signal: AbortSignal): Promise<string>;
}

/** Pilotage de l'agent, utilisé par les actions de contrôle (stop, pause…). Implémenté par AgentRunner. */
export interface AgentControl {
  view(): AgentSession | null;
  start(goal: string): Promise<string>;
  stop(): Promise<void>;
  /** Remise à zéro : abandonne la tâche en cours sans rien annoncer, efface son checkpoint et tout l'historique. */
  reset(): Promise<void>;
  pause(): Promise<ActionOutcome>;
  resume(): Promise<ActionOutcome>;
  /** false si aucune question n'attend de réponse. */
  reply(text: string): boolean;
  silence(): Promise<void>;
  /** Consigne dictée pendant une pause : ajoutée à la tâche, qui reprend. */
  instruct(text: string): Promise<ActionOutcome>;
  /** Ajoute à l'historique de la tâche une action faite par l'utilisateur (le LLM la verra à la reprise). */
  recordManualStep(action: AgentAction, outcome: ActionOutcome, source: HumanSource): Promise<void>;
}

export interface ActionContext {
  /** Tâche en cours, ou session éphémère (onglet actif) pour une action manuelle hors tâche. Mutable. */
  session: AgentSession;
  dom: DomGateway;
  tabs: TabService;
  speech: SpeechPort;
  user: UserChannel;
  agent: AgentControl;
  settings: Settings;
  signal: AbortSignal;
  source: TriggerSource;
  /** Les actions ne font qu'ouvrir le micro : elles n'émettent pas d'événements arbitraires. */
  ui: Pick<PanelPort, 'listen'>;
}
