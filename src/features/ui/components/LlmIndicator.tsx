import { usePanelStore } from '../store';

/** Indicateur visuel de l'appel LLM : spinner pendant la réflexion, pastille orange pendant le throttling. */
export function LlmIndicator() {
  const { state, waitMs } = usePanelStore((s) => s.llm);
  const running = usePanelStore((s) => s.session?.status === 'running');
  if (!running || state === 'idle') return null;
  const throttled = state === 'throttled';
  return (
    <p className={`llm-indicator ${throttled ? 'throttled' : ''}`}>
      <span className="llm-dot" aria-hidden="true" />
      {throttled ? `Pause pour limiter les appels (~${Math.ceil((waitMs ?? 0) / 1000)} s)` : 'Je réfléchis…'}
    </p>
  );
}
