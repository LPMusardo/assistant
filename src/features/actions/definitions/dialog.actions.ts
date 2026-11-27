import { z } from 'zod';
import { defineAction } from '../define-action';
import { fail, ok } from '@/shared/result';

const YES = /^(oui|ouais|ok|okay|d'accord|daccord|vas[- ]y|confirme|je confirme|valide|yes|go)\b/i;

export const askUser = defineAction({
  schema: z.object({ type: z.literal('ask_user'), question: z.string().min(1) }),
  category: 'dialog',
  label: 'Poser une question',
  llmDoc: '{"type":"ask_user","question":"..."} — information manquante : taille, couleur, budget, choix entre options',
  availability: 'llm-only',
  async execute(a, ctx) {
    const answer = await ctx.user.ask('ask', a.question, ctx.signal);
    return ok(`Réponse de l'utilisateur : « ${answer} »`);
  },
});

export const confirm = defineAction({
  schema: z.object({ type: z.literal('confirm'), summary: z.string().min(1) }),
  category: 'dialog',
  label: 'Demander une confirmation',
  llmDoc: '{"type":"confirm","summary":"..."} — demande un OUI explicite (obligatoire avant paiement / commande)',
  availability: 'llm-only',
  async execute(a, ctx) {
    const answer = await ctx.user.ask('confirm', `${a.summary} Je confirme ?`, ctx.signal);
    return YES.test(answer.trim())
      ? ok(`L'utilisateur a CONFIRMÉ (« ${answer} »). Tu peux exécuter l'action.`)
      : fail(`L'utilisateur a REFUSÉ (« ${answer} »). N'exécute pas l'action ; adapte-toi ou demande quoi faire.`);
  },
});

export const speak = defineAction({
  schema: z.object({ type: z.literal('speak'), text: z.string().min(1) }),
  category: 'dialog',
  label: 'Dire un message',
  llmDoc: '{"type":"speak","text":"..."}',
  availability: 'always',
  manualFeedback: 'none',
  async execute(a, ctx) {
    await ctx.user.say(a.text);
    return ok('Message lu à l’utilisateur.');
  },
});

export const saveNote = defineAction({
  schema: z.object({ type: z.literal('save_note'), content: z.string().min(1) }),
  category: 'dialog',
  label: 'Prendre une note',
  llmDoc: '{"type":"save_note","content":"..."} — mémorise une info (prix, caractéristiques) pour comparer entre sites',
  availability: 'llm-only',
  async execute(a, ctx) {
    ctx.session.notes.push(a.content);
    return ok(`Note enregistrée (${ctx.session.notes.length} au total).`);
  },
});
