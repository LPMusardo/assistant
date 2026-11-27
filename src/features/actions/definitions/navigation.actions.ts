import { z } from 'zod';
import type { ActionContext } from '../action-context';
import { defineAction } from '../define-action';
import { fail, ok } from '@/shared/result';

const SEARCH_URL = 'https://html.duckduckgo.com/html/?q=';

const withActiveTab = async (ctx: ActionContext, run: (tabId: number) => Promise<void>, done: string) => {
  if (ctx.session.activeTabId == null) return fail('Aucun onglet actif.');
  await run(ctx.session.activeTabId);
  return ok(done);
};

/** Charge l'URL dans l'onglet actif, ou dans un nouvel onglet (qui devient actif) s'il n'y en a pas. */
const loadInActiveTab = async (ctx: ActionContext, url: string): Promise<'navigated' | 'opened'> => {
  if (ctx.session.activeTabId == null) {
    ctx.session.activeTabId = await ctx.tabs.open(url, ctx.session.windowId);
    return 'opened';
  }
  await ctx.tabs.navigate(ctx.session.activeTabId, url);
  return 'navigated';
};

export const navigate = defineAction({
  schema: z.object({ type: z.literal('navigate'), url: z.string().min(1) }),
  category: 'navigation',
  label: 'Aller sur un site',
  llmDoc: '{"type":"navigate","url":"https://..."}',
  availability: 'manual-when-idle',
  changesPage: true,
  manualFeedback: (a, o) => (o.success ? `J’ouvre ${a.url}.` : o.message),
  async execute(a, ctx) {
    const how = await loadInActiveTab(ctx, a.url);
    return ok(how === 'opened' ? `Nouvel onglet ouvert sur ${a.url}.` : `Navigation vers ${a.url}.`);
  },
});

export const goBack = defineAction({
  schema: z.object({ type: z.literal('go_back') }),
  category: 'navigation',
  label: 'Page précédente',
  llmDoc: '{"type":"go_back"}',
  availability: 'manual-when-idle',
  changesPage: true,
  execute: (_a, ctx) => withActiveTab(ctx, (id) => ctx.tabs.goBack(id), 'Retour à la page précédente.'),
});

export const goForward = defineAction({
  schema: z.object({ type: z.literal('go_forward') }),
  category: 'navigation',
  label: 'Page suivante',
  llmDoc: '{"type":"go_forward"}',
  availability: 'manual-when-idle',
  changesPage: true,
  execute: (_a, ctx) => withActiveTab(ctx, (id) => ctx.tabs.goForward(id), 'Page suivante.'),
});

export const reload = defineAction({
  schema: z.object({ type: z.literal('reload') }),
  category: 'navigation',
  label: 'Recharger la page',
  llmDoc: '{"type":"reload"}',
  availability: 'manual-when-idle',
  changesPage: true,
  execute: (_a, ctx) => withActiveTab(ctx, (id) => ctx.tabs.reload(id), 'Page rechargée.'),
});

/** Recherche via la version HTML de DuckDuckGo (DOM simple, pas de bannière cookies). */
export const webSearch = defineAction({
  schema: z.object({ type: z.literal('web_search'), query: z.string().min(1) }),
  category: 'navigation',
  label: 'Recherche web',
  llmDoc: '{"type":"web_search","query":"..."} — recherche web dans l’onglet actif',
  availability: 'manual-when-idle',
  changesPage: true,
  manualFeedback: (a, o) => (o.success ? `Je cherche ${a.query}.` : o.message),
  async execute(a, ctx) {
    await loadInActiveTab(ctx, SEARCH_URL + encodeURIComponent(a.query));
    return ok(`Recherche web lancée : « ${a.query} ». Les résultats s'affichent dans l'onglet actif.`);
  },
});
