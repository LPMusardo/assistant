import type { AgentSession } from '@/features/agent/agent-state';

/** Stratégie de persistance de l'historique : IndexedDB local aujourd'hui, API Spring Boot demain. */
export interface HistoryRepository {
  save(session: AgentSession): Promise<void>;
  list(userId: string, limit?: number): Promise<AgentSession[]>;
  get(id: string): Promise<AgentSession | undefined>;
  remove(id: string): Promise<void>;
}
