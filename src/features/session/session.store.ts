import { storage } from 'wxt/utils/storage';
import type { AgentSession } from '@/features/agent/agent-state';

/**
 * Checkpoint de la session en cours dans chrome.storage.session (mémoire, effacé à la fermeture du navigateur).
 * Permet de reprendre la boucle si le service worker MV3 est tué entre deux étapes.
 */
const currentSessionItem = storage.defineItem<AgentSession | null>('session:currentAgentSession', { fallback: null });

export const sessionStore = {
  load: () => currentSessionItem.getValue(),
  save: (s: AgentSession) => currentSessionItem.setValue(s),
  clear: () => currentSessionItem.setValue(null),
};
