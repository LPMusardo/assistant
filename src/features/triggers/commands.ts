/**
 * Catalogue des commandes : QUELLE action (+ arguments fixes) déclencher, et PAR QUOI par défaut
 * (phrases vocales, raccourci dans le panneau, raccourci global Chrome).
 *
 * - Les actions elles-mêmes (le « quoi ») sont dans features/actions/definitions.
 * - Les phrases et raccourcis du panneau sont réglables par l'utilisateur (Settings.triggers).
 * - Les raccourcis globaux sont des `commands` du manifest (générés depuis ce fichier dans wxt.config.ts) ;
 *   seul Chrome peut les modifier (chrome://extensions/shortcuts).
 *
 * ⚠️ Ce fichier est aussi importé par wxt.config.ts (Node) : pas d'import runtime avec l'alias « @/ ».
 */

export type CommandCategory = 'control' | 'speech' | 'page' | 'navigation' | 'tabs' | 'conversation';

/** État de l'agent dans lequel une commande vocale est reconnue. */
export type AgentStateFilter = 'any' | 'active' | 'idle' | 'running' | 'paused' | 'not-running';

export interface Trigger {
  /** Phrases vocales (sans tenir compte des accents, majuscules et de la ponctuation). */
  voice: string[];
  /** Raccourci quand le panneau a le focus, ex. "Shift+Escape". Vide = aucun. */
  panelKey: string;
}

export interface CommandArgument {
  name: string;
  /** Aide affichée dans les réglages, ex. « suivi de ce qu'il faut chercher ». */
  hint: string;
  /** Transforme la fin de la phrase (texte brut) en valeur ; null = la phrase ne correspond pas. */
  parse(raw: string): string | null;
}

export interface CommandDefinition {
  label: string;
  description: string;
  category: CommandCategory;
  /** Action déclenchée (type + arguments fixes). */
  request: { type: string; args?: Record<string, unknown> };
  /** La phrase dite est complétée par un argument (ex. « recherche web » + requête). */
  argument?: CommandArgument;
  voice: {
    /** exact : la phrase entière doit correspondre ; prefix : la phrase doit COMMENCER par l'une des phrases. */
    match: 'exact' | 'prefix';
    /** Déclenchée dès la transcription partielle (réactivité maximale : stop, silence). */
    onPartial?: boolean;
    /** Modes d'écoute où la commande est reconnue. Défaut : les deux. */
    modes?: ('command' | 'dictation')[];
    when?: AgentStateFilter;
    /**
     * Interruption : reconnue même pendant que l'assistant parle (seules ces commandes le sont), y compris en fin
     * de transcription (« …texte de l'assistant stop »), car sans casque le micro capte aussi la voix.
     */
    bargeIn?: boolean;
  };
  defaults: Trigger;
  /** Raccourci global Chrome (manifest `commands`). Chrome n'accepte que 4 `suggestedKey`. */
  global?: { name: string; suggestedKey?: string };
  /** Le raccourci global doit ouvrir le panneau s'il est fermé (accès au micro). */
  opensPanel?: boolean;
}

const rest = (raw: string) => raw.replace(/[.!?]+$/, '').trim() || null;

