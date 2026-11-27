import type { RecognitionHandlers, RecognitionOptions, SpeechRecognizer } from './speech-recognizer';

// Types minimaux : l'API Web Speech n'est pas dans lib.dom de TypeScript.
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type Ctor = new () => SpeechRecognitionLike;

/**
 * Web Speech API de Chrome. Gratuit mais : l'audio part chez Google, et la permission micro doit avoir été
 * accordée une fois via la page onboarding (le side panel ne peut pas afficher le prompt lui-même).
 */
export class WebSpeechRecognizer implements SpeechRecognizer {
  readonly id = 'web-speech';
  private readonly Ctor: Ctor | undefined =
    (globalThis as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor }).SpeechRecognition ??
    (globalThis as unknown as { webkitSpeechRecognition?: Ctor }).webkitSpeechRecognition;
  private current: SpeechRecognitionLike | null = null;

  get isSupported() {
    return !!this.Ctor;
  }

  start(lang: string, handlers: RecognitionHandlers, { continuous }: RecognitionOptions = { continuous: false }): void {
    if (!this.Ctor) return handlers.onError?.('Reconnaissance vocale non supportée');
    this.current?.abort();
    const rec = new this.Ctor();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = continuous;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]!;
        const text = r[0].transcript.trim();
        if (text) handlers.onResult({ index: i, text, isFinal: r.isFinal });
      }
    };
    rec.onerror = (e) => handlers.onError?.(e.error);
    rec.onend = () => {
      if (this.current === rec) this.current = null;
      handlers.onEnd?.();
    };
    this.current = rec;
    rec.start();
  }

  stop(): void {
    this.current?.stop();
  }

  abort(): void {
    const rec = this.current;
    this.current = null;
    rec?.abort();
  }
}
