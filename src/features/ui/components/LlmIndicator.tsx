import { useEffect, useState } from 'react';
import { usePanelStore } from '../store';

/** Secondes restantes avant `until`, rafraîchies chaque seconde tant que `until` est défini. */
function useCountdown(until: number | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until === undefined) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0); // resynchronise tout de suite (`now` peut dater du montage)
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [until]);
  return until === undefined ? 0 : Math.max(0, Math.ceil((until - now) / 1000));
}

/**
 * Dernier élément de la frise pendant qu'une tâche tourne : spinner pendant la réflexion du LLM,
 * pastille orange pendant le throttling (avec décompte), « j'agis » pendant l'exécution de l'action.
 */
export function LlmIndicator() {
  const { state, until } = usePanelStore((s) => s.llm);
  const running = usePanelStore((s) => s.session?.status === 'running');
  const remaining = useCountdown(state === 'throttled' ? until : undefined);
  if (!running) return null;
  const text =
    state === 'throttled'
      ? `Pause pour limiter les appels (~${remaining} s)`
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
