/** Attend que le DOM arrête de muter (SPA, chargements async) — exécuté dans le content script. */
export function waitForDomIdle(quietMs = 500, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve) => {
    let quietTimer: ReturnType<typeof setTimeout>;
    const done = () => {
      observer.disconnect();
      clearTimeout(quietTimer);
      clearTimeout(hardTimer);
      resolve();
    };
    const observer = new MutationObserver(() => {
      clearTimeout(quietTimer);
      quietTimer = setTimeout(done, quietMs);
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
    quietTimer = setTimeout(done, quietMs);
    const hardTimer = setTimeout(done, timeoutMs);
  });
}
