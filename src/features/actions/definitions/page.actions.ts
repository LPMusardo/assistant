import { z } from 'zod';
import type { ActionContext } from '../action-context';
import { defineAction } from '../define-action';
import type { DomCommand } from '@/features/dom/page-driver';
import { fail } from '@/shared/result';
import { truncate } from '@/shared/text';

const index = z.number().int().nonnegative();

export const onActiveTab = (ctx: ActionContext, cmd: DomCommand) => {
  const tabId = ctx.session.activeTabId;
  if (tabId == null) return Promise.resolve(fail('Aucun onglet actif. Ouvre ou sélectionne un onglet.'));
  return ctx.dom.run(tabId, cmd);
};

export const click = defineAction({
  schema: z.object({ type: z.literal('click'), index }),
  category: 'page',
  label: 'Cliquer',
  llmDoc: '{"type":"click","index":N} — clique sur l’élément N',
  availability: 'manual-when-idle',
  changesPage: true,
  execute: (a, ctx) => onActiveTab(ctx, { kind: 'click', index: a.index }),
});

export const typeText = defineAction({
  schema: z.object({ type: z.literal('type'), index, text: z.string(), submit: z.boolean().optional() }),
  category: 'page',
  label: 'Saisir du texte',
  llmDoc: '{"type":"type","index":N,"text":"...","submit":true|false} — saisit du texte (submit=true appuie sur Entrée)',
  availability: 'manual-when-idle',
  changesPage: true,
  execute: (a, ctx) => onActiveTab(ctx, { kind: 'type', index: a.index, text: a.text, submit: a.submit }),
});

export const selectOption = defineAction({
  schema: z.object({ type: z.literal('select_option'), index, value: z.string() }),
  category: 'page',
  label: 'Choisir une option',
  llmDoc: '{"type":"select_option","index":N,"value":"texte de l’option"}',
  availability: 'manual-when-idle',
  changesPage: true,
  execute: (a, ctx) => onActiveTab(ctx, { kind: 'select_option', index: a.index, value: a.value }),
});

export const scroll = defineAction({
  schema: z.object({ type: z.literal('scroll'), direction: z.enum(['up', 'down']), amount: z.enum(['page', 'half']).optional() }),
  category: 'page',
  label: 'Faire défiler',
  llmDoc: '{"type":"scroll","direction":"down"|"up","amount":"page"|"half"}',
  availability: 'manual-when-idle',
  changesPage: true,
  manualFeedback: (a, outcome) => (outcome.success ? (a.direction === 'down' ? 'Je descends.' : 'Je remonte.') : outcome.message),
  execute: (a, ctx) => onActiveTab(ctx, { kind: 'scroll', direction: a.direction, amount: a.amount }),
});

export const pressKey = defineAction({
  schema: z.object({ type: z.literal('press_key'), key: z.string().min(1) }),
  category: 'page',
  label: 'Appuyer sur une touche',
  llmDoc: '{"type":"press_key","key":"Enter"|"Escape"|"Tab"|...}',
  availability: 'manual-when-idle',
  changesPage: true,
  execute: (a, ctx) => onActiveTab(ctx, { kind: 'press_key', key: a.key }),
});

/** Texte principal de la page, limité par Settings.llmMaxExtractChars. */
export async function extractActivePage(ctx: ActionContext) {
  const res = await onActiveTab(ctx, { kind: 'extract_content' });
  return { ...res, message: truncate(res.message, ctx.settings.llmMaxExtractChars, 'contenu restant non lu') };
}

export const extractContent = defineAction({
  schema: z.object({ type: z.literal('extract_content'), question: z.string().optional() }),
  category: 'page',
  label: 'Extraire le contenu',
  llmDoc: '{"type":"extract_content","question":"..."} — lit le texte principal de la page (fiche produit, article)',
  availability: 'manual-when-idle',
  manualFeedback: 'outcome',
  execute: (_a, ctx) => extractActivePage(ctx),
});
