import type { AgentRunner } from '@/features/agent/agent-runner';
import type { DomGateway } from '@/features/dom/dom-gateway';
import { limitSnapshot } from '@/features/dom/snapshot-limit';
import type { TabService } from '@/features/tabs/tab.service';
import type { Settings } from '@/shared/config';
import { agentMessaging } from '@/shared/messaging/protocol';

export interface PanelQueriesDeps {
  runner: Pick<AgentRunner, 'view'>;
  tabs: TabService;
  dom: DomGateway;
  getSettings(): Promise<Settings>;
}

/** Lectures demandées par le panneau / les options (pas des actions : rien n'est exécuté). */
export function registerPanelQueries({ runner, tabs, dom, getSettings }: PanelQueriesDeps): void {
  agentMessaging.onMessage('getAgentView', () => ({ session: runner.view() }));
  agentMessaging.onMessage('debugSnapshot', async () => {
    const active = await tabs.getActive();
    if (!active) throw new Error('Aucun onglet actif');
    // Même troncature que la boucle : le debug montre exactement ce que reçoit le LLM.
    return limitSnapshot(await dom.snapshot(active.tabId), (await getSettings()).llmMaxPageChars);
  });
}
