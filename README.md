# Assistant vocal web (extension Chrome MV3)

Assistant agentique pour personnes malvoyantes : l'utilisateur parle, un LLM (via n8n) choisit étape par étape
l'action à faire dans le navigateur (clic, saisie, onglets…) jusqu'à la fin de la tâche.

```
extension/   WXT + React + TS (side panel, background = boucle agent, content script = DOM)
n8n/         workflow « decide-next-action » + prompt système
```

## Démarrer

```bash
cd n8n && docker compose up -d             # n8n sur http://localhost:5678
cd ../extension && npm install && npm run dev # ouvre un Chrome avec l'extension chargée
```

1. Dans n8n : *Import from file* → `n8n/agent-decide.workflow.json`, créer le credential **Anthropic** sur le nœud
   « Anthropic Chat Model » (ou remplacer ce nœud par un autre Chat Model), puis **activer** le workflow.
   URL de production : `http://localhost:5678/webhook/agent-decide` (valeur par défaut de l'extension).
2. Au premier lancement, l'extension ouvre la page d'accueil : autoriser le micro.
3. Cliquer sur l'icône de l'extension (ouvre le side panel) ou `Alt+Maj+V` pour faire une demande.
4. Panneau ouvert, l'écoute est **permanente** pour les commandes locales (aucun appel à l'IA) : « stop »,
   « silence », « pause », « reprends », « descends », « retour », « où suis-je », « lis la page », « onglet suivant »,
   « recherche web … », « va sur amazon.fr », « aide »… Liste complète et phrases modifiables dans les Réglages.
   Une nouvelle tâche se lance avec « Parler » / `Alt+Maj+V`, en disant « assistant » (puis la demande, ou directement
   « assistant, achète des bottes »), ou en répondant à une question de l'assistant.

Sécuriser le webhook (recommandé) : sur le nœud Webhook, *Authentication → Header Auth* (nom `X-Agent-Key`), puis
renseigner la même valeur dans les Réglages de l'extension.

## Architecture

### Trois contextes d'exécution

Une extension MV3 tourne dans des contextes isolés (pas de mémoire partagée), reliés par une messagerie typée
(`shared/messaging/protocol.ts`, `@webext-core/messaging`) :

```
 ┌──────────────────────┐   messages "utterance"      ┌─────────────────────────────┐
 │  SIDE PANEL (React)  │ ──────────────────────────► │ BACKGROUND (service worker) │
 │  - UI accessible     │   "dispatchAction"          │  - boucle de l'agent        │
 │  - micro (Web Speech)│ ◄────────────────────────── │  - routage des commandes    │
 └──────────────────────┘   port long (AgentEvents)   │  - synthèse vocale (TTS)    │
                                                      │  - appels LLM → n8n         │
                                                      └──────────────┬──────────────┘
                                                                     │ ping / injection / commandes DOM
                                                                     ▼
                                                      ┌─────────────────────────────┐
                                                      │ CONTENT SCRIPT (par page)   │
                                                      │  - snapshot DOM indexé      │
                                                      │  - clics, saisie, scroll    │
                                                      └─────────────────────────────┘
```

