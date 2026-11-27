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
   Une nouvelle tâche se lance avec « Parler » / `Alt+Maj+V`, ou en répondant à une question de l'assistant.

Sécuriser le webhook (recommandé) : sur le nœud Webhook, *Authentication → Header Auth* (nom `X-Agent-Key`), puis
renseigner la même valeur dans les Réglages de l'extension.

## Architecture (extension/src)

| Feature | Rôle | Stratégies (pattern Strategy) |
|---|---|---|
| `features/agent` | Boucle agentique dans le service worker : snapshot → LLM → exécution → checkpoint | — |
| `features/actions` | QUOI : définitions d'actions (`defineAction`), registre, `ActionDispatcher` (point d'entrée unique) | une définition par action |
| `features/triggers` | QUI / QUAND : catalogue des commandes (voix, raccourcis panneau et globaux), reconnaissance vocale locale, routage | une entrée de catalogue par commande |
| `features/dom` | Extraction DOM indexée + actions, dans le content script | `PageDriver` → `PageControllerDriver` (`@page-agent/page-controller`) |
| `features/tabs` | open / switch / close / list tabs | — |
| `features/llm` | Appel du « cerveau » | `LlmProvider` → `N8nDirectProvider` (plus tard : API Spring) |
| `features/speech` | Écoute permanente / dictée (panel, `VoiceListener`), synthèse (background, `SpeechOutput`) | `WebSpeechRecognizer`, `ChromeTtsSynthesizer`, `WebSpeechSynthesizer` |
| `features/session` | userId anonyme, checkpoint `chrome.storage.session`, historique | `HistoryRepository` → `DexieHistoryRepository` (plus tard : API) |
| `features/ui` | Side panel accessible (aria-live, gros boutons, earcons, raccourcis) | — |

Le choix des implémentations se fait dans les factories (`*-factory.ts`) et dans `entrypoints/background.ts`
(composition root). Ajouter Spring Boot + Postgres = écrire `SpringApiLlmProvider` et `ApiHistoryRepository`.

## Scripts

```bash
npm run dev       # dev + HMR
npm run build     # .output/chrome-mv3 (charger « non empaquetée » dans chrome://extensions)
npm run compile   # typecheck
npm test          # vitest
```

L'extraction DOM et l'exécution des actions reposent sur `@page-agent/page-controller` (alibaba/page-agent, MIT),
lui-même dérivé de browser-use (MIT).
