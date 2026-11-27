import { browser } from 'wxt/browser';
import type { SpeakOptions, SpeechSynthesizer } from './speech-synthesizer';

/** chrome.tts : utilisable depuis le service worker, voix système + voix Google. */
export class ChromeTtsSynthesizer implements SpeechSynthesizer {
  readonly id = 'chrome-tts';

  speak(text: string, { lang, rate, enqueue = false }: SpeakOptions): Promise<void> {
    return new Promise((resolve) => {
      browser.tts.speak(text, {
        lang,
        rate,
        enqueue,
        onEvent: (event) => {
          if (['end', 'interrupted', 'cancelled', 'error'].includes(event.type)) resolve();
        },
      });
    });
  }

  cancel(): void {
    browser.tts.stop();
  }
}
