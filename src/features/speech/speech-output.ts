import type { Settings, TtsProviderId } from '@/shared/config';
import { normalize } from '@/features/triggers/voice/normalize';
import type { SpeechSynthesizer } from './synthesis/speech-synthesizer';

/** Ce dont les actions et l'agent ont besoin pour parler. */
export interface SpeechPort {
  /** enqueue=false interrompt ce qui est en cours. Résout quand la phrase est finie (ou interrompue). */
  speak(text: string, options?: { enqueue?: boolean }): Promise<void>;
  cancel(): void;
  /** Dernière phrase prononcée (pour « répète »). */
  readonly lastSpoken: string;
}

/** Après la fin d'une phrase, le micro peut encore en capter la fin pendant ce délai. */
const ECHO_TAIL_MS = 2_500;

/**
 * Sortie vocale unique du background : choisit le synthesizer selon les réglages (lus à chaque phrase, donc
 * une vitesse modifiée s'applique tout de suite), mémorise ce qui a été dit (répéter, filtre d'écho).
 */
export class SpeechOutput implements SpeechPort {
  private synth: SpeechSynthesizer | null = null;
  private synthId: TtsProviderId | null = null;
  private recent: { text: string; until: number }[] = [];
  private inFlight = 0;
  lastSpoken = '';

  constructor(
    private readonly getSettings: () => Promise<Settings>,
    private readonly createSynthesizer: (id: TtsProviderId) => SpeechSynthesizer,
    private readonly now: () => number = Date.now,
  ) {}

  get speaking() {
    return this.inFlight > 0;
  }

  async speak(text: string, { enqueue = true }: { enqueue?: boolean } = {}): Promise<void> {
    if (!text.trim()) return;
    const settings = await this.getSettings();
    const synth = this.synthFor(settings.ttsProvider);
    this.lastSpoken = text;
    const entry = { text: normalize(text), until: Number.POSITIVE_INFINITY };
    this.recent = [...this.recent.filter((r) => r.until > this.now()), entry];
    this.inFlight++;
    try {
      await synth.speak(text, { lang: settings.language, rate: settings.ttsRate, enqueue });
    } finally {
      this.inFlight--;
      entry.until = this.now() + ECHO_TAIL_MS;
    }
  }

  cancel(): void {
    this.synth?.cancel();
  }

  /** Le texte entendu fait-il partie de ce que l'assistant dit ou vient de dire ? */
  isEcho(heard: string): boolean {
    const said = normalize(heard);
    if (!said) return false;
    const now = this.now();
    return this.recent.some((r) => r.until > now && ` ${r.text} `.includes(` ${said} `));
  }

  private synthFor(id: TtsProviderId): SpeechSynthesizer {
    if (!this.synth || this.synthId !== id) {
      this.synth = this.createSynthesizer(id);
      this.synthId = id;
    }
    return this.synth;
  }
}
