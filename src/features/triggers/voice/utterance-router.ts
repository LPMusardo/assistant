import type { Triggers } from '../commands';
import type { ActionRequest, Utterance } from '../trigger';
import { matchCommand, type AgentStatusLike } from './voice-matcher';

export type UtteranceRoute =
  | { kind: 'dispatch'; request: ActionRequest; commandId?: string }
  | { kind: 'busy' }
  | { kind: 'ignore'; reason: 'echo' | 'partial' | 'not-a-command' | 'empty' };

/**
 * Décide quoi faire d'une phrase entendue. Aucune dépendance au LLM : seules les commandes locales sont reconnues
 * en écoute permanente ; une tâche LLM ne démarre qu'en mode dictée (ou en réponse à une question).
 */
export function routeUtterance(
  utterance: Utterance,
  state: { status: AgentStatusLike; isEcho: boolean },
  triggers?: Partial<Triggers>,
): UtteranceRoute {
  const text = utterance.text.trim();
  if (!text) return { kind: 'ignore', reason: 'empty' };
  // Le micro capte la synthèse vocale : on ignore ce que l'assistant vient de dire.
  if (state.isEcho) return { kind: 'ignore', reason: 'echo' };

  const match = matchCommand(utterance, state.status, triggers);
  if (match) {
    return { kind: 'dispatch', commandId: match.id, request: { type: match.command.request.type, args: match.args, source: 'voice' } };
  }
  if (!utterance.isFinal) return { kind: 'ignore', reason: 'partial' };

  // Follow-up : une question de l'assistant attend une réponse, quel que soit le mode d'écoute.
  if (state.status === 'awaiting_user') return { kind: 'dispatch', request: { type: 'reply', args: { text }, source: 'voice' } };
  if (utterance.mode === 'command') return { kind: 'ignore', reason: 'not-a-command' };
  if (state.status === 'running' || state.status === 'paused') return { kind: 'busy' };
  return { kind: 'dispatch', request: { type: 'start_task', args: { goal: text }, source: 'voice' } };
}
