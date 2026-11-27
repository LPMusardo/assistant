/** Qui a déclenché une action. */
export type TriggerSource = 'llm' | 'voice' | 'keyboard' | 'ui';

/** Demande d'exécution d'une action, indépendante de la façon dont elle a été déclenchée. */
export interface ActionRequest {
  type: string;
  args?: Record<string, unknown>;
  source: TriggerSource;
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
