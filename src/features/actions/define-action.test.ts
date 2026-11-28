import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineControlAction, defineLlmAction } from './define-action';
import { ok } from '@/shared/result';

/**
 * Les combinaisons incohérentes doivent être refusées à la compilation (`npm run compile`) :
 * chaque `@ts-expect-error` échoue si le typage se met à les accepter.
 */
const schema = z.object({ type: z.literal('test') });
const base = { schema, category: 'control', label: 'Test', execute: async () => ok('') } as const;

describe('defineLlmAction / defineControlAction', () => {
  it('refuse les combinaisons incohérentes', () => {
    // @ts-expect-error une action LLM sans llmDoc
    defineLlmAction({ ...base, human: 'when-idle' });
    // @ts-expect-error une commande humaine ne peut pas avoir de llmDoc
    defineControlAction({ ...base, llmDoc: 'doc', human: 'always' });
    // @ts-expect-error une commande humaine que personne ne pourrait déclencher
    defineControlAction({ ...base, human: 'never' });
    // @ts-expect-error changer la page alors qu'un humain peut agir pendant une étape du LLM
    defineLlmAction({ ...base, llmDoc: 'doc', human: 'always', changesPage: true });
    // @ts-expect-error un retour vocal manuel sur une action jamais déclenchée à la main
    defineLlmAction({ ...base, llmDoc: 'doc', human: 'never', manualFeedback: 'outcome' });
    expect(true).toBe(true);
  });

  it('accepte les combinaisons valides', () => {
    expect(defineLlmAction({ ...base, llmDoc: 'doc', human: 'never', changesPage: true }).human).toBe('never');
    expect(defineLlmAction({ ...base, llmDoc: 'doc', human: 'when-idle', changesPage: true }).changesPage).toBe(true);
    expect(defineControlAction({ ...base, human: 'always', manualFeedback: 'none' }).human).toBe('always');
  });
});
