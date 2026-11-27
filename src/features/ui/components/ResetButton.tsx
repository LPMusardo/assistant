import { COMMANDS, type Triggers } from '@/features/triggers/commands';
import { displayCombo } from '@/features/triggers/keyboard/key-combo';
import { act } from '../actions';
import { Icon } from './Icon';

/** Remise à zéro : abandonne la tâche en cours et efface l'historique (les réglages sont conservés). */
export function ResetButton({ triggers }: { triggers: Triggers }) {
  const key = triggers.reset?.panelKey;
  const { request, label, description } = COMMANDS.reset;
  return (
    <button
      type="button"
      className="link-button"
      onClick={() => act(request.type, undefined, 'ui')}
      aria-keyshortcuts={key || undefined}
      title={key ? `${description} Raccourci : ${displayCombo(key)}.` : description}
    >
      <Icon name="x" />
      {label}
    </button>
  );
}
