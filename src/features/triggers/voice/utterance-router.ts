import type { Triggers } from '../commands';
import type { ActionRequest, Utterance } from '../trigger';
import type { AgentStatus } from '@/features/agent/agent-state';
import { matchCommand, type CommandMatch } from './voice-matcher';

export type UtteranceRoute =
  | { kind: 'dispatch'; request: ActionRequest; commandId?: string }
  | { kind: 'busy' }
  | { kind: 'ignore'; reason: 'echo' | 'speaking' | 'partial' | 'not-a-command' | 'empty' };

export interface RouteState {
  status: AgentStatus;
  /** Le texte fait-il partie de ce que l'assistant dit ou vient de dire ? */
  isEcho: (text: string) => boolean;
  /** L'assistant parle (ou vient de finir) : sans casque, le micro capte sa voix. */
  assistantSpeaking: boolean;
}

/**
 * Décide quoi faire d'une phrase entendue. Aucune dépendance au LLM : seules les commandes locales sont reconnues
 * en écoute permanente ; une tâche LLM ne démarre qu'en mode dictée (ou en réponse à une question).
 */
export function routeUtterance(utterance: Utterance, state: RouteState, triggers?: Partial<Triggers>): UtteranceRoute {
  const text = utterance.text.trim();
  if (!text) return { kind: 'ignore', reason: 'empty' };
  // Le micro capte la synthèse vocale : on ignore ce que l'assistant vient de dire.
  if (state.isEcho(text)) return { kind: 'ignore', reason: 'echo' };

  // Pendant que l'assistant parle, seules les interruptions passent (pas de réponse ni de tâche : ce serait
  // sa propre voix mal transcrite). La commande peut finir une transcription mêlée à sa voix, sauf si ces mots
  // sont justement ceux qu'il prononce.
  if (state.assistantSpeaking) {
    const interrupt = matchCommand(utterance, state.status, triggers, { bargeIn: true });
    if (!interrupt || (interrupt.tail && state.isEcho(interrupt.tail))) return { kind: 'ignore', reason: 'speaking' };
    return dispatchCommand(interrupt);
  }

  const match = matchCommand(utterance, state.status, triggers);
  if (match) return dispatchCommand(match);
  if (!utterance.isFinal) return { kind: 'ignore', reason: 'partial' };

  // Follow-up : une question de l'assistant attend une réponse, quel que soit le mode d'écoute.
  if (state.status === 'awaiting_user') return { kind: 'dispatch', request: { type: 'reply', args: { text }, source: 'voice' } };
  if (utterance.mode === 'command') return { kind: 'ignore', reason: 'not-a-command' };
  // En pause, une demande dictée est une consigne pour la tâche en cours, qui reprend avec.
  if (state.status === 'paused') return { kind: 'dispatch', request: { type: 'instruct_task', args: { text }, source: 'voice' } };
  if (state.status === 'running') return { kind: 'busy' };
  return { kind: 'dispatch', request: { type: 'start_task', args: { goal: text }, source: 'voice' } };
}

const dispatchCommand = (match: CommandMatch): UtteranceRoute => ({
  kind: 'dispatch',
  commandId: match.id,
  request: { type: match.command.request.type, args: match.args, source: 'voice' },
});
