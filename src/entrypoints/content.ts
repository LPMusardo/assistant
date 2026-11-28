import { domMessaging } from '@/shared/messaging/protocol';
import { createPageDriver } from '@/features/dom/driver-factory';
import { waitForDomIdle } from '@/features/dom/page-settle';
import type { DomCommand, PageDriver } from '@/features/dom/page-driver';

declare global {
  interface Window {
    __assistantContentLoaded?: boolean;
  }
}

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  main() {
    // Peut être injecté deux fois (manifest + scripting.executeScript) : on ne s'enregistre qu'une fois.
    if (window.__assistantContentLoaded) return;
    window.__assistantContentLoaded = true;

    const driver = createPageDriver();

    // Branchements du content script avec le background
    domMessaging.onMessage('ping', () => 'pong' as const);
    domMessaging.onMessage('getSnapshot', () => driver.getSnapshot());
    domMessaging.onMessage('runDom', ({ data }) => run(driver, data));
    domMessaging.onMessage('waitForIdle', ({ data }) => waitForDomIdle(data.quietMs, data.timeoutMs));
  },
});

function run(driver: PageDriver, cmd: DomCommand) {
  switch (cmd.kind) {
    case 'click':
      return driver.click(cmd.index);
    case 'type':
      return driver.type(cmd.index, cmd.text, cmd.submit);
    case 'select_option':
      return driver.selectOption(cmd.index, cmd.value);
    case 'scroll':
      return driver.scroll({ direction: cmd.direction, amount: cmd.amount });
    case 'press_key':
      return driver.pressKey(cmd.key);
    case 'extract_content':
      return driver.extractContent();
  }
}
