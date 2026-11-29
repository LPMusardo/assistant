import type { ListeningMode } from '@/shared/config';
import type { Utterance } from '@/features/triggers/trigger';
import type { RecognitionResult, SpeechRecognizer } from './speech-recognizer';

export interface ListenerState {
  /** Écoute permanente active (commandes locales). */
  alwaysOn: boolean;
  /** Une demande est en cours de dictée (la prochaine phrase peut lancer une tâche). */
  dictating: boolean;
  partial: string;
}

export interface ListenerEvents {
  onUtterance(utterance: Utterance): void;
  onState(state: ListenerState): void;
  /** 'mic-permission' : micro refusé (pas de redémarrage automatique). */
  onError(error: string): void;
  /** Sons de repère début / fin de dictée. */
  onCue?(cue: 'start' | 'stop' | 'error'): void;
}

/** Une transcription partielle longue n'est pas une commande : inutile de l'envoyer au background. */
const MAX_PARTIAL_COMMAND_CHARS = 40;
const DICTATION_TIMEOUT_MS = 12_000;
/** Dictée en cours de phrase : on la garde ouverte au moins ce délai après le dernier mot entendu. */
const DICTATION_SPEECH_GRACE_MS = 4_000;
const MIN_RESTART_MS = 300;
const MAX_RESTART_MS = 10_000;
const FATAL_ERRORS = new Set(['not-allowed', 'service-not-allowed']);
const SILENT_ERRORS = new Set(['no-speech', 'aborted']);

/**
 * Gère le micro du panneau :
 * - always-on : reconnaissance continue, relancée automatiquement (Chrome l'arrête après un silence ou une coupure
 *   réseau). Les phrases partent en mode « command » ; après dictate(), la phrase suivante part en « dictation ».
 * - push-to-talk : le micro ne s'ouvre que sur dictate(), pour une phrase.
 */
export class VoiceListener {
  private run = 0;
  private active = false;
  private enabled = false;
  private dictating = false;
  /** Push-to-talk : dictée fermée, mais la phrase en cours va encore être finalisée (stop()) et reste une dictée. */
  private finishing = false;
  private partial = '';
  private restartDelay = MIN_RESTART_MS;
  private restartTimer: ReturnType<typeof setTimeout> | undefined;
  private dictationTimer: ReturnType<typeof setTimeout> | undefined;
  private dictationDeadline = 0;

  constructor(
    private readonly recognizer: SpeechRecognizer,
    private readonly events: ListenerEvents,
    private readonly options: { lang: string; mode: ListeningMode },
  ) {}

  get supported() {
    return this.recognizer.isSupported;
  }

  /** Démarre l'écoute permanente (no-op en push-to-talk). */
  start(): void {
    if (this.options.mode !== 'always-on' || !this.recognizer.isSupported) return;
    this.enabled = true;
    this.launch();
  }

  /** L'utilisateur veut faire une demande : la prochaine phrase finale sera traitée en dictée. */
  dictate(): void {
    if (!this.recognizer.isSupported) return;
    this.setDictating(true);
    // Session en cours (always-on) : on repart d'un segment neuf, pour qu'un bout de la voix de l'assistant capté
    // juste avant (haut-parleurs) ne soit pas finalisé comme dictée.
    if (this.active) this.recognizer.abort();
    this.launch();
  }

  stopDictation(): void {
    if (this.options.mode !== 'push-to-talk') return this.setDictating(false);
    this.finishing = this.dictating;
    this.setDictating(false);
    this.recognizer.stop();
  }

  dispose(): void {
    this.enabled = false;
    clearTimeout(this.restartTimer);
    clearTimeout(this.dictationTimer);
    this.recognizer.abort();
    this.active = false;
  }

  private launch(): void {
    clearTimeout(this.restartTimer);
    const runId = ++this.run;
    this.active = true;
    this.recognizer.start(
      this.options.lang,
      {
        onResult: (r) => runId === this.run && this.handleResult(runId, r),
        onError: (e) => runId === this.run && this.handleError(e),
        onEnd: () => runId === this.run && this.handleEnd(),
      },
      { continuous: this.options.mode === 'always-on' },
    );
  }

  private handleResult(runId: number, r: RecognitionResult) {
    this.restartDelay = MIN_RESTART_MS;
    const mode = this.dictating || this.finishing ? 'dictation' : 'command';
    const utterance: Utterance = { id: `${runId}:${r.index}`, text: r.text, isFinal: r.isFinal, mode };
    if (r.isFinal) {
      this.finishing = false;
      this.partial = r.text;
      this.events.onUtterance(utterance);
      if (this.dictating) this.setDictating(false);
      else this.emitState();
      return;
    }
    this.partial = r.text;
    // L'utilisateur parle encore : la fenêtre ne se ferme pas au milieu de sa phrase.
    if (this.dictating) this.extendDictation(DICTATION_SPEECH_GRACE_MS);
    this.emitState();
    if (r.text.length <= MAX_PARTIAL_COMMAND_CHARS) this.events.onUtterance(utterance);
  }

  private handleError(error: string) {
    if (SILENT_ERRORS.has(error)) return;
    if (FATAL_ERRORS.has(error)) {
      this.enabled = false;
      this.setDictating(false);
      this.events.onCue?.('error');
      this.events.onError('mic-permission');
      return;
    }
    // Erreur réseau / audio : on réessaie plus tard, de plus en plus espacé.
    this.restartDelay = Math.min(this.restartDelay * 2, MAX_RESTART_MS);
    if (this.dictating) {
      this.events.onCue?.('error');
      this.events.onError(`Reconnaissance vocale : ${error}`);
    }
  }

  private handleEnd() {
    this.active = false;
    this.finishing = false;
    if (this.options.mode === 'push-to-talk') this.setDictating(false);
    if (this.enabled) this.restartTimer = setTimeout(() => this.enabled && this.launch(), this.restartDelay);
    this.emitState();
  }

  /** Ouvrir la dictée rejoue toujours le bip et relance le délai, même si elle était déjà ouverte. */
  private setDictating(on: boolean) {
    if (!on && !this.dictating) return;
    this.dictating = on;
    clearTimeout(this.dictationTimer);
    if (on) {
      this.finishing = false;
      this.partial = '';
      this.dictationDeadline = 0;
      this.extendDictation(DICTATION_TIMEOUT_MS);
    }
    this.events.onCue?.(on ? 'start' : 'stop');
    this.emitState();
  }

  /** Repousse la fermeture de la dictée à dans `ms` au plus tôt (ne la rapproche jamais). */
  private extendDictation(ms: number) {
    const deadline = Date.now() + ms;
    if (deadline <= this.dictationDeadline) return;
    this.dictationDeadline = deadline;
    clearTimeout(this.dictationTimer);
    this.dictationTimer = setTimeout(() => this.stopDictation(), ms);
  }

  private emitState() {
    this.events.onState({ alwaysOn: this.enabled && this.options.mode === 'always-on', dictating: this.dictating, partial: this.partial });
  }
}
