import { usePanelStore } from '../store';

/**
 * Dernier élément de la frise pendant qu'une tâche tourne : spinner pendant la réflexion du LLM,
 * pastille orange pendant le throttling, « j'agis » pendant l'exécution de l'action.
 */
export function LlmIndicator() {
  const { state, waitMs } = usePanelStore((s) => s.llm);
  const running = usePanelStore((s) => s.session?.status === 'running');
  if (!running) return null;
  const text =
    state === 'throttled'
      ? `Pause pour limiter les appels (~${Math.ceil((waitMs ?? 0) / 1000)} s)`
      : state === 'thinking'
        ? 'Je réfléchis à la prochaine étape…'
        : 'J’agis sur la page…';
  return (
    <li className={`step pending llm-${state}`}>
      <span className="step-marker">
        <span className="llm-dot" aria-hidden="true" />
      </span>
      <div className="step-body">
        <p className="step-title">{text}</p>
      </div>
    </li>
  );
}
