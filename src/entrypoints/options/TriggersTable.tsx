import { useEffect, useState, type KeyboardEvent } from 'react';
import { browser } from 'wxt/browser';
import {
  COMMAND_CATEGORY_LABEL,
  COMMAND_IDS,
  getCommand,
  type AgentStateFilter,
  type CommandDefinition,
  type CommandId,
  type Trigger,
  type Triggers,
} from '@/features/triggers/commands';
import { displayCombo, keyCombo } from '@/features/triggers/keyboard/key-combo';

const parsePhrases = (text: string) =>
  text
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

/** Quand la commande vocale est reconnue (état de l'agent). */
const STATE_HINT: Record<AgentStateFilter, string> = {
  any: '',
  active: 'pendant une tâche (en cours ou en pause)',
  idle: 'hors tâche',
  running: 'pendant qu’une tâche tourne',
  paused: 'quand la tâche est en pause',
  'not-running': 'sauf pendant qu’une tâche tourne',
};

const MODE_HINT = { command: 'en écoute permanente', dictation: 'en dictée' } as const;

/** Conditions de reconnaissance de la commande vocale, en clair. */
function voiceConditions({ voice }: CommandDefinition): string {
  const modes = voice.modes && voice.modes.length < 2 ? voice.modes.map((m) => MODE_HINT[m]) : [];
  return [STATE_HINT[voice.when ?? 'any'], ...modes].filter(Boolean).join(', ');
}

/** Tableau commande × déclencheurs. Les raccourcis globaux sont en lecture seule (gérés par Chrome). */
export function TriggersTable({ value, onChange }: { value: Triggers; onChange(t: Triggers): void }) {
  const [globalKeys, setGlobalKeys] = useState<Record<string, string>>({});
  useEffect(() => {
    void browser.commands.getAll().then((cmds) => setGlobalKeys(Object.fromEntries(cmds.map((c) => [c.name ?? '', c.shortcut ?? '']))));
  }, []);

  const update = (id: CommandId, patch: Partial<Trigger>) => onChange({ ...value, [id]: { ...value[id], ...patch } });

  const captureKey = (id: CommandId) => (e: KeyboardEvent<HTMLInputElement>) => {
    const plain = !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
    if (e.key === 'Tab' && plain) return; // garder la navigation au clavier
    e.preventDefault();
    if ((e.key === 'Backspace' || e.key === 'Delete') && plain) return update(id, { panelKey: '' });
    const combo = keyCombo(e.nativeEvent);
    if (combo) update(id, { panelKey: combo });
  };

  const byCategory = Map.groupBy(COMMAND_IDS, (id) => getCommand(id).category);

  return (
    <table className="triggers">
      <caption>
        <h2>Commandes et déclencheurs</h2>
        <p>Ces commandes sont reconnues localement, sans appel à l’IA. En écoute permanente, elles marchent sans appuyer sur « Parler ».</p>
        {value.help?.voice[0] && (
          <p>
            Dites <strong>« {value.help.voice[0]} »</strong> à tout moment pour entendre la liste des commandes.
          </p>
        )}
        <p>
          Pendant que l’assistant parle, seules les commandes marquées <strong>« Interruption »</strong> sont reconnues (le reste est ignoré
          pour ne pas confondre sa voix avec la vôtre, sans casque). Elles marchent aussi à la fin d’une phrase mélangée à la voix de
          l’assistant.
        </p>
      </caption>
      <thead>
        <tr>
          <th scope="col">Commande</th>
          <th scope="col">
            Phrases vocales <small>(séparées par des virgules)</small>
          </th>
          <th scope="col">
            Raccourci dans le panneau <small>(appuyer sur la combinaison ; Retour arrière = aucun)</small>
          </th>
          <th scope="col">Raccourci global</th>
        </tr>
      </thead>
      {[...byCategory].map(([category, ids]) => (
        <tbody key={category}>
          <tr>
            <th scope="rowgroup" colSpan={4} className="triggers-category">
              {COMMAND_CATEGORY_LABEL[category]}
            </th>
          </tr>
          {ids.map((id) => {
            const command = getCommand(id);
            const trigger = value[id] ?? command.defaults;
            const matchHint = command.argument
              ? `la phrase commence par l’une d’elles, ${command.argument.hint}`
              : command.voice.match === 'prefix'
                ? 'la phrase commence par l’une d’elles'
                : 'la phrase entière';
            const conditions = voiceConditions(command);
            return (
              <tr key={id}>
                <th scope="row">
                  {command.label}
                  <br />
                  <small>{command.description}</small>
                </th>
                <td>
                  <input
                    aria-label={`Phrases vocales : ${command.label}`}
                    defaultValue={trigger.voice.join(', ')}
                    key={trigger.voice.join(',')}
                    onBlur={(e) => update(id, { voice: parsePhrases(e.target.value) })}
                  />
                  <small>{matchHint}</small>
                  {conditions && <small>Reconnue {conditions}</small>}
                  {command.voice.bargeIn && (
                    <small>
                      <strong>Interruption</strong> : reconnue même pendant que l’assistant parle
                    </small>
                  )}
                </td>
                <td>
                  <input
                    aria-label={`Raccourci dans le panneau : ${command.label}`}
                    readOnly
                    value={trigger.panelKey ? displayCombo(trigger.panelKey) : 'Aucun'}
                    onKeyDown={captureKey(id)}
                  />
                </td>
                <td>
                  {command.global ? (
                    <>
                      {globalKeys[command.global.name] || 'Non défini'}{' '}
                      <button type="button" onClick={() => browser.tabs.create({ url: 'chrome://extensions/shortcuts' })}>
                        Modifier
                      </button>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      ))}
    </table>
  );
}
