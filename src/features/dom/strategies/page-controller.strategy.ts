import { PageController } from '@page-agent/page-controller';
import { Readability } from '@mozilla/readability';
import type { PageDriver, PageSnapshot, ScrollRequest } from '../page-driver';
import { errorMessage, fail, ok, type ActionOutcome } from '@/shared/result';

/**
 * Stratégie par défaut : délègue extraction + actions à @page-agent/page-controller (MIT, alibaba/page-agent).
 * Les index renvoyés par getSnapshot() sont ceux attendus par click/type/selectOption.
 */
export class PageControllerDriver implements PageDriver {
  readonly id = 'page-controller';
  private readonly controller = new PageController({
    enableMask: false, // pas de masque visuel : inutile pour des utilisateurs malvoyants
    viewportExpansion: 0,
    includeAttributes: ['aria-label', 'placeholder', 'name', 'type', 'value', 'role', 'title', 'alt', 'href', 'checked', 'selected'],
  });

  async getSnapshot(): Promise<PageSnapshot> {
    const state = await this.controller.getBrowserState();
    await this.controller.cleanUpHighlights();
    return {
      url: state.url,
      title: state.title,
      header: state.header,
      content: state.content, // tronqué côté background selon Settings.llmMaxPageChars
      footer: state.footer,
    };
  }

  click(index: number) {
    return this.safe(() => this.controller.clickElement(index));
  }

  async type(index: number, text: string, submit?: boolean): Promise<ActionOutcome> {
    const res = await this.safe(() => this.controller.inputText(index, text));
    if (!res.success || !submit) return res;
    const submitted = await this.pressKey('Enter');
    return ok(`${res.message} ${submitted.message}`);
  }

  selectOption(index: number, value: string) {
    return this.safe(() => this.controller.selectOption(index, value));
  }

  scroll({ direction, amount = 'page' }: ScrollRequest) {
    return this.safe(() => this.controller.scroll({ down: direction === 'down', numPages: amount === 'half' ? 0.5 : 1 }));
  }

  async pressKey(key: string): Promise<ActionOutcome> {
    const target = (document.activeElement as HTMLElement | null) ?? document.body;
    const init: KeyboardEventInit = { key, code: keyToCode(key), bubbles: true, cancelable: true };
    const notCancelled = target.dispatchEvent(new KeyboardEvent('keydown', init));
    target.dispatchEvent(new KeyboardEvent('keypress', init));
    target.dispatchEvent(new KeyboardEvent('keyup', init));
    // Les events synthétiques ne déclenchent pas l'action native : on soumet le formulaire nous-mêmes.
    if (key === 'Enter' && notCancelled && target instanceof HTMLInputElement && target.form) {
      target.form.requestSubmit();
      return ok('Touche Entrée envoyée, formulaire soumis.');
    }
    return ok(`Touche ${key} envoyée sur <${target.tagName.toLowerCase()}>.`);
  }

  async extractContent(): Promise<ActionOutcome> {
    try {
      const article = new Readability(document.cloneNode(true) as Document).parse();
      const text = (article?.textContent ?? document.body.innerText)
        .replace(/\s+\n/g, '\n')
        .replace(/[ \t]+/g, ' ')
        .trim();
      const title = article?.title ? `Titre: ${article.title}\n` : '';
      return ok(title + text); // tronqué côté background selon Settings.llmMaxExtractChars
    } catch (e) {
      return fail(`Extraction impossible: ${errorMessage(e)}`);
    }
  }

  private async safe(fn: () => Promise<ActionOutcome>): Promise<ActionOutcome> {
    try {
      // Pas de updateTree() ici : les index doivent rester ceux du dernier snapshot vu par le LLM.
      return await fn();
    } catch (e) {
      return fail(errorMessage(e));
    } finally {
      await this.controller.cleanUpHighlights().catch(() => undefined);
    }
  }
}

function keyToCode(key: string): string {
  if (key.length === 1) return /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : key;
  return key;
}