| Contexte | Entrée | Rôle |
|---|---|---|
| Background | `entrypoints/background.ts` | Composition root : instancie les stratégies, fait tourner la boucle agent, porte la synthèse vocale (`chrome.tts`), reçoit tous les déclencheurs |
| Content script | `entrypoints/content.ts` | Un `PageDriver` par page : snapshot du DOM (éléments interactifs indexés) + actions DOM. Injecté à la demande par `DomGateway` |
| Side panel | `entrypoints/sidepanel/` | UI accessible (aria-live, earcons, raccourcis). **La reconnaissance vocale vit ici** (le service worker n'a pas de micro) |

- Micro dans le panneau, voix de sortie dans le background : le panneau transcrit en continu et envoie chaque phrase
  au background, qui décide quoi en faire.
- Le port long panneau ↔ background pousse les événements de l'agent vers l'UI **et** garde le service worker en vie.
- **Utilisable sans casque** : le micro capte la voix de l'assistant, d'où deux protections dans le routeur
  (`utterance-router.ts`). D'abord un filtre d'écho : la phrase entendue est ignorée si elle fait partie de ce que
  l'assistant vient de dire, même mal transcrite. Ensuite, tant que l'assistant parle, seules les commandes
  d'interruption (`bargeIn` : « stop », « silence », « pause ») sont reconnues, y compris à la fin d'une
  transcription mêlée à sa voix. Les réponses et les nouvelles tâches attendent la fin de la phrase, et la dictée
  repart d'une session de reconnaissance neuve.

### La boucle de l'agent (`features/agent/agent-runner.ts`)

1. **Snapshot** de la page (via le content script)
2. **`limitSnapshot`** : tronque la page à `llmMaxPageChars`
3. **`renderObservation`** : construit le texte complet du prompt (objectif, onglets, notes, historique compacté, page,
   « # Actions disponibles »)
4. **`LlmProvider.decide`** : appel du webhook n8n
5. **`parseDecision`** : validation zod ; en cas d'erreur, un nouvel essai avec l'erreur renvoyée au LLM
6. **`ActionDispatcher.execute`** : exécution
7. **Checkpoint** dans `chrome.storage.session` (reprise si Chrome tue le service worker ; historique dans IndexedDB)
8. Attente de stabilisation de la page si l'action change la page (`changesPage`)

Garde-fous : détection de boucle (alerte à 3 répétitions, arrêt à 5), plafond `maxSteps`, pause / reprise (pendant
laquelle l'utilisateur peut agir lui-même), `ask_user` / `confirm` qui suspendent la boucle jusqu'à la réponse.

### Actions ≠ déclencheurs

- **Action = le QUOI** (cliquer, changer d'onglet, pause, « répète »…) : déclarée une seule fois via `defineAction`
  (schéma zod, doc LLM, disponibilité) dans `features/actions/definitions/`, listée dans `action-registry.ts` :
  - `LLM_ACTIONS` : ce que le LLM peut renvoyer ; leur doc est injectée automatiquement dans chaque observation
    (le prompt n8n ne liste plus les actions).
  - `CONTROL_ACTIONS` : stop, pause, silence, aide, vitesse de la voix… jamais proposées au LLM.
- **Déclencheur = le QUI / QUAND** (LLM, phrase vocale, touche du panneau, raccourci global) : `features/triggers/`.

**Tout passe par l'`ActionDispatcher`** : recherche dans le registre → validation zod → disponibilité → exécution →
enregistrement de l'étape manuelle → retour vocal.

### Stratégies interchangeables

| Interface | Implémentation actuelle |
|---|---|
| `LlmProvider` | `N8nDirectProvider` (enveloppé par `ThrottledLlmProvider` si throttling) |
| `PageDriver` | `PageControllerDriver` (`@page-agent/page-controller`) |
| `HistoryRepository` | `DexieHistoryRepository` (IndexedDB) |
| `SpeechRecognizer` / `SpeechSynthesizer` | `WebSpeechRecognizer` / `ChromeTtsSynthesizer`, `WebSpeechSynthesizer` |

Le choix se fait dans les factories (`*-factory.ts`) et dans `entrypoints/background.ts`. Ajouter Spring Boot +
Postgres = écrire `SpringApiLlmProvider` et `ApiHistoryRepository`, sans toucher à la boucle.

## Organisation du code

Trois niveaux : `entrypoints` (points d'entrée WXT), `features` (métier, un dossier par domaine), `shared` (transverse).

```
extension/src/
├── entrypoints/              points d'entrée WXT (1 dossier/fichier = 1 contexte ou 1 page)
│   ├── background.ts         composition root + câblage des déclencheurs
│   ├── content.ts            content script injecté dans les pages
│   ├── sidepanel/            panneau latéral (App.tsx)
│   ├── options/              réglages (TriggersTable.tsx : phrases et touches par commande)
│   └── onboarding/           page d'accueil à l'installation (autorisation micro)
│
├── features/
│   ├── agent/                boucle (agent-runner), état, construction du prompt (observation)
│   ├── actions/              dispatcher, registre, defineAction, schéma zod
│   │   └── definitions/      les actions par thème : page, navigation, tabs, dialog, lifecycle, control
│   ├── triggers/
│   │   ├── commands.ts       LE catalogue des commandes (phrases, touches, raccourcis globaux)
│   │   ├── voice/            normalisation, matcher, routeur des phrases (aucun appel LLM)
│   │   └── keyboard/         parsing des combinaisons de touches
│   ├── dom/                  DomGateway (côté background), PageDriver (côté page), page-settle, snapshot-limit
│   │   └── strategies/
│   ├── llm/                  factory + providers/ (n8n, throttled)
│   ├── speech/               recognition/ (micro), synthesis/ (TTS), SpeechOutput
│   ├── session/              checkpoint de session, history/ (Dexie), userId anonyme
│   ├── tabs/                 TabService
│   └── ui/                   composants React, hooks, store, earcons, thème
│
└── shared/                   transverse, sans logique métier
    ├── config.ts             Settings + défauts (différents en dev et en prod)
    ├── messaging/protocol.ts contrat des messages entre contextes
    ├── result.ts             ok() / fail() → ActionOutcome
    └── logger.ts, text.ts
```

Conventions :
- Un sous-dossier par famille de stratégies (`providers/`, `strategies/`, `recognition/`, `synthesis/`, `history/`) :
  interface + implémentations + factory.
- Suffixes explicites : `*.service.ts`, `*.repository.ts`, `*.provider.ts`, `*.strategy.ts`, `*.actions.ts`, `*-factory.ts`.
- Tests à côté du code (`*.test.ts`, vitest + jsdom). Alias `@/` → `src/`.
- Code, UI, textes parlés et prompt en **français**.

### Recettes

- **Ajouter une action** : un `defineAction` dans `features/actions/definitions/`, ajouté à `LLM_ACTIONS` ou
  `CONTROL_ACTIONS` (une action DOM demande aussi un cas `DomCommand` dans `page-driver.ts` / `content.ts`).
- **Ajouter une façon de la déclencher** : une entrée dans `COMMANDS` (`features/triggers/commands.ts`), rien d'autre.
  Routeur vocal, touches du panneau, page d'options, aide et `manifest` (via `wxt.config.ts`) lisent ce catalogue.

### Côté `n8n/`

- `agent-decide.workflow.json` : workflow à importer (webhook → modèle Anthropic).
- `system-prompt.md` : prompt système. **Il existe aussi en copie dans le JSON du workflow** (nœud « Decide next
  action ») : garder les deux identiques.
- `docker-compose.yml` : n8n local sur `localhost:5678`.

## Scripts

```bash
npm run dev       # dev + HMR
npm run build     # .output/chrome-mv3 (charger « non empaquetée » dans chrome://extensions)
npm run compile   # typecheck
npm test          # vitest
```

L'extraction DOM et l'exécution des actions reposent sur `@page-agent/page-controller` (alibaba/page-agent, MIT),
lui-même dérivé de browser-use (MIT).
