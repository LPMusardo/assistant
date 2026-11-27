export interface SpeakOptions {
  lang: string;
  rate: number;
  /** false = interrompt ce qui est en cours (défaut). */
  enqueue?: boolean;
}

/** Stratégie de synthèse vocale. Résout quand la phrase est finie (ou interrompue). */
export interface SpeechSynthesizer {
  readonly id: string;
  speak(text: string, options: SpeakOptions): Promise<void>;
  cancel(): void;
}
