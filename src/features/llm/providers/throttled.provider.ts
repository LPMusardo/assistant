import type { DecideRequest, LlmProvider } from '../llm.service';
import type { AgentDecision } from '@/features/actions/action.schema';
import { logger } from '@/shared/logger';

export interface ThrottleOptions {
  /** Délai minimum entre deux appels (ms). 0 = pas de contrainte. */
  minIntervalMs: number;
  /** Appels max sur 60 s glissantes. 0 = illimité. */
  maxCallsPerMinute: number;
  /** Appelé au début (ms > 0) et à la fin (0) d'une pause, pour l'indicateur du panel. */
  onWait?(ms: number): void;
}

const WINDOW_MS = 60_000;

/**
 * Historique partagé entre toutes les instances (le runner recrée un provider à chaque tâche) :
 * le quota de la clé API est global, pas par tâche.
 */
const callTimestamps: number[] = [];

/** Calcule l'attente nécessaire avant le prochain appel. Pure, exportée pour les tests. */
export function computeWait(now: number, timestamps: readonly number[], opts: ThrottleOptions): number {
  let wait = 0;
  const last = timestamps.at(-1);
  if (opts.minIntervalMs > 0 && last != null) wait = Math.max(wait, last + opts.minIntervalMs - now);
  if (opts.maxCallsPerMinute > 0) {
    const recent = timestamps.filter((t) => t > now - WINDOW_MS);
    if (recent.length >= opts.maxCallsPerMinute) {
      // On attend que le plus ancien appel « compté » sorte de la fenêtre.
      const oldest = recent[recent.length - opts.maxCallsPerMinute]!;
      wait = Math.max(wait, oldest + WINDOW_MS - now);
    }
  }
  return Math.max(0, wait);
}

/** Décorateur : ajoute du throttling à n'importe quel LlmProvider. */
export class ThrottledLlmProvider implements LlmProvider {
  readonly id: string;

  constructor(
    private readonly inner: LlmProvider,
    private readonly opts: ThrottleOptions,
    private readonly timestamps: number[] = callTimestamps,
  ) {
    this.id = `throttled(${inner.id})`;
  }

  async decide(req: DecideRequest, signal: AbortSignal): Promise<AgentDecision> {
    const wait = computeWait(Date.now(), this.timestamps, this.opts);
    if (wait > 0) {
      logger.info(`Throttling LLM : attente ${Math.ceil(wait / 1000)} s`);
      this.opts.onWait?.(wait);
      await abortableDelay(wait, signal).finally(() => this.opts.onWait?.(0));
    }
    const now = Date.now();
    this.timestamps.push(now);
    // Purge : on ne garde que la fenêtre utile.
    while (this.timestamps.length && this.timestamps[0]! <= now - WINDOW_MS) this.timestamps.shift();
    return this.inner.decide(req, signal);
  }
}

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const t = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(signal.reason);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
