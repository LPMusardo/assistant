import { COMMAND_IDS, COMMANDS, type AgentStateFilter, type CommandDefinition, type CommandId, type Triggers } from '../commands';
import type { Utterance } from '../trigger';
import { normalize, normalizeUtterance } from './normalize';

export type AgentStatusLike = 'idle' | 'running' | 'paused' | 'awaiting_user' | 'done' | 'failed' | 'stopped';

export interface CommandMatch {
  id: CommandId;
  command: CommandDefinition;
  args: Record<string, unknown>;
  /** Interruption reconnue en fin de transcription : la phrase de commande trouvée à la fin. */
  tail?: string;
}

export interface MatchOptions {
  /** L'assistant parle : seules les commandes d'interruption (`bargeIn`) comptent, aussi en fin de phrase. */
  bargeIn?: boolean;
}

const ACTIVE: ReadonlySet<AgentStatusLike> = new Set(['running', 'paused', 'awaiting_user']);

export function stateMatches(filter: AgentStateFilter = 'any', status: AgentStatusLike): boolean {
  switch (filter) {
    case 'any':
      return true;
    case 'active':
      return ACTIVE.has(status);
    case 'idle':
      return !ACTIVE.has(status);
    case 'running':
      return status === 'running';
    case 'paused':
      return status === 'paused';
    case 'not-running':
      return status !== 'running';
  }
}

/**
 * Trouve la commande correspondant à une phrase. Les commandes sont testées dans l'ordre du catalogue ;
 * les phrases sont celles réglées par l'utilisateur (triggers), à défaut celles du catalogue.
 */
export function matchCommand(
  utterance: Pick<Utterance, 'text' | 'isFinal' | 'mode'>,
  status: AgentStatusLike,
  triggers: Partial<Triggers> = {},
  { bargeIn = false }: MatchOptions = {},
): CommandMatch | null {
  const said = normalizeUtterance(utterance.text);
  if (!said) return null;
  for (const id of COMMAND_IDS) {
    const command: CommandDefinition = COMMANDS[id];
    const { voice } = command;
    if (bargeIn && !voice.bargeIn) continue;
    if (!utterance.isFinal && !voice.onPartial) continue;
    if (voice.modes && !voice.modes.includes(utterance.mode)) continue;
    if (!stateMatches(voice.when, status)) continue;
    const phrases = (triggers[id]?.voice ?? command.defaults.voice).map(normalize).filter(Boolean);
    for (const phrase of phrases) {
      const args = matchPhrase(command, phrase, said, utterance.text);
      if (args) return { id, command, args: { ...command.request.args, ...args } };
      if (bargeIn && !command.argument && said.endsWith(` ${phrase}`)) return { id, command, args: { ...command.request.args }, tail: phrase };
    }
  }
  return null;
}

function matchPhrase(command: CommandDefinition, phrase: string, said: string, raw: string): Record<string, unknown> | null {
  if (command.argument) {
    // normalizeUtterance retire « assistant » en tête : une phrase d'appel se cherche dans le texte non filtré.
    if (!said.startsWith(`${phrase} `) && !normalize(raw).startsWith(`${phrase} `)) return null;
    const value = command.argument.parse(rawRemainder(raw, phrase));
    return value == null ? null : { [command.argument.name]: value };
  }
  const hit = command.voice.match === 'exact' ? said === phrase : said === phrase || said.startsWith(`${phrase} `);
  return hit ? {} : null;
}

/**
 * Texte BRUT qui suit la phrase de commande (on garde ponctuation et casse : « va sur Amazon.fr » → « Amazon.fr »).
 * On avance dans le texte brut jusqu'à ce que sa version normalisée contienne la phrase.
 */
export function rawRemainder(raw: string, phrase: string): string {
  const full = normalize(raw);
  const at = full.indexOf(phrase);
  if (at < 0) return '';
  const target = full.slice(0, at + phrase.length);
  for (let k = 1; k <= raw.length; k++) {
    if (normalize(raw.slice(0, k)) === target && !/[\p{L}\p{N}]/u.test(raw[k] ?? ' ')) {
      return raw
        .slice(k)
        .replace(/^[\s,.:;!?'’-]+/, '')
        .replace(/[\s,;:]*(?:s['’]il te pla[iî]t|s['’]il vous pla[iî]t|stp|svp)[\s.!]*$/i, '')
        .replace(/[\s,;:]+$/, '')
        .trim();
    }
  }
  return '';
}
