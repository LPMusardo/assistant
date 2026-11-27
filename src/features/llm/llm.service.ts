import type { AgentDecision } from '@/features/actions/action.schema';

export interface DecideRequest {
  userId: string;
  sessionId: string;
  stepIndex: number;
  goal: string;
  language: string;
  /** Observation complète pré-rendue (page, onglets, historique, notes) : le workflow n8n n'a qu'à l'injecter. */
  observation: string;
  /** Mêmes données en structuré, pour un backend qui voudrait construire son propre prompt. */
  context: {
    url: string;
    title: string;
    tabs: { id: number; title: string; url: string; active: boolean }[];
    notes: string[];
    lastError?: string;
  };
}

/** Stratégie LLM : n8n direct aujourd'hui, API Spring Boot demain. */
export interface LlmProvider {
  readonly id: string;
  decide(req: DecideRequest, signal: AbortSignal): Promise<AgentDecision>;
}
