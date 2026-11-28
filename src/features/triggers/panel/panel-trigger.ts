import type { ActionDispatcher } from '@/features/actions/action-dispatcher';
import { agentMessaging } from '@/shared/messaging/protocol';

/** Déclencheur « panneau » : boutons et raccourcis locaux. */
export function registerPanelTrigger(dispatcher: Pick<ActionDispatcher, 'dispatch'>): void {
  agentMessaging.onMessage('dispatchAction', ({ data }) => dispatcher.dispatch(data));
}
