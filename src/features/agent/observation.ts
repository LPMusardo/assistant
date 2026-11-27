import type { AgentSession, AgentStep, PreviousTask } from './agent-state';
import type { PageSnapshot } from '@/features/dom/page-driver';
import type { TabInfo } from '@/features/tabs/tab.service';
import type { AgentAction } from '@/features/actions/action.schema';
import { renderActionsDoc } from '@/features/actions/action-registry';
import { clip } from '@/shared/text';

/** Nombre d'étapes récentes gardées en détail ; les plus anciennes sont résumées en une ligne. */
export const RECENT_STEPS = 6;
/** Résultats d'action longs coupés dans l'historique, sauf extract_content (déjà limité par llmMaxExtractChars). */
const MAX_RESULT_CHARS = 1_500;

export function describeAction(a: AgentAction | { type: string }): string {
  const { type, ...args } = a;
  const parts = Object.entries(args).map(([k, v]) => `${k}=${JSON.stringify(v)}`);
  return `${type}(${parts.join(', ')})`;
}

/** Historique condensé : les vieilles étapes en une ligne, les récentes avec leur résultat complet. */
export function compactHistory(steps: AgentStep[], recent = RECENT_STEPS): string {
  if (steps.length === 0) return '(aucune action pour le moment)';
  const cut = Math.max(0, steps.length - recent);
  const old = steps
    .slice(0, cut)
    .map((s) => `#${s.index} ${describeAction(s.decision.action)}${byUser(s)} → ${s.outcome.success ? 'OK' : 'ÉCHEC'}`);
  const fresh = steps
    .slice(cut)
    .map((s) =>
      [
        `#${s.index} [${s.url}] ${describeAction(s.decision.action)}${byUser(s)}`,
        `   pensée: ${s.decision.thought || '-'}`,
        `   résultat: ${s.outcome.success ? 'OK' : 'ÉCHEC'} — ${s.decision.action.type === 'extract_content' ? s.outcome.message : clip(s.outcome.message, MAX_RESULT_CHARS)}`,
      ].join('\n'),
    );
  return [...(old.length ? ['(étapes anciennes résumées)', ...old] : []), ...fresh].join('\n');
}

const SOURCE_LABEL = { voice: 'voix', keyboard: 'clavier', ui: 'panneau' } as const;

/** Les actions faites par l'utilisateur pendant une pause sont signalées au LLM. */
const byUser = (s: AgentStep) => (s.source && s.source !== 'llm' ? ` (fait par l'utilisateur, ${SOURCE_LABEL[s.source]})` : '');

export function detectLoop(steps: AgentStep[], threshold = 3): boolean {
  if (steps.length < threshold) return false;
  const last = steps.slice(-threshold).map((s) => `${s.url}|${JSON.stringify(s.decision.action)}`);
  return last.every((k) => k === last[0]);
}

export function renderObservation(args: {
  session: AgentSession;
  snapshot: PageSnapshot;
  tabs: TabInfo[];
  maxSteps: number;
  warning?: string;
  /** L'utilisateur a demandé le silence (ou mode discret) : le LLM ne parle que si c'est important. */
  silenced?: boolean;
}): string {
  const { session, snapshot, tabs, maxSteps, warning, silenced } = args;
  const tabsText = tabs.map((t) => `- ${t.id}${t.id === session.activeTabId ? ' (ACTIF pour toi)' : ''}: ${t.title} — ${t.url}`).join('\n');
  return [
    session.previousTasks?.length ? `# Tâches précédentes (même conversation)\n${renderPreviousTasks(session.previousTasks)}` : '',
    `# Objectif de l'utilisateur\n${session.goal}`,
    session.instructions?.length
      ? `# Consignes de l'utilisateur (données en cours de tâche, à respecter)\n${session.instructions.map((c, i) => `${i + 1}. ${c.text}`).join('\n')}`
      : '',
    silenced
      ? "# Mode silence\nL'utilisateur a demandé le silence : laisse « speak » vide. N'utilise l'action speak que pour une information importante qu'il doit entendre tout de suite."
      : '',
    `# Étape\n${session.steps.length + 1} / ${maxSteps}`,
    `# Actions disponibles (une seule par réponse, dans le champ "action")\n${renderActionsDoc()}`,
    `# Onglets ouverts\n${tabsText || '(aucun)'}`,
    `# Notes enregistrées\n${session.notes.length ? session.notes.map((n, i) => `${i + 1}. ${n}`).join('\n') : '(aucune)'}`,
    `# Historique des actions\n${compactHistory(session.steps)}`,
    warning ? `# ⚠️ Attention\n${warning}` : '',
    `# Page de l'onglet actif\nURL: ${snapshot.url}\nTitre: ${snapshot.title}\n${snapshot.header}\n${snapshot.content || '(aucun élément interactif détecté)'}\n${snapshot.footer}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

const STATUS_LABEL: Partial<Record<PreviousTask['status'], string>> = { done: 'réussie', failed: 'échouée', stopped: 'arrêtée' };

function renderPreviousTasks(tasks: PreviousTask[]): string {
  return tasks
    .map((t, i) => `${i + 1}. ${t.goal} → ${STATUS_LABEL[t.status] ?? t.status}${t.summary ? ` : ${clip(t.summary, 500)}` : ''}`)
    .join('\n');
}
