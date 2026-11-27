import type { z } from 'zod';
import type { ActionOutcome } from '@/shared/result';
import type { ActionContext } from './action-context';

export type ActionCategory = 'page' | 'navigation' | 'tabs' | 'dialog' | 'lifecycle' | 'control';

/**
 * always            : déclenchable par tout le monde, tout le temps (contrôle : stop, silence…).
 * manual-when-idle  : le LLM peut toujours l'utiliser ; un humain seulement quand l'agent n'est pas en train d'agir
 *                     (sinon deux pilotes se marchent dessus → « dites pause d'abord »).
 * llm-only          : n'a de sens que dans la boucle agent (done, ask_user…).
 */
export type ActionAvailability = 'always' | 'manual-when-idle' | 'llm-only';

/** Ce qui est dit à voix haute quand l'action est déclenchée à la main (voix, clavier, bouton). */
export type ManualFeedback<A> = 'none' | 'outcome' | 'failure-only' | ((action: A, outcome: ActionOutcome) => string | undefined);

type ActionSchema = z.ZodObject<{ type: z.ZodLiteral<string> } & z.ZodRawShape>;

export interface ActionDefinition<S extends ActionSchema = ActionSchema> {
  /** z.object({ type: z.literal('…'), …arguments }) */
  schema: S;
  category: ActionCategory;
  label: string;
  /** Ligne de documentation envoyée au LLM. Présente ⇒ action exposée au LLM (voir action-registry.ts). */
  llmDoc?: string;
  availability: ActionAvailability;
  /** La page peut changer : la boucle agent attend sa stabilisation avant l'étape suivante. */
  changesPage?: boolean;
  /** Défaut : 'failure-only'. */
  manualFeedback?: ManualFeedback<z.infer<S>>;
  execute(action: z.infer<S>, ctx: ActionContext): Promise<ActionOutcome>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyActionDefinition = ActionDefinition<any>;

/** Aide au typage : `execute` reçoit les arguments validés par `schema`. */
export const defineAction = <S extends ActionSchema>(definition: ActionDefinition<S>) => definition;

export const actionTypeOf = (d: AnyActionDefinition): string => d.schema.shape.type.value as string;
