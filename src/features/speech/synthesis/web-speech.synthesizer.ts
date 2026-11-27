import type { SpeakOptions, SpeechSynthesizer } from './speech-synthesizer';

/** SpeechSynthesisUtterance : alternative pour les pages extension (indisponible dans le service worker). */
export class WebSpeechSynthesizer implements SpeechSynthesizer {
  readonly id = 'web-speech';

  speak(text: string, { lang, rate, enqueue = false }: SpeakOptions): Promise<void> {
    if (!enqueue) speechSynthesis.cancel();
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang;
      u.rate = rate;
      u.onend = u.onerror = () => resolve();
      speechSynthesis.speak(u);
    });
  }

  cancel(): void {
    speechSynthesis.cancel();
  }
}
