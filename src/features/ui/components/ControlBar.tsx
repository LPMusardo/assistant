import { isActive } from '@/features/agent/agent-state';
import type { CommandDefinition, CommandId, Triggers } from '@/features/triggers/commands';
import { COMMANDS } from '@/features/triggers/commands';
import { displayCombo } from '@/features/triggers/keyboard/key-combo';
import { act } from '../actions';
import { usePanelStore } from '../store';

/** Boutons de contrôle de la tâche : chacun déclenche la même action que sa commande vocale / clavier. */
export function ControlBar({ triggers }: { triggers: Triggers }) {
  const status = usePanelStore((s) => s.session?.status ?? 'idle');
  if (!isActive(status)) return null;
  const button = (id: CommandId, className?: string) => {
    const key = triggers[id]?.panelKey;
    const { request, label }: CommandDefinition = COMMANDS[id];
    return (
      <button type="button" className={className} onClick={() => act(request.type, request.args)} aria-keyshortcuts={key || undefined}>
        {label}
        {key && ` (${displayCombo(key)})`}
      </button>
    );
  };
  return (
    <div className="control-buttons">
      {button('silence')}
      {status === 'paused' ? button('resume') : button('pause')}
      {button('stop', 'stop-button')}
    </div>
  );
}
