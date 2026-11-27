import type { AgentDecision } from '@/features/actions/action.schema';

export interface DecideRequest {
  userId: string;
  sessionId: string;
  stepIndex: number;
  goal: string;
  language: string;
  /** Observation complète pré-rendue (page, onglets, historique, notes) : le workflow n8n n'a qu'à l'injecter. */
  observation: string;
}

/** Stratégie LLM : n8n direct aujourd'hui, API Spring Boot demain. */
export interface LlmProvider {
  readonly id: string;
  decide(req: DecideRequest, signal: AbortSignal): Promise<AgentDecision>;
}
