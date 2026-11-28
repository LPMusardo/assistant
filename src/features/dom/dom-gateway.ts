import { browser } from 'wxt/browser';
import { domMessaging } from '@/shared/messaging/protocol';
import type { DomCommand, PageSnapshot } from './page-driver';
import { fail, errorMessage, type ActionOutcome } from '@/shared/result';
import { logger } from '@/shared/logger';

const CONTENT_SCRIPT_FILE = '/content-scripts/content.js';

/**
 * Côté background : parle au content script d'un onglet. Injecte le script à la volée si besoin
 * (onglets ouverts avant l'installation, pages restaurées…).
 */
export class DomGateway {
  async snapshot(tabId: number): Promise<PageSnapshot> {
    const tab = await browser.tabs.get(tabId);
    if (!(await this.ensureContentScript(tabId))) {
      return {
        url: tab.url ?? '',
        title: tab.title ?? '',
        header: 'Page non scriptable (page interne du navigateur, Web Store, PDF…).',
        content: '',
        footer: '',
        restricted: true,
      };
    }
    return domMessaging.sendMessage('getSnapshot', undefined, tabId);
  }

  async run(tabId: number, cmd: DomCommand): Promise<ActionOutcome> {
    if (!(await this.ensureContentScript(tabId))) return fail("Impossible d'agir sur cette page (page protégée).");
    try {
      return await domMessaging.sendMessage('runDom', cmd, tabId);
    } catch (e) {
      // Fréquent et normal : le clic a déclenché une navigation qui a détruit le content script.
      const msg = errorMessage(e);
      if (isNavigationError(msg)) {
        return { success: true, message: 'Action envoyée ; la page est en train de changer.' };
      }
      return fail(msg);
    }
  }

  /** Attend fin de chargement de l'onglet puis stabilisation du DOM. */
  async waitForSettle(tabId: number): Promise<void> {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const tab = await browser.tabs.get(tabId).catch(() => null);
      if (!tab) return;
      if (tab.status === 'complete') break;
      await delay(250);
    }
    if (await this.ensureContentScript(tabId)) {
      await domMessaging.sendMessage('waitForIdle', { quietMs: 500, timeoutMs: 4000 }, tabId).catch(() => undefined);
    }
  }

  private async ensureContentScript(tabId: number): Promise<boolean> {
    try {
      await domMessaging.sendMessage('ping', undefined, tabId);
      return true;
    } catch {
      try {
        await browser.scripting.executeScript({ target: { tabId }, files: [CONTENT_SCRIPT_FILE] });
        await domMessaging.sendMessage('ping', undefined, tabId);
        return true;
      } catch (e) {
        logger.warn('Injection content script impossible', tabId, errorMessage(e));
        return false;
      }
    }
  }
}

/**
 * Erreurs de messagerie qui signifient « la page a changé pendant l'action » (et non un échec).
 * Formulations Chrome selon le moment où la page meurt : « message port closed », « message channel
 * closed before a response was received », « The page keeping the extension port is moved into
 * back/forward cache, so the message channel is closed », « Receiving end does not exist »,
 * « Extension context invalidated ».
 */
export function isNavigationError(msg: string): boolean {
  return /message (port|channel) (is )?closed|back\/forward cache|Receiving end does not exist|context invalidated/i.test(msg);
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
