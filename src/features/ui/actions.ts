import { agentMessaging } from '@/shared/messaging/protocol';
import type { ActionRequest } from '@/features/triggers/trigger';
import { usePanelStore } from './store';

/** Déclenche une action depuis le panneau (bouton ou raccourci local). */
export function act(type: string, args?: Record<string, unknown>, source: ActionRequest['source'] = 'ui') {
  return agentMessaging.sendMessage('dispatchAction', { type, args, source }).catch((e: Error) => {
    usePanelStore.getState().setError(e.message);
  });
}