const domain = (raw: string) => {
  const url = raw
    .toLowerCase()
    .replace(/\s+(?:point|dot)\s+/g, '.')
    .replace(/\s+/g, '')
    .replace(/[.!?]+$/, '');
  return /^(?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?$/.test(url) ? url : null;
};

const voice = (phrases: string[], panelKey = ''): Trigger => ({ voice: phrases, panelKey });

/** Mot d'appel : seul, ouvre la dictée ; suivi d'une demande, lance la tâche (commande task). */
const ASSISTANT_PHRASES = ['assistant', 'ok assistant', 'dis assistant', 'hey assistant'];

export const COMMANDS = {
  // --- Contrôle de la tâche ---
  dictate: {
    label: 'Parler à l’assistant',
    description: 'Ouvre le micro pour une demande (lancer une tâche, répondre, donner une consigne pendant une pause).',
    category: 'control',
    request: { type: 'start_dictation' },
    // Pas onPartial : le début de « assistant, achète… » ouvrirait la dictée et couperait la phrase (commande task).
    // Aussi en pause (dicter une consigne) et pendant une question.
    voice: { match: 'exact', when: 'not-running' },
    defaults: voice(ASSISTANT_PHRASES),
    global: { name: 'toggle-listening', suggestedKey: 'Alt+Shift+V' },
    opensPanel: true,
  },
  stop: {
    label: 'Arrêter la tâche',
    description: 'Arrête la tâche en cours (ou coupe la voix s’il n’y en a pas).',
    category: 'control',
    request: { type: 'stop_task' },
    voice: { match: 'prefix', onPartial: true, bargeIn: true },
    defaults: voice(['stop', 'stoppe', 'arrête', 'arrêter', 'annule', 'annuler'], 'Escape'),
    global: { name: 'stop-agent', suggestedKey: 'Alt+Shift+S' },
  },
  pause: {
    label: 'Pause',
    description: 'Met la tâche en pause après l’étape en cours (vous pouvez alors naviguer vous-même). Le raccourci reprend aussi.',
    category: 'control',
    request: { type: 'toggle_pause' },
    voice: { match: 'exact', when: 'running', bargeIn: true },
    defaults: voice(['pause', 'attends', 'mets en pause', 'fais une pause']),
    global: { name: 'pause-agent', suggestedKey: 'Alt+Shift+P' },
  },
  resume: {
    label: 'Reprendre',
    description: 'Reprend une tâche en pause.',
    category: 'control',
    request: { type: 'resume_task' },
    voice: { match: 'exact', when: 'paused' },
    defaults: voice(['reprends', 'continue', 'vas-y', 'on reprend']),
    global: { name: 'resume-agent' },
  },
  dismiss: {
    label: 'C’est tout',
    description: 'Termine la conversation sans lancer de tâche.',
    category: 'conversation',
    request: { type: 'dismiss' },
    voice: { match: 'exact', modes: ['dictation'], when: 'idle' },
    defaults: voice([
      'non',
      'non merci',
      'merci',
      'merci c’est tout',
      'c’est tout',
      'c’est tout merci',
      'ce sera tout',
      'rien',
      'plus rien',
      'rien d’autre',
      'non rien',
      'au revoir',
      'à plus tard',
      'plus tard',
      'ça ira',
      'c’est bon',
      'j’ai fini',
      'terminé',
      'terminée',
    ]),
  },

  reset: {
    label: 'Tout effacer',
    description: 'Abandonne la tâche en cours et efface tout l’historique (les réglages sont conservés).',
    category: 'control',
    request: { type: 'reset' },
    // Pas de phrase par défaut : bouton du panneau et raccourci clavier seulement (phrases ajoutables dans les réglages).
    voice: { match: 'exact' },
    defaults: voice([], 'Alt+Shift+Backspace'),
    global: { name: 'reset-assistant' },
  },

  // --- Voix ---
  silence: {
    label: 'Silence',
    description: 'Coupe la voix et ne lit plus les étapes jusqu’à la fin de la tâche (questions et résultat restent lus).',
    category: 'speech',
    request: { type: 'silence' },
    voice: { match: 'prefix', onPartial: true, bargeIn: true },
    defaults: voice(['silence', 'tais-toi', 'chut', 'moins de bla-bla'], 'Shift+Escape'),
    global: { name: 'silence-agent', suggestedKey: 'Alt+Shift+M' },
  },
  repeat: {
    label: 'Répéter',
    description: 'Répète la dernière phrase (ou la question en attente).',
    category: 'speech',
    request: { type: 'repeat_last' },
    voice: { match: 'exact' },
    defaults: voice(['répète', 'tu peux répéter', 'peux-tu répéter', 'pardon', 'quoi']),
    global: { name: 'repeat-last' },
  },
  faster: {
    label: 'Parler plus vite',
    description: 'Accélère la voix.',
    category: 'speech',
    request: { type: 'speech_faster' },
    voice: { match: 'exact' },
    defaults: voice(['parle plus vite', 'plus vite', 'accélère']),
    global: { name: 'speech-faster' },
  },
  slower: {
    label: 'Parler moins vite',
    description: 'Ralentit la voix.',
    category: 'speech',
    request: { type: 'speech_slower' },
    voice: { match: 'exact' },
    defaults: voice(['parle moins vite', 'parle plus lentement', 'moins vite', 'plus lentement', 'ralentis']),
    global: { name: 'speech-slower' },
  },
  help: {
    label: 'Aide',
    description: 'Liste les commandes vocales disponibles.',
    category: 'speech',
    request: { type: 'help' },
    voice: { match: 'exact' },
    defaults: voice(['aide', 'au secours', 'quelles commandes', 'liste des commandes', 'qu’est-ce que je peux dire']),
    global: { name: 'help' },
  },

  // --- Page ---
  whereAmI: {
    label: 'Où suis-je ?',
    description: 'Lit le titre et le site de la page actuelle.',
    category: 'page',
    request: { type: 'where_am_i' },
    voice: { match: 'exact' },
    defaults: voice(['où suis-je', 'où je suis', 'sur quelle page', 'sur quelle page je suis', 'c’est quelle page']),
    global: { name: 'where-am-i' },
  },
  readPage: {
    label: 'Lire la page',
    description: 'Lit le contenu principal de la page (article, fiche produit).',
    category: 'page',
    request: { type: 'read_page' },
    voice: { match: 'exact', when: 'not-running' },
    defaults: voice(['lis la page', 'lis-moi la page', 'lis moi la page', 'lecture de la page', 'lis le contenu']),
    global: { name: 'read-page' },
  },
  scrollDown: {
    label: 'Descendre',
    description: 'Fait défiler la page vers le bas.',
    category: 'page',
    request: { type: 'scroll', args: { direction: 'down' } },
    voice: { match: 'exact', when: 'not-running' },
    defaults: voice(['descends', 'plus bas', 'défile vers le bas', 'fais défiler', 'en bas']),
    global: { name: 'scroll-down' },
  },
  scrollUp: {
    label: 'Remonter',
    description: 'Fait défiler la page vers le haut.',
    category: 'page',
    request: { type: 'scroll', args: { direction: 'up' } },
    voice: { match: 'exact', when: 'not-running' },
    defaults: voice(['monte', 'remonte', 'plus haut', 'défile vers le haut', 'en haut']),
    global: { name: 'scroll-up' },
  },

  // --- Navigation ---
  goBack: {
    label: 'Page précédente',
    description: 'Revient à la page précédente.',
    category: 'navigation',
    request: { type: 'go_back' },
    voice: { match: 'exact', when: 'not-running' },
    defaults: voice(['retour', 'page précédente', 'reviens en arrière', 'retour en arrière', 'précédent']),
    global: { name: 'go-back' },
  },
  goForward: {
    label: 'Page suivante',
    description: 'Avance à la page suivante de l’historique.',
    category: 'navigation',
    request: { type: 'go_forward' },
    voice: { match: 'exact', when: 'not-running' },
    defaults: voice(['page suivante', 'avance', 'suivant']),
    global: { name: 'go-forward' },
  },
  reload: {
    label: 'Recharger',
    description: 'Recharge la page.',
    category: 'navigation',
    request: { type: 'reload' },
    voice: { match: 'exact', when: 'not-running' },
    defaults: voice(['recharge la page', 'recharge', 'actualise', 'rafraîchis la page']),
    global: { name: 'reload-page' },
  },
  webSearch: {
    label: 'Recherche web',
    description: 'Lance une recherche web dans l’onglet actif.',
    category: 'navigation',
    request: { type: 'web_search' },
    argument: { name: 'query', hint: 'suivi de ce qu’il faut chercher', parse: rest },
    voice: { match: 'prefix', when: 'not-running' },
    defaults: voice(['recherche web', 'recherche sur internet', 'recherche sur le web', 'cherche sur internet']),
  },
  navigate: {
    label: 'Aller sur un site',
    description: 'Ouvre un site dans l’onglet actif.',
    category: 'navigation',
    request: { type: 'navigate' },
    argument: { name: 'url', hint: 'suivi d’une adresse, ex. « amazon.fr »', parse: domain },
    voice: { match: 'prefix', when: 'not-running' },
    defaults: voice(['va sur', 'aller sur', 'ouvre le site']),
  },

  // --- Onglets ---
  nextTab: {
    label: 'Onglet suivant',
    description: 'Passe à l’onglet suivant.',
    category: 'tabs',
    request: { type: 'cycle_tab', args: { direction: 'next' } },
    voice: { match: 'exact', when: 'not-running' },
    defaults: voice(['onglet suivant']),
    global: { name: 'next-tab' },
  },
  previousTab: {
    label: 'Onglet précédent',
    description: 'Revient à l’onglet précédent.',
    category: 'tabs',
    request: { type: 'cycle_tab', args: { direction: 'previous' } },
    voice: { match: 'exact', when: 'not-running' },
    defaults: voice(['onglet précédent']),
    global: { name: 'previous-tab' },
  },
  closeTab: {
    label: 'Fermer l’onglet',
    description: 'Ferme l’onglet actif.',
    category: 'tabs',
    request: { type: 'close_tab' },
    voice: { match: 'exact', when: 'not-running' },
    defaults: voice(['ferme l’onglet', 'ferme cet onglet', 'ferme l’onglet actif']),
    global: { name: 'close-tab' },
  },
  listTabs: {
    label: 'Liste des onglets',
    description: 'Lit la liste des onglets ouverts.',
    category: 'tabs',
    request: { type: 'list_tabs' },
    voice: { match: 'exact' },
    defaults: voice(['quels onglets', 'liste des onglets', 'liste les onglets', 'quels sont les onglets ouverts']),
    global: { name: 'list-tabs' },
  },

  // --- En dernier : les commandes locales ci-dessus gardent la priorité (« assistant, va sur amazon.fr ») ---
  task: {
    label: 'Nouvelle demande',
    description: 'Lance directement une tâche : « assistant » suivi de la demande.',
    category: 'conversation',
    request: { type: 'start_task' },
    argument: { name: 'goal', hint: 'suivi de votre demande', parse: rest },
    voice: { match: 'prefix', when: 'idle' },
    defaults: voice(ASSISTANT_PHRASES),
  },
} satisfies Record<string, CommandDefinition>;

export type CommandId = keyof typeof COMMANDS;
export const COMMAND_IDS = Object.keys(COMMANDS) as CommandId[];
export const getCommand = (id: CommandId): CommandDefinition => COMMANDS[id];

export type Triggers = Record<CommandId, Trigger>;

export const DEFAULT_TRIGGERS = Object.fromEntries(
  COMMAND_IDS.map((id) => [id, { ...COMMANDS[id].defaults, voice: [...COMMANDS[id].defaults.voice] }]),
) as Triggers;

export const COMMAND_CATEGORY_LABEL: Record<CommandCategory, string> = {
  control: 'Contrôle de la tâche',
  speech: 'Voix',
  page: 'Page',
  navigation: 'Navigation',
  tabs: 'Onglets',
  conversation: 'Conversation',
};

/** Commande liée à un raccourci global Chrome. */
export const findCommandByGlobalName = (name: string): CommandId | undefined =>
  COMMAND_IDS.find((id) => getCommand(id).global?.name === name);
