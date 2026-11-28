import { z } from 'zod';
import { defineAction } from '../define-action';
import { fail, ok } from '@/shared/result';

export const openTab = defineAction({
  schema: z.object({ type: z.literal('open_tab'), url: z.string().min(1) }),
  category: 'tabs',
  label: 'Ouvrir un onglet',
  llmDoc: '{"type":"open_tab","url":"https://..."}',
  availability: 'manual-when-idle',
  changesPage: true,
  async execute(a, ctx) {
    const id = await ctx.tabs.open(a.url, ctx.session.windowId);
    ctx.session.activeTabId = id;
    return ok(`Onglet ${id} ouvert sur ${a.url} et devenu l'onglet actif.`);
  },
});

export const switchTab = defineAction({
  schema: z.object({ type: z.literal('switch_tab'), tabId: z.number().int() }),
  category: 'tabs',
  label: 'Changer d’onglet',
  llmDoc: '{"type":"switch_tab","tabId":N}',
  availability: 'manual-when-idle',
  changesPage: true,
  async execute(a, ctx) {
    await ctx.tabs.switchTo(a.tabId);
    ctx.session.activeTabId = a.tabId;
    return ok(`Onglet actif : ${a.tabId}.`);
  },
});

export const closeTab = defineAction({
  schema: z.object({ type: z.literal('close_tab'), tabId: z.number().int().optional() }),
  category: 'tabs',
  label: 'Fermer un onglet',
  llmDoc: '{"type":"close_tab","tabId":N} — sans tabId : ferme l’onglet actif',
  availability: 'manual-when-idle',
  changesPage: true,
  manualFeedback: (_a, o) => (o.success ? 'Onglet fermé.' : o.message),
  async execute(a, ctx) {
    const tabId = a.tabId ?? ctx.session.activeTabId;
    if (tabId == null) return fail('Aucun onglet à fermer.');
    await ctx.tabs.close(tabId);
    if (ctx.session.activeTabId === tabId) {
      const active = (await ctx.tabs.list(ctx.session.windowId)).find((t) => t.active);
      ctx.session.activeTabId = active?.id ?? null;
    }
    return ok(`Onglet ${tabId} fermé. Onglet actif : ${ctx.session.activeTabId ?? 'aucun'}.`);
  },
});

export const listTabs = defineAction({
  schema: z.object({ type: z.literal('list_tabs') }),
  category: 'tabs',
  label: 'Lister les onglets',
  llmDoc: '{"type":"list_tabs"}',
  availability: 'always',
  manualFeedback: 'outcome',
  async execute(_a, ctx) {
    const tabs = await ctx.tabs.list(ctx.session.windowId);
    // Pour le LLM : ids et URL. Pour une oreille humaine : les titres, numérotés.
    if (ctx.source === 'llm') {
      return ok(tabs.map((t) => `${t.id}: ${t.title} — ${t.url}${t.id === ctx.session.activeTabId ? ' (actif)' : ''}`).join('\n'));
    }
    const lines = tabs.map((t, i) => `${i + 1}, ${t.title || 'sans titre'}${t.active ? ' (onglet actuel)' : ''}`);
    return ok(`${tabs.length} onglet${tabs.length > 1 ? 's' : ''} : ${lines.join('. ')}.`);
  },
});

/** Onglet suivant / précédent (commande humaine : un humain ne connaît pas les ids d'onglets). */
export const cycleTab = defineAction({
  schema: z.object({ type: z.literal('cycle_tab'), direction: z.enum(['next', 'previous']) }),
  category: 'tabs',
  label: 'Onglet suivant / précédent',
  availability: 'manual-when-idle',
  changesPage: true,
  manualFeedback: 'outcome',
  async execute(a, ctx) {
    const tabs = await ctx.tabs.list(ctx.session.windowId);
    if (tabs.length < 2) return fail('Il n’y a qu’un seul onglet.');
    const current = Math.max(
      0,
      tabs.findIndex((t) => t.id === (ctx.session.activeTabId ?? -1) || (ctx.session.activeTabId == null && t.active)),
    );
    const target = tabs[(current + (a.direction === 'next' ? 1 : -1) + tabs.length) % tabs.length]!;
    await ctx.tabs.switchTo(target.id);
    ctx.session.activeTabId = target.id;
    return ok(`Onglet : ${target.title || target.url}.`);
  },
});
