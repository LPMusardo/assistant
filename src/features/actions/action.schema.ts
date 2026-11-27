import { z } from 'zod';
import { AgentActionSchema } from './action-registry';

export { AgentActionSchema };

export type AgentAction = z.infer<typeof AgentActionSchema>;
export type ActionType = AgentAction['type'];
export type ActionOf<T extends ActionType> = Extract<AgentAction, { type: T }>;

export const AgentDecisionSchema = z.object({
  /** Raisonnement court du LLM (journalisé, non lu à voix haute). */
  thought: z.string().default(''),
  /** Phrase courte lue à l'utilisateur pour suivre l'avancement. */
  speak: z.string().optional(),
  action: AgentActionSchema,
});

export type AgentDecision = z.infer<typeof AgentDecisionSchema>;

export const TERMINAL_ACTIONS: ReadonlySet<string> = new Set(['done', 'fail']);

export class DecisionParseError extends Error {
  constructor(
    message: string,
    readonly raw: string,
  ) {
    super(message);
    this.name = 'DecisionParseError';
  }
}

/**
 * Parse la sortie brute d'un LLM : objet déjà parsé, JSON, ou JSON entouré de ```json fences / texte.
 */
export function parseDecision(raw: unknown): AgentDecision {
  const value = typeof raw === 'string' ? extractJson(raw) : raw;
  const result = AgentDecisionSchema.safeParse(value);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `${i.path.join('.') || '(racine)'}: ${i.message}`)
      .join('; ');
    throw new DecisionParseError(`Réponse LLM invalide: ${issues}`, stringify(raw));
  }
  return result.data;
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? text).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) throw new DecisionParseError('Aucun objet JSON trouvé', text);
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch (e) {
    throw new DecisionParseError(`JSON illisible: ${(e as Error).message}`, text);
  }
}

function stringify(raw: unknown): string {
  return typeof raw === 'string' ? raw : JSON.stringify(raw);
}
