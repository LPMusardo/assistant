import type { AgentAction } from '@/features/actions/action.schema';
import { getAction } from '@/features/actions/action-registry';
import type { AgentStatus } from '@/features/agent/agent-state';
import type { IconName } from './components/Icon';

/** Ton visuel d'un statut : pilote la couleur (classe `tone-…`). */
export type Tone = 'neutral' | 'accent' | 'warn' | 'ok' | 'danger';

export const STATUS_META: Record<AgentStatus, { label: string; icon: IconName; tone: Tone }> = {
  idle: { label: 'Prêt', icon: 'ready', tone: 'neutral' },
  running: { label: 'Je travaille…', icon: 'refresh', tone: 'accent' },
  paused: { label: 'En pause', icon: 'pause', tone: 'warn' },
  awaiting_user: { label: 'J’attends votre réponse', icon: 'question', tone: 'accent' },
  done: { label: 'Terminé', icon: 'check', tone: 'ok' },
  failed: { label: 'Échec', icon: 'x', tone: 'danger' },
  stopped: { label: 'Arrêté', icon: 'ban', tone: 'neutral' },
};

const ACTION_ICON: Record<string, IconName> = {
  click: 'pointer',
  type: 'keyboard',
  select_option: 'list',
  scroll: 'scroll',
  press_key: 'keyboard',
  extract_content: 'file',
  navigate: 'globe',
  web_search: 'search',
  go_back: 'back',
  go_forward: 'forward',
  reload: 'refresh',
  open_tab: 'tab',
  switch_tab: 'tab',
  close_tab: 'tab',
  list_tabs: 'tab',
  cycle_tab: 'tab',
  save_note: 'note',
  ask_user: 'question',
  confirm: 'alert',
  speak: 'speak',
  done: 'check',
  fail: 'x',
};

export const actionIcon = (type: string): IconName => ACTION_ICON[type] ?? 'pointer';

const clip = (s: string, max = 60) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** Libellé lisible d'une action : « Aller sur un site · amazon.fr » plutôt que navigate(url="…"). */
export function actionLabel(action: AgentAction | { type: string }): string {
  const { type, ...args } = action as { type: string } & Record<string, unknown>;
  const label = getAction(type)?.label ?? type;
  const detail = ['url', 'query', 'text', 'value', 'key', 'question', 'summary', 'content', 'reason']
    .map((k) => args[k])
    .find((v): v is string => typeof v === 'string' && v.length > 0);
  if (detail) return `${label} · « ${clip(detail)} »`;
  if (typeof args.index === 'number') return `${label} · élément ${args.index}`;
  return label;
}
