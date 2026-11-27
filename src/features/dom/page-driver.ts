import type { ActionOutcome } from '@/shared/result';

/** Instantané d'une page, destiné au LLM. */
export interface PageSnapshot {
  url: string;
  title: string;
  /** Infos viewport + position de scroll. */
  header: string;
  /** Éléments interactifs indexés ([0]<button>…) + texte visible. */
  content: string;
  footer: string;
  /** true si la page n'est pas scriptable (chrome://, Web Store, PDF…). */
  restricted?: boolean;
}

export type ScrollRequest = { direction: 'up' | 'down'; amount?: 'page' | 'half' };

/**
 * Stratégie d'accès au DOM, exécutée DANS le content script.
 * Implémentation par défaut : @page-agent/page-controller. Remplaçable (CDP, maison…) sans toucher l'agent.
 */
export interface PageDriver {
  readonly id: string;
  getSnapshot(): Promise<PageSnapshot>;
  click(index: number): Promise<ActionOutcome>;
  type(index: number, text: string, submit?: boolean): Promise<ActionOutcome>;
  selectOption(index: number, value: string): Promise<ActionOutcome>;
  scroll(req: ScrollRequest): Promise<ActionOutcome>;
  pressKey(key: string): Promise<ActionOutcome>;
  extractContent(): Promise<ActionOutcome>;
}

/** Commandes DOM transmises du background au content script. */
export type DomCommand =
  | { kind: 'click'; index: number }
  | { kind: 'type'; index: number; text: string; submit?: boolean }
  | { kind: 'select_option'; index: number; value: string }
  | { kind: 'scroll'; direction: 'up' | 'down'; amount?: 'page' | 'half' }
  | { kind: 'press_key'; key: string }
  | { kind: 'extract_content' };
