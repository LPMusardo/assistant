import { STATUS_META } from '../status';
import { usePanelStore } from '../store';
import { Icon } from './Icon';

/** Région live : les lecteurs d'écran (NVDA, VoiceOver…) annoncent chaque changement. */
export function StatusAnnouncer() {
  const status = usePanelStore((s) => s.session?.status ?? 'idle');
  const lastSpoken = usePanelStore((s) => s.lastSpoken);
  const { label, icon, tone } = STATUS_META[status];
  return (
    <section className="status-bar" aria-label="État de l'assistant">
      <p className={`status-pill tone-${tone} status-${status}`} role="status">
        <Icon name={icon} />
        {label}
      </p>
      <p className={`spoken ${lastSpoken ? '' : 'empty'}`} aria-live="polite">
        {lastSpoken && <Icon name="speak" className="spoken-icon" />}
        <span>{lastSpoken}</span>
      </p>
    </section>
  );
}
