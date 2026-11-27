import { COMMAND_CATEGORY_LABEL, COMMAND_IDS, COMMANDS, type CommandDefinition, type Triggers } from '@/features/triggers/commands';

/** Liste des commandes vocales, générée depuis le catalogue (et les phrases réglées par l'utilisateur). */
export function VoiceCommandsHelp({ triggers }: { triggers: Triggers }) {
  const byCategory = Map.groupBy(
    COMMAND_IDS.filter((id) => (triggers[id]?.voice ?? []).length > 0),
    (id) => COMMANDS[id].category,
  );
  return (
    <details className="voice-help">
      <summary>Commandes vocales (sans appel à l’IA)</summary>
      {[...byCategory].map(([category, ids]) => (
        <section key={category}>
          <h3>{COMMAND_CATEGORY_LABEL[category]}</h3>
          <ul>
            {ids.map((id) => {
              const command: CommandDefinition = COMMANDS[id];
              return (
                <li key={id}>
                  <strong>« {triggers[id].voice[0]} »</strong>
                  {command.argument && ` ${command.argument.hint}`} — {command.description}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </details>
  );
}
