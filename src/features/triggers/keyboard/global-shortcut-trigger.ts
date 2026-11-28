import { browser } from 'wxt/browser';
import type { ActionDispatcher } from '@/features/actions/action-dispatcher';
import type { PanelGateway } from '@/features/ui/panel-gateway';
import { findCommandByGlobalName, getCommand } from '../commands';

export interface GlobalShortcutDeps {
  dispatcher: Pick<ActionDispatcher, 'dispatch'>;
  panel: Pick<PanelGateway, 'connected'>;
}

/** Déclencheur « clavier global » : commands du manifest (générées depuis le catalogue). */
export function registerGlobalShortcuts({ dispatcher, panel }: GlobalShortcutDeps): void {
  browser.commands.onCommand.addListener((name, tab) => {
    const id = findCommandByGlobalName(name);
    if (!id) return;
    const command = getCommand(id);
    // Ouvrir le panneau doit se faire tout de suite (geste utilisateur), avant tout await.
    if (command.opensPanel && !panel.connected && tab?.windowId != null) void browser.sidePanel.open({ windowId: tab.windowId });
    void dispatcher.dispatch({ type: command.request.type, args: command.request.args, source: 'keyboard' });
  });
}
