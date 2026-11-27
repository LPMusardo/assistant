import type { AgentSession } from '@/features/agent/agent-state';
import type { DomGateway } from '@/features/dom/dom-gateway';
import type { TabService } from '@/features/tabs/tab.service';
import type { SpeechPort } from '@/features/speech/speech-output';
import type { TriggerSource } from '@/features/triggers/trigger';
import type { Settings } from '@/shared/config';
import type { ActionOutcome } from '@/shared/result';
import type { AgentAction } from './action.schema';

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
  pause(): Promise<ActionOutcome>;
  resume(): Promise<ActionOutcome>;
  /** false si aucune question n'attend de réponse. */
  reply(text: string): boolean;
  silence(): Promise<void>;
  /** Ajoute à l'historique de la tâche une action faite par l'utilisateur (le LLM la verra à la reprise). */
  recordManualStep(action: AgentAction, outcome: ActionOutcome, source: TriggerSource): Promise<void>;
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
  ui: { startDictation(): void };
}
