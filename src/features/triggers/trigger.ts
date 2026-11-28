/** Un humain qui déclenche une action à la main. */
export type HumanSource = 'voice' | 'keyboard' | 'ui';

/** Qui a déclenché une action. */
export type TriggerSource = 'llm' | HumanSource;

/**
 * Demande d'exécution d'une action par un humain, indépendante de la façon dont elle a été déclenchée.
 * Le LLM ne passe jamais par là : ses décisions sont validées par AgentActionSchema puis exécutées par la boucle agent.
 */
export interface ActionRequest {
  type: string;
  args?: Record<string, unknown>;
  source: HumanSource;
}

/** Une phrase transcrite, envoyée par le panel au background. */
export interface Utterance {
  /** Identifiant stable d'un segment : partiels et final d'une même phrase partagent le même id. */
  id: string;
  text: string;
  isFinal: boolean;
  /**
   * command : écoute permanente → seules les commandes locales sont reconnues (aucun appel LLM).
   * dictation : l'utilisateur a demandé à parler (bouton, raccourci, question de l'assistant) → peut lancer une tâche.
   */
  mode: 'command' | 'dictation';
}
