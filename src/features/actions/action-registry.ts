import { z } from 'zod';
import { actionTypeOf, type AnyActionDefinition, type AnyControlActionDefinition, type AnyLlmActionDefinition } from './define-action';
import * as page from './definitions/page.actions';
import * as nav from './definitions/navigation.actions';
import * as tabs from './definitions/tabs.actions';
import * as dialog from './definitions/dialog.actions';
import * as lifecycle from './definitions/lifecycle.actions';
import * as control from './definitions/control.actions';

/**
 * Registre unique des actions. Ajouter une action = l'écrire dans definitions/ (`defineLlmAction` ou
 * `defineControlAction`) puis l'ajouter à la liste correspondante ci-dessous — le typage refuse une action rangée dans
 * la mauvaise liste. La déclencher par la voix / un raccourci = l'ajouter au catalogue triggers/commands.ts.
 */

/** Actions proposées au LLM (chacune a un `llmDoc`). L'ordre est celui de la documentation envoyée au LLM. */
export const LLM_ACTIONS = [
  page.click,
  page.typeText,
  page.selectOption,
  page.scroll,
  page.pressKey,
  page.extractContent,
  nav.navigate,
  nav.goBack,
  nav.goForward,
  nav.reload,
  nav.webSearch,
  tabs.openTab,
  tabs.switchTab,
  tabs.closeTab,
  tabs.listTabs,
  dialog.saveNote,
  dialog.askUser,
  dialog.confirm,
  dialog.speak,
  lifecycle.done,
  lifecycle.failTask,
] as const satisfies readonly AnyLlmActionDefinition[];

/** Actions réservées aux déclencheurs humains (voix, clavier, boutons). */
export const CONTROL_ACTIONS = [
  tabs.cycleTab,
  control.startTask,
  control.reply,
  control.instructTask,
  control.stopTask,
  control.resumeTask,
  control.togglePause,
  control.silence,
  control.stopSpeaking,
  control.repeatLast,
  control.help,
  control.whereAmI,
  control.readPage,
  control.speechFaster,
  control.speechSlower,
  control.startDictation,
  control.dismiss,
  control.resetAssistant,
] as const satisfies readonly AnyControlActionDefinition[];

export const ALL_ACTIONS: readonly AnyActionDefinition[] = [...LLM_ACTIONS, ...CONTROL_ACTIONS];

const BY_TYPE = new Map<string, AnyActionDefinition>(ALL_ACTIONS.map((d) => [actionTypeOf(d), d]));
if (BY_TYPE.size !== ALL_ACTIONS.length) throw new Error('Deux actions ont le même type');

export const getAction = (type: string): AnyActionDefinition | undefined => BY_TYPE.get(type);

type SchemasOf<T extends readonly AnyActionDefinition[]> = { -readonly [K in keyof T]: T[K]['schema'] };

/** Union zod des actions que le LLM a le droit de demander (les actions de contrôle en sont exclues). */
export const AgentActionSchema = z.discriminatedUnion('type', LLM_ACTIONS.map((d) => d.schema) as unknown as SchemasOf<typeof LLM_ACTIONS>);

/** Documentation des actions, injectée dans l'observation envoyée au LLM (source unique : les définitions). */
export function renderActionsDoc(): string {
  return LLM_ACTIONS.map((d) => `- ${d.llmDoc}`).join('\n');
}
