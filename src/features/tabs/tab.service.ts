import { browser } from 'wxt/browser';

export interface TabInfo {
  id: number;
  title: string;
  url: string;
  active: boolean;
}

export class TabService {
  async list(windowId: number | null): Promise<TabInfo[]> {
    const tabs = await browser.tabs.query(windowId != null ? { windowId } : { currentWindow: true });
    return tabs.filter((t) => t.id != null).map((t) => ({ id: t.id!, title: t.title ?? '', url: t.url ?? '', active: !!t.active }));
  }

  async getActive(): Promise<{ tabId: number; windowId: number } | null> {
    const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
    return tab?.id != null ? { tabId: tab.id, windowId: tab.windowId } : null;
  }

  async open(url: string, windowId: number | null): Promise<number> {
    const tab = await browser.tabs.create({ url: normalizeUrl(url), active: true, ...(windowId != null && { windowId }) });
    return tab.id!;
  }

  async navigate(tabId: number, url: string): Promise<void> {
    await browser.tabs.update(tabId, { url: normalizeUrl(url) });
  }

  async switchTo(tabId: number): Promise<void> {
    const tab = await browser.tabs.update(tabId, { active: true });
    if (tab?.windowId != null) await browser.windows.update(tab.windowId, { focused: true });
  }

  async close(tabId: number): Promise<void> {
    await browser.tabs.remove(tabId);
  }

  async goBack(tabId: number): Promise<void> {
    await browser.tabs.goBack(tabId);
  }

  async goForward(tabId: number): Promise<void> {
    await browser.tabs.goForward(tabId);
  }

  async reload(tabId: number): Promise<void> {
    await browser.tabs.reload(tabId);
  }
}

/**
 * Complète « amazon.fr » en https://amazon.fr. En prod, refuse tout ce qui n'est pas http(s) (javascript:, file:,
 * data:, chrome://…) : l'URL vient du LLM, qui peut être manipulé par le texte d'une page (injection de prompt).
 * En dev, tous les schémas sont permis (fichiers locaux, pages de test…).
 */
export function normalizeUrl(url: string, { anyScheme = import.meta.env.DEV }: { anyScheme?: boolean } = {}): string {
  const trimmed = url.trim();
  const full = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^[^:/]+:\d+(?:[/?#]|$)/.test(trimmed) ? trimmed : `https://${trimmed}`;
  if (anyScheme) return full;
  const { protocol } = new URL(full);
  if (protocol !== 'https:' && protocol !== 'http:')
    throw new Error(`Adresse refusée (${protocol}) : seuls les sites web http(s) sont autorisés.`);
  return full;
}
