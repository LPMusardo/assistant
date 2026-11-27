import type { AgentSession } from '@/features/agent/agent-state';

/** Stratégie de persistance de l'historique : IndexedDB local aujourd'hui, API Spring Boot demain. */
export interface HistoryRepository {
  save(session: AgentSession): Promise<void>;
  list(userId: string, limit?: number): Promise<AgentSession[]>;
  /** Efface tout l'historique de l'utilisateur. */
  clear(userId: string): Promise<void>;
}
