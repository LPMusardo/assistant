import type { AgentDecision } from '@/features/actions/action.schema';
import type { ActionOutcome } from '@/shared/result';
import type { TriggerSource } from '@/features/triggers/trigger';

export type AgentStatus =
  | 'idle'
  | 'running'
  /** En pause entre deux étapes : l'utilisateur peut naviguer lui-même, puis « reprends ». */
  | 'paused'
  | 'awaiting_user'
  | 'done'
  | 'failed'
  | 'stopped';

export interface AgentStep {
  index: number;
  at: number;
  tabId: number | null;
  url: string;
  decision: AgentDecision;
  outcome: ActionOutcome;
  /** Qui a déclenché l'action (absent = LLM, pour l'historique existant). */
  source?: TriggerSource;
}

export interface AgentSession {
  id: string;
  userId: string;
  goal: string;
  status: AgentStatus;
  startedAt: number;
  endedAt?: number;
  /** Onglet sur lequel l'agent agit actuellement. */
  activeTabId: number | null;
  windowId: number | null;
  steps: AgentStep[];
  /** Mémoire inter-onglets (comparaisons de prix, specs…). */
  notes: string[];
  summary?: string;
  /** Tâches précédentes de la même conversation (les plus anciennes d'abord), pour les demandes de suite. */
  previousTasks?: PreviousTask[];
  /** Question en attente de réponse vocale. */
  pendingQuestion?: { kind: 'ask' | 'confirm'; text: string };
}

export interface PreviousTask {
  goal: string;
  status: AgentStatus;
  summary?: string;
}

/** Vue envoyée au panel (pas besoin de tout le détail). */
export type AgentView = { session: AgentSession | null };

export type AgentEvent =
  | { type: 'session'; session: AgentSession }
  | { type: 'speak'; text: string }
  /** Message affiché sans être lu (retour d'une commande silencieuse). */
  | { type: 'notice'; text: string }
  /** La question a fini d'être lue : le panel peut ouvrir le micro sans capter la synthèse. */
  | { type: 'listen' }
  | { type: 'error'; message: string }
  /** Appel au LLM : en cours, ou en pause à cause du throttling (waitMs = durée de la pause). */
  | { type: 'llm'; state: 'idle' | 'thinking' | 'throttled'; waitMs?: number };

/** Une tâche est en cours (même en pause ou en attente d'une réponse). */
export const isActive = (s: AgentStatus) => s === 'running' || s === 'paused' || s === 'awaiting_user';
