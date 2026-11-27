export interface RecognitionResult {
  /** Position du segment dans la session de reconnaissance (partiels et final d'un segment partagent l'index). */
  index: number;
  text: string;
  isFinal: boolean;
}

export interface RecognitionHandlers {
  onResult(result: RecognitionResult): void;
  onError?(error: string): void;
  onEnd?(): void;
}

export interface RecognitionOptions {
  /** true : écoute continue (plusieurs segments) ; false : s'arrête après une phrase. */
  continuous: boolean;
}

/** Stratégie de reconnaissance vocale (exécutée dans le side panel : besoin du micro). */
export interface SpeechRecognizer {
  readonly id: string;
  readonly isSupported: boolean;
  start(lang: string, handlers: RecognitionHandlers, options?: RecognitionOptions): void;
  /** Termine proprement (le dernier segment est finalisé). */
  stop(): void;
  /** Coupe immédiatement, sans résultat. */
  abort(): void;
}
