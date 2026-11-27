import { storage } from 'wxt/utils/storage';
import { DEFAULT_TRIGGERS, type Triggers } from '@/features/triggers/commands';

export type SttProviderId = 'web-speech';
export type TtsProviderId = 'chrome-tts';
export type LlmProviderId = 'n8n-direct';
/** always-on : le micro écoute en permanence les commandes locales (panneau ouvert) ; push-to-talk : seulement sur demande. */
export type ListeningMode = 'always-on' | 'push-to-talk';

/** Bornes de Settings.ttsRate (réglages et commandes « plus vite » / « moins vite »). */
export const TTS_RATE_RANGE = { min: 0.5, max: 2.5, step: 0.1 } as const;

export interface Settings {
  llmProvider: LlmProviderId;
  /** URL du webhook n8n « decide-next-action » */
  n8nWebhookUrl: string;
  /** Valeur envoyée dans le header d'auth du webhook (Header Auth n8n). Vide = pas d'auth. */
  n8nAuthHeaderName: string;
  n8nAuthHeaderValue: string;
  sttProvider: SttProviderId;
  ttsProvider: TtsProviderId;
  language: string;
  ttsRate: number;
  maxSteps: number;
  /** Si true, l'assistant ne lit pas les étapes intermédiaires (l'utilisateur a déjà un lecteur d'écran). */
  quietMode: boolean;
  /** Après une tâche terminée (réussie ou échouée), demander la suivante et rouvrir le micro automatiquement. */
  autoListenAfterTask: boolean;
  /** Phrases vocales et raccourcis du panneau, par commande (voir features/triggers/commands.ts). */
  triggers: Triggers;
  listeningMode: ListeningMode;
  /**
   * Throttling des appels LLM (utile avec une clé gratuite à TPM/RPM limité). 0 = désactivé.
   * - llmMinIntervalMs : délai minimum entre deux appels consécutifs.
   * - llmMaxCallsPerMinute : nombre max d'appels sur une fenêtre glissante de 60 s.
   */
  llmMinIntervalMs: number;
  llmMaxCallsPerMinute: number;
  /**
   * Taille max (en caractères) du contenu de page envoyé au LLM à chaque étape. 0 = pas de limite.
   * Ordre de grandeur : ~4 caractères ≈ 1 token. C'est la plus grosse partie du prompt, mais pas la seule
   * (prompt système, historique, notes, onglets s'y ajoutent).
   */
  llmMaxPageChars: number;
  /**
   * Taille max (en caractères) du texte renvoyé par l'action extract_content (lecture d'une fiche produit,
   * d'un article…). Ce texte est renvoyé au LLM dans l'historique des étapes récentes. 0 = pas de limite.
   */
  llmMaxExtractChars: number;
}

export const DEFAULT_SETTINGS: Settings = {
  llmProvider: 'n8n-direct',
  n8nWebhookUrl: 'http://localhost:5678/webhook/agent-decide',
  n8nAuthHeaderName: 'X-Agent-Key',
  n8nAuthHeaderValue: '',
  sttProvider: 'web-speech',
  ttsProvider: 'chrome-tts',
  language: 'fr-FR',
  ttsRate: 1.1,
  maxSteps: 30,
  quietMode: false,
  autoListenAfterTask: true,
  triggers: DEFAULT_TRIGGERS,
  listeningMode: 'always-on',
  // Throttling actif par défaut en dev uniquement (clé API gratuite).
  llmMinIntervalMs: import.meta.env.DEV ? 4000 : 0,
  llmMaxCallsPerMinute: import.meta.env.DEV ? 3 : 0,
  llmMaxPageChars: import.meta.env.DEV ? 7_000 : 20_000,
  llmMaxExtractChars: import.meta.env.DEV ? 4_000 : 8_000,
};

export const settingsItem = storage.defineItem<Settings>('local:settings', {
  fallback: DEFAULT_SETTINGS,
});

/** Complète des réglages enregistrés avec les valeurs par défaut (y compris les actions ajoutées depuis). */
export function withDefaults(stored: Partial<Settings> | null | undefined): Settings {
  return { ...DEFAULT_SETTINGS, ...stored, triggers: { ...DEFAULT_TRIGGERS, ...stored?.triggers } };
}

export async function getSettings(): Promise<Settings> {
  return withDefaults(await settingsItem.getValue());
}
