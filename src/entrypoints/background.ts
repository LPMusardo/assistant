import { browser } from 'wxt/browser';
import { AgentRunner } from '@/features/agent/agent-runner';
import type { AgentSession } from '@/features/agent/agent-state';
import { ActionDispatcher } from '@/features/actions/action-dispatcher';
import { DomGateway } from '@/features/dom/dom-gateway';
import { TabService } from '@/features/tabs/tab.service';
import { createLlmProvider } from '@/features/llm/llm-factory';
import { SpeechOutput } from '@/features/speech/speech-output';
import { createSynthesizer } from '@/features/speech/synthesis/synthesizer-factory';
import { getHistoryRepository } from '@/features/session/history/history-factory';
import { getOrCreateUserId } from '@/features/session/user-id';
import { registerGlobalShortcuts } from '@/features/triggers/keyboard/global-shortcut-trigger';
import { registerPanelTrigger } from '@/features/triggers/panel/panel-trigger';
import { registerVoiceTrigger } from '@/features/triggers/voice/voice-trigger';
import { PanelGateway } from '@/features/ui/panel-gateway';
import { registerPanelQueries } from '@/features/ui/panel-queries';
import { getSettings } from '@/shared/config';

export default defineBackground(() => {
  // Créations des services utilisés pour la boucle agentique (le coeur de l'assistant)
  // Et création de la boucle agentique (runner)
  const panel = new PanelGateway((): AgentSession | null => runner.view());
  const speech = new SpeechOutput(getSettings, createSynthesizer, { onSpeak: (text) => panel.emit({ type: 'speak', text }) }); // Tout ce qui est prononcé est aussi affiché dans le panneau.
  const tabs = new TabService();
  const dom = new DomGateway();
  const dispatcher = new ActionDispatcher({ dom, tabs, speech, getSettings, panel });
  const runner = new AgentRunner({
    dom,
    tabs,
    executor: dispatcher,
    history: getHistoryRepository(),
    speech,
    getSettings,
    createLlm: createLlmProvider,
    getUserId: getOrCreateUserId,
    panel,
  });
  dispatcher.attachAgent(runner); // attach pour éviter les cycles de dépendances entre le dispatcher et le runner (le dispatcher a besoin du runner pour certaines actions, et le runner a besoin du dispatcher pour exécuter les actions)

  // Branchements du background avec les autres parties de l'extension (panneau, chrome)
  panel.start();
  registerPanelTrigger(dispatcher);
  registerVoiceTrigger({ dispatcher, speech, currentSession: () => runner.view(), getSettings });
  registerGlobalShortcuts({ dispatcher, panel });
  registerPanelQueries({ runner, tabs, dom, getSettings });

  // Initialisation
  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    await getOrCreateUserId();
    if (reason === 'install') await browser.tabs.create({ url: browser.runtime.getURL('/onboarding.html') });
  });
  void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  void runner.restoreCheckpoint();
});
