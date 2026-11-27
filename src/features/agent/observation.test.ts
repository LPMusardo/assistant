import { describe, expect, it } from 'vitest';
import type { AgentSession, AgentStep } from './agent-state';
import { compactHistory, detectLoop, renderObservation } from './observation';

const step = (index: number, action: AgentStep['decision']['action'], success = true): AgentStep => ({
  index,
  at: 0,
  tabId: 1,
  url: 'https://shop.test/',
  decision: { thought: `pensée ${index}`, action },
  outcome: { success, message: `résultat ${index}` },
});

describe('compactHistory', () => {
  it('résume les anciennes étapes et détaille les récentes', () => {
    const steps = Array.from({ length: 8 }, (_, i) => step(i + 1, { type: 'scroll', direction: 'down' }));
    const text = compactHistory(steps, 3);
    expect(text).toContain('(étapes anciennes résumées)');
    expect(text).toContain('#1 scroll(direction="down") → OK');
    expect(text).not.toContain('pensée 1');
    expect(text).toContain('pensée 8');
    expect(text).toContain('résultat 6');
  });

  it('ne coupe pas le résultat d’un extract_content (déjà limité à la source)', () => {
    const long = 'x'.repeat(3000);
    const s = { ...step(1, { type: 'extract_content' }), outcome: { success: true, message: long } };
    const c = { ...step(2, { type: 'click', index: 1 }), outcome: { success: true, message: long } };
    const text = compactHistory([s, c]);
    expect(text).toContain(long);
    expect(text.split(long).length - 1).toBe(1);
  });

  it('gère un historique vide', () => {
    expect(compactHistory([])).toMatch(/aucune action/);
  });
});

describe('detectLoop', () => {
  it('détecte 3 actions identiques consécutives sur la même page', () => {
    const steps = [1, 2, 3].map((i) => step(i, { type: 'click', index: 4 }));
    expect(detectLoop(steps)).toBe(true);
  });
  it('ignore des actions différentes', () => {
    const steps = [step(1, { type: 'click', index: 4 }), step(2, { type: 'click', index: 5 }), step(3, { type: 'click', index: 4 })];
    expect(detectLoop(steps)).toBe(false);
  });
});

describe('renderObservation', () => {
  it('contient objectif, onglets, notes et page', () => {
    const session: AgentSession = {
      id: 's',
      userId: 'u',
      goal: 'acheter des bottes 42',
      status: 'running',
      startedAt: 0,
      activeTabId: 7,
      windowId: 1,
      steps: [],
      notes: ['Fnac : 89 €'],
    };
    const text = renderObservation({
      session,
      snapshot: {
        url: 'https://shop.test',
        title: 'Shop',
        header: 'Page info',
        content: '[0]<button>Rechercher</button>',
        footer: '[End of page]',
      },
      tabs: [{ id: 7, title: 'Shop', url: 'https://shop.test', active: true }],
      maxSteps: 30,
      warning: 'attention',
    });
    expect(text).toContain('acheter des bottes 42');
    expect(text).toContain('7 (ACTIF pour toi)');
    expect(text).toContain('1. Fnac : 89 €');
    expect(text).toContain('[0]<button>Rechercher</button>');
    expect(text).toContain('# ⚠️ Attention\nattention');
    expect(text).toContain('1 / 30');
  });

  const base = {
    snapshot: { url: 'https://shop.test', title: 'Shop', header: '', content: '', footer: '' },
    tabs: [],
    maxSteps: 30,
  };
  it('liste les tâches précédentes de la conversation', () => {
    const session: AgentSession = {
      id: 's',
      userId: 'u',
      goal: 'ajoute-le au panier',
      status: 'running',
      startedAt: 0,
      activeTabId: null,
      windowId: null,
      steps: [],
      notes: [],
      previousTasks: [
        { goal: 'cherche des bottes', status: 'done', summary: 'Bottes Aigle à 89 €' },
        { goal: 'compare avec la Fnac', status: 'failed' },
      ],
    };
    const text = renderObservation({ ...base, session });
    expect(text).toContain(
      '# Tâches précédentes (même conversation)\n1. cherche des bottes → réussie : Bottes Aigle à 89 €\n2. compare avec la Fnac → échouée',
    );
    expect(text.indexOf('Tâches précédentes')).toBeLessThan(text.indexOf("Objectif de l'utilisateur"));
  });
  it('omet la section sans tâche précédente', () => {
    const session: AgentSession = {
      id: 's',
      userId: 'u',
      goal: 'g',
      status: 'running',
      startedAt: 0,
      activeTabId: null,
      windowId: null,
      steps: [],
      notes: [],
    };
    expect(renderObservation({ ...base, session })).not.toContain('Tâches précédentes');
  });
});
