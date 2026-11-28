import type { z } from 'zod';
import type { ActionOutcome } from '@/shared/result';
import type { ActionContext } from './action-context';

export type ActionCategory = 'page' | 'navigation' | 'tabs' | 'dialog' | 'lifecycle' | 'control';

/**
 * Qui peut lancer une action se lit sur deux axes indépendants :
 * - le LLM : l'action est créée avec `defineLlmAction` (elle a un `llmDoc`) ou avec `defineControlAction` (jamais proposée) ;
 * - les humains (voix, clavier, bouton), via `human` :
 *     always    : à tout moment (stop, silence…) ;
 *     when-idle : seulement quand l'agent n'est pas en train d'agir (sinon deux pilotes se marchent dessus →
 *                 « dites pause d'abord ») ;
 *     never     : n'a de sens que dans la boucle agent (done, ask_user…) — réservé aux actions LLM.
 */
export type HumanAccess = 'always' | 'when-idle' | 'never';

/** Ce qui est dit à voix haute quand l'action est déclenchée à la main (voix, clavier, bouton). */
export type ManualFeedback<A> = 'none' | 'outcome' | 'failure-only' | ((action: A, outcome: ActionOutcome) => string | undefined);

type ActionSchema = z.ZodObject<{ type: z.ZodLiteral<string> } & z.ZodRawShape>;

interface BaseDefinition<S extends ActionSchema> {
  /** z.object({ type: z.literal('…'), …arguments }) */
  schema: S;
  category: ActionCategory;
  label: string;
  execute(action: z.infer<S>, ctx: ActionContext): Promise<ActionOutcome>;
}

/**
 * Accès humain, et ce qu'il autorise. Les combinaisons incohérentes ne se typent pas :
 * - `changesPage` interdit avec `always` : le dispatcher journaliserait une étape « fait par l'utilisateur » au milieu
 *   d'une étape du LLM ;
 * - `manualFeedback` interdit avec `never` : l'action n'est jamais déclenchée à la main.
 */
type HumanRule<A> =
  | { human: 'always'; changesPage?: false; manualFeedback?: ManualFeedback<A> }
  | {
      human: 'when-idle';
      /** La page peut changer : la boucle agent attend sa stabilisation avant l'étape suivante. */
      changesPage?: boolean;
      /** Défaut : 'failure-only'. */
      manualFeedback?: ManualFeedback<A>;
    }
  | { human: 'never'; changesPage?: boolean; manualFeedback?: never };

/** Action proposée au LLM (et éventuellement aux humains). */
export type LlmActionDefinition<S extends ActionSchema = ActionSchema> = BaseDefinition<S> & {
  /** Ligne de documentation envoyée au LLM (« # Actions disponibles »). */
  llmDoc: string;
} & HumanRule<z.infer<S>>;

/** Commande réservée aux humains : jamais proposée au LLM, donc forcément déclenchable à la main. */
export type ControlActionDefinition<S extends ActionSchema = ActionSchema> = BaseDefinition<S> & {
  llmDoc?: never;
} & Exclude<HumanRule<z.infer<S>>, { human: 'never' }>;

export type ActionDefinition<S extends ActionSchema = ActionSchema> = LlmActionDefinition<S> | ControlActionDefinition<S>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyLlmActionDefinition = LlmActionDefinition<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyControlActionDefinition = ControlActionDefinition<any>;
export type AnyActionDefinition = AnyLlmActionDefinition | AnyControlActionDefinition;

/** Action proposée au LLM. `execute` reçoit les arguments validés par `schema`. */
export const defineLlmAction = <S extends ActionSchema>(definition: LlmActionDefinition<S>) => definition;

/** Commande humaine (voix, clavier, bouton), jamais proposée au LLM. */
export const defineControlAction = <S extends ActionSchema>(definition: ControlActionDefinition<S>) => definition;

export const actionTypeOf = (d: AnyActionDefinition): string => d.schema.shape.type.value as string;
