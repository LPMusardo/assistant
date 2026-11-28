import { z } from 'zod';
import { defineLlmAction } from '../define-action';
import { fail, ok } from '@/shared/result';

/** Fin de tâche : la boucle agent finalise la session (résumé lu à voix haute). */
export const done = defineLlmAction({
  schema: z.object({ type: z.literal('done'), summary: z.string() }),
  category: 'lifecycle',
  label: 'Terminer',
  llmDoc: '{"type":"done","summary":"..."}',
  human: 'never',
  execute: async (a) => ok(a.summary),
});

export const failTask = defineLlmAction({
  schema: z.object({ type: z.literal('fail'), reason: z.string() }),
  category: 'lifecycle',
  label: 'Abandonner',
  llmDoc: '{"type":"fail","reason":"..."}',
  human: 'never',
  execute: async (a) => fail(a.reason),
});
