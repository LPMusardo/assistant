import { z } from 'zod';
import { defineAction } from '../define-action';
import { fail, ok } from '@/shared/result';

/** Fin de tâche : la boucle agent finalise la session (résumé lu à voix haute). */
export const done = defineAction({
  schema: z.object({ type: z.literal('done'), summary: z.string() }),
  category: 'lifecycle',
  label: 'Terminer',
  llmDoc: '{"type":"done","summary":"..."}',
  availability: 'llm-only',
  execute: async (a) => ok(a.summary),
});

export const failTask = defineAction({
  schema: z.object({ type: z.literal('fail'), reason: z.string() }),
  category: 'lifecycle',
  label: 'Abandonner',
  llmDoc: '{"type":"fail","reason":"..."}',
  availability: 'llm-only',
  execute: async (a) => fail(a.reason),
});
