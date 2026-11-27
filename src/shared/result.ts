/** Résultat d'exécution d'une action, renvoyé tel quel au LLM à l'étape suivante. */
export interface ActionOutcome {
  success: boolean;
  message: string;
}

export const ok = (message: string): ActionOutcome => ({ success: true, message });
export const fail = (message: string): ActionOutcome => ({ success: false, message });

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
