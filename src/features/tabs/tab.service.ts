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
    return tabs
      .filter((t) => t.id != null)
      .map((t) => ({ id: t.id!, title: t.title ?? '', url: t.url ?? '', active: !!t.active }));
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

export function normalizeUrl(url: string): string {
  const trimmed = url.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}
