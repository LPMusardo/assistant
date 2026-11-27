import { isActive } from '@/features/agent/agent-state';
import type { CommandDefinition, CommandId, Triggers } from '@/features/triggers/commands';
import { COMMANDS } from '@/features/triggers/commands';
import { displayCombo } from '@/features/triggers/keyboard/key-combo';
import { act } from '../actions';
import { usePanelStore } from '../store';
import { Icon, type IconName } from './Icon';

/** Boutons de contrôle de la tâche : chacun déclenche la même action que sa commande vocale / clavier. */
export function ControlBar({ triggers }: { triggers: Triggers }) {
  const status = usePanelStore((s) => s.session?.status ?? 'idle');
  if (!isActive(status)) return null;
  const button = (id: CommandId, icon: IconName, className = '') => {
    const key = triggers[id]?.panelKey;
    const { request, label }: CommandDefinition = COMMANDS[id];
    return (
      <button type="button" className={`with-icon ${className}`} onClick={() => act(request.type, request.args)} aria-keyshortcuts={key || undefined}>
        <Icon name={icon} />
        <span>
          {label}
          {key && <kbd>{displayCombo(key)}</kbd>}
        </span>
      </button>
    );
  };
  return (
    <div className="control-buttons" role="group" aria-label="Contrôle de la tâche">
      {button('silence', 'mute')}
      {status === 'paused' ? button('resume', 'play', 'resume-button') : button('pause', 'pause')}
      {button('stop', 'stop', 'stop-button')}
    </div>
  );
}
