import type { ActionDispatcher } from '@/features/actions/action-dispatcher';
import type { AgentSession } from '@/features/agent/agent-state';
import type { SpeechOutput } from '@/features/speech/speech-output';
import type { Settings } from '@/shared/config';
import { logger } from '@/shared/logger';
import { agentMessaging } from '@/shared/messaging/protocol';
import type { Utterance } from '../trigger';
import { routeUtterance } from './utterance-router';

export interface VoiceTriggerDeps {
  dispatcher: Pick<ActionDispatcher, 'dispatch' | 'announce'>;
  speech: Pick<SpeechOutput, 'isEcho' | 'speakingNow'>;
  currentSession(): AgentSession | null;
  getSettings(): Promise<Settings>;
}

export const BUSY_VOICE_MESSAGE = 'Une tâche est en cours. Dites « pause » ou « stop ».';
/** Nombre de segments partiels déjà traités dont on se souvient. */
const MAX_HANDLED_UTTERANCES = 200;

/** Traite une transcription du panneau, reconnue localement (aucun appel n8n). */
export function createUtteranceHandler({ dispatcher, speech, currentSession, getSettings }: VoiceTriggerDeps) {
  /** Segments déjà traités sur une transcription partielle : on ignore leur version finale. */
  const handled = new Set<string>();

  return async (utterance: Utterance): Promise<void> => {
    if (handled.has(utterance.id)) return;
    const settings = await getSettings();
    const route = routeUtterance(
      utterance,
      { status: currentSession()?.status ?? 'idle', isEcho: (text) => speech.isEcho(text), assistantSpeaking: speech.speakingNow },
      settings.triggers,
    );
    logger.debug('utterance', utterance, route);
    if (route.kind === 'busy') return dispatcher.announce(BUSY_VOICE_MESSAGE, { interrupt: true });
    if (route.kind !== 'dispatch') return;
    if (!utterance.isFinal) {
      handled.add(utterance.id);
      if (handled.size > MAX_HANDLED_UTTERANCES) handled.delete(handled.values().next().value!);
    }
    await dispatcher.dispatch(route.request);
  };
}

/** Déclencheur « voix » : transcriptions envoyées par le panneau. */
export function registerVoiceTrigger(deps: VoiceTriggerDeps): void {
  const handle = createUtteranceHandler(deps);
  agentMessaging.onMessage('utterance', ({ data }) => handle(data));
}
