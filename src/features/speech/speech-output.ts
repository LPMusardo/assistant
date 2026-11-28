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
 * Après la fin d'une phrase, l'assistant est encore considéré « en train de parler » pendant ce délai : le temps
 * que la reconnaissance finalise le segment où elle a capté la voix (haut-parleurs sans casque).
 */
const SPEAKING_TAIL_MS = 1_000;
/** Écho approximatif : part minimale des mots entendus présents dans une phrase récente de l'assistant. */
const ECHO_WORD_RATIO = 0.7;
const ECHO_MIN_WORDS = 3;

export interface SpeechOutputOptions {
  now?: () => number;
  /** Appelé pour chaque phrase prononcée (composition root : l'afficher dans le panneau). */
  onSpeak?: (text: string) => void;
}

/**
 * Sortie vocale unique du background : choisit le synthesizer selon les réglages (lus à chaque phrase, donc
 * une vitesse modifiée s'applique tout de suite), mémorise ce qui a été dit (répéter, filtre d'écho).
 */
export class SpeechOutput implements SpeechPort {
  private synth: SpeechSynthesizer | null = null;
  private synthId: TtsProviderId | null = null;
  private recent: { text: string; until: number }[] = [];
  private inFlight = 0;
  private lastEndedAt = Number.NEGATIVE_INFINITY;
  lastSpoken = '';

  private readonly now: () => number;
  private readonly onSpeak?: (text: string) => void;

  constructor(
    private readonly getSettings: () => Promise<Settings>,
    private readonly createSynthesizer: (id: TtsProviderId) => SpeechSynthesizer,
    options: SpeechOutputOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.onSpeak = options.onSpeak;
  }

  get speaking() {
    return this.inFlight > 0;
  }

  /** L'assistant parle, ou vient de finir (le micro peut encore être en train de transcrire sa voix). */
  get speakingNow() {
    return this.inFlight > 0 || this.now() < this.lastEndedAt + SPEAKING_TAIL_MS;
  }

  async speak(text: string, { enqueue = true }: { enqueue?: boolean } = {}): Promise<void> {
    if (!text.trim()) return;
    this.onSpeak?.(text);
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
      this.lastEndedAt = this.now();
      entry.until = this.lastEndedAt + ECHO_TAIL_MS;
    }
  }

  cancel(): void {
    this.synth?.cancel();
  }

  /**
   * Le texte entendu fait-il partie de ce que l'assistant dit ou vient de dire ? Tolère une transcription imparfaite
   * de sa propre voix (« 3 » entendu « trois », mot sauté…) : au-delà de quelques mots, il suffit que la plupart
   * soient dans une phrase récente.
   */
  isEcho(heard: string): boolean {
    const said = normalize(heard);
    if (!said) return false;
    const now = this.now();
    const words = said.split(' ');
    return this.recent.some((r) => {
      if (r.until <= now) return false;
      if (` ${r.text} `.includes(` ${said} `)) return true;
      if (words.length < ECHO_MIN_WORDS) return false;
      const spoken = new Set(r.text.split(' '));
      return words.filter((w) => spoken.has(w)).length / words.length >= ECHO_WORD_RATIO;
    });
  }

  private synthFor(id: TtsProviderId): SpeechSynthesizer {
    if (!this.synth || this.synthId !== id) {
      this.synth = this.createSynthesizer(id);
      this.synthId = id;
    }
    return this.synth;
  }
}
