import { usePanelStore } from '../store';

const STATUS_LABEL = {
  idle: 'Prêt',
  running: 'Je travaille…',
  paused: 'En pause',
  awaiting_user: 'J’attends votre réponse',
  done: 'Terminé',
  failed: 'Échec',
  stopped: 'Arrêté',
} as const;

/** Région live : les lecteurs d'écran (NVDA, VoiceOver…) annoncent chaque changement. */
export function StatusAnnouncer() {
  const status = usePanelStore((s) => s.session?.status ?? 'idle');
  const lastSpoken = usePanelStore((s) => s.lastSpoken);
  return (
    <section className="status" aria-label="État de l'assistant">
      <p className={`status-badge status-${status}`} role="status">
        {STATUS_LABEL[status]}
      </p>
      <p className="spoken" aria-live="polite">
        {lastSpoken}
      </p>
    </section>
  );
}
