import { describe, expect, it } from 'vitest';
import { ALL_ACTIONS, AgentActionSchema, CONTROL_ACTIONS, LLM_ACTIONS, getAction, renderActionsDoc } from './action-registry';
import { actionTypeOf } from './define-action';
import { COMMAND_IDS, COMMANDS } from '@/features/triggers/commands';

describe('action registry', () => {
  it('chaque action exposée au LLM est documentée, aucune action de contrôle ne l’est', () => {
    for (const d of LLM_ACTIONS) expect(d.llmDoc, actionTypeOf(d)).toBeTruthy();
    for (const d of CONTROL_ACTIONS) expect('llmDoc' in d && d.llmDoc, actionTypeOf(d)).toBeFalsy();
  });

  it('la doc envoyée au LLM liste toutes ses actions', () => {
    const doc = renderActionsDoc();
    for (const d of LLM_ACTIONS) expect(doc).toContain(`"type":"${actionTypeOf(d)}"`);
    expect(doc).not.toContain('stop_task');
  });

  it('le LLM ne peut pas demander une action de contrôle', () => {
    expect(AgentActionSchema.safeParse({ type: 'stop_task' }).success).toBe(false);
    expect(AgentActionSchema.safeParse({ type: 'click', index: 1 }).success).toBe(true);
  });

  it('chaque commande du catalogue pointe vers une action existante avec des arguments valides', () => {
    for (const id of COMMAND_IDS) {
      const { request } = COMMANDS[id];
      const def = getAction(request.type);
      expect(def, `${id} → ${request.type}`).toBeDefined();
      if ('argument' in COMMANDS[id]) continue; // l'argument vient de la phrase dite
      const args = 'args' in request ? request.args : {};
      expect(def!.schema.safeParse({ ...args, type: request.type }).success, id).toBe(true);
    }
  });

  it('une action qui change la page n’est jamais déclenchable à la main pendant que l’agent agit', () => {
    // Sinon le dispatcher journaliserait une étape « fait par l'utilisateur » au milieu d'une étape du LLM.
    for (const d of ALL_ACTIONS) if (d.changesPage) expect(d.availability, actionTypeOf(d)).not.toBe('always');
  });

  it('types uniques', () => {
    expect(new Set(ALL_ACTIONS.map(actionTypeOf)).size).toBe(ALL_ACTIONS.length);
  });
});
