# La boucle agentique (`AgentRunner`)

> Source : `src/features/agent/agent-runner.ts`, avec `agent-state.ts`, `observation.ts`,
> `features/actions/*` et `features/llm/llm.service.ts`.

L'agent tourne dans le **service worker** de l'extension. Son principe tient en une phrase :

> À chaque tour, il **observe** la page, demande au LLM **une seule action**, l'**exécute**, l'ajoute à l'**historique**, puis recommence, jusqu'à ce que le LLM réponde `done` ou `fail`, ou qu'un garde-fou arrête la tâche.

## Sommaire

1. [Architecture](#1-architecture)
2. [Cycle de vie d'une tâche](#2-cycle-de-vie-dune-tâche)
3. [La boucle, pas à pas](#3-la-boucle-pas-à-pas)
4. [Entrée du LLM : l'observation](#4-entrée-du-llm--lobservation)
5. [Sortie du LLM : la décision](#5-sortie-du-llm--la-décision)
6. [Les actions possibles](#6-les-actions-possibles)
7. [Questions à l'utilisateur](#7-questions-à-lutilisateur-ask_user--confirm)
8. [Pause, reprise, consignes](#8-pause-reprise-consignes)
9. [Les sorties de la boucle](#9-les-sorties-de-la-boucle)
10. [Interruptions et robustesse](#10-interruptions-et-robustesse)
11. [Runner et dispatcher](#11-runner-et-dispatcher)
12. [Réglages qui influencent la boucle](#12-réglages-qui-influencent-la-boucle)

---

## 1. Architecture

Le runner ne parle **ni à Chrome ni au LLM directement**. Tout passe par des ports injectés (`AgentDeps`), ce qui permet de le tester avec des mocks (`agent-runner.test.ts`).

```mermaid
flowchart LR
    U(["Utilisateur<br/>voix · clavier · panneau"])

    subgraph SW["Service worker"]
        R["AgentRunner<br/>(boucle)"]
        D["ActionDispatcher<br/>(ActionExecutor)"]
        REG[("Registre d'actions<br/>LLM_ACTIONS / CONTROL_ACTIONS")]
    end

    LLM["LlmProvider<br/>(workflow n8n)"]
    DOM["DomGateway<br/>snapshot · waitForSettle"]
    TABS["TabService"]
    SPEECH["SpeechPort<br/>synthèse vocale"]
    PANEL["PanelPort<br/>UI + micro"]
    STORE[("sessionStore<br/>chrome.storage.session")]
    HIST[("HistoryRepository")]

    U -- "start / stop / pause / reply" --> R
    U -- "commandes manuelles" --> D
    R -- "decide(observation)" --> LLM
    LLM -- "AgentDecision JSON" --> R
    R -- "snapshot" --> DOM
    R -- "execute(action, ctx)" --> D
    D --> REG
    REG -- "click, navigate…" --> DOM
    REG --> TABS
    R --> SPEECH
    R -- "emit(session / llm / speak)" --> PANEL
    R -- "checkpoint" --> STORE
    R -- "historique" --> HIST
```

| Dépendance | Rôle dans la boucle |
|---|---|
| `dom` | Snapshot de la page (éléments numérotés `[N]`), attente de stabilisation |
| `tabs` | Onglet actif et liste des onglets de la fenêtre |
| `executor` | Exécute l'action choisie (implémenté par `ActionDispatcher`) |
| `createLlm` | Crée le `LlmProvider` ; son callback `onWait` signale le throttling au panneau |
| `speech` | Lit les annonces, les questions et le résumé final |
| `panel` | Événements UI (`session`, `llm`, `speak`, `notice`) et ouverture du micro |
| `history` | Sauvegarde durable des sessions (sert aussi au contexte de conversation) |

---

## 2. Cycle de vie d'une tâche

Une session (`AgentSession`) contient l'objectif, les étapes, les notes, les tâches précédentes, la question en attente et les consignes données pendant une pause.

```mermaid
stateDiagram-v2
    [*] --> running : start(goal)

    running --> paused : pauseGate (pause demandée)
    paused --> running : resume() / instruct(text)

    running --> awaiting_user : ask_user / confirm
    awaiting_user --> running : reply(text)

    running --> done : action done
    running --> failed : action fail · maxSteps · boucle · LLM KO · exception
    running --> stopped : stop() · remplacée par un nouveau start()
    paused --> stopped : stop()
    awaiting_user --> stopped : stop()

    done --> [*]
    failed --> [*]
    stopped --> [*]
```

`isActive(status)` est vrai pour `running`, `paused` et `awaiting_user` : la tâche est toujours en cours dans ces trois cas.

### Démarrage (`start(goal)`)

1. Si une tâche est déjà active, elle est interrompue et finalisée en `stopped` **sans annonce** (cas « Relancer » depuis l'historique).
2. Le runner lit l'onglet actif et l'utilisateur.
3. Il calcule le **contexte de conversation** (`conversationContext`) : si une tâche s'est terminée il y a **moins de 30 min** (`CONVERSATION_WINDOW_MS`), il reprend ses `notes` et jusqu'à **3** `previousTasks` (`MAX_PREVIOUS_TASKS`). Il cherche d'abord en mémoire, puis dans l'historique si le service worker a été relancé.
4. Il crée la session, la persiste (`persist()`), puis lance `loop()` sans l'attendre.

---

## 3. La boucle, pas à pas

```mermaid
flowchart TD
    START(["loop()"]) --> INIT["settings, llm, AbortController<br/>run = { session, settings, llm, signal, spoken }"]
    INIT --> W{"signal.aborted ?"}
    W -- oui --> END(["sortie silencieuse"])
    W -- non --> P["① pauseGate<br/>pause demandée → status = paused<br/>attend resume() ou stop()"]

    P --> G1{"② steps ≥ maxSteps ?"}
    G1 -- oui --> F1["finish('failed')<br/>limite d'étapes"]
    G1 -- non --> G2{"même action 5× ?"}
    G2 -- oui --> F2["finish('failed')<br/>je tourne en rond"]
    G2 -- non --> DEC["③ decideNext()<br/>snapshot → observation → llm.decide()"]

    DEC -- "DecisionParseError<br/>(1er essai)" --> RETRY["lastError = message"] --> W
    DEC -- "autre erreur<br/>ou 2e échec" --> F3["finish('failed')<br/>LLM ne répond pas correctement"]
    DEC -- OK --> SPK["④ decision.speak → say()<br/>(sauf done / fail)"]

    SPK --> EXE["⑤ executor.execute(action, ctx)<br/>→ ActionOutcome { success, message }"]
    EXE --> APP["⑥ appendStep() + persist()"]
    APP --> T{"⑦ type d'action"}
    T -- done --> FD["finish('done', summary)"]
    T -- fail --> FF["finish('failed', reason)"]
    T -- autre --> CP{"⑧ changesPage ?"}
    CP -- oui --> SET["dom.waitForSettle(tab)"] --> W
    CP -- non --> W
```

### Détail des étapes

| # | Étape | Ce qui se passe |
|---|---|---|
| ① | **Porte de pause** | Une pause n'est jamais immédiate : `pause()` lève seulement un drapeau. L'étape en cours se termine et la boucle s'arrête **au début du tour suivant**. |
| ② | **Garde-fous** | Limite `maxSteps` (30 par défaut) ; même `url + action` 5 fois de suite → échec. |
| ③ | **Décision** | `decideNext()` : vérifie l'onglet de travail, prend le snapshot (tronqué à `llmMaxPageChars`), liste les onglets, construit l'observation, appelle le LLM. Le panneau reçoit `llm: thinking` puis `llm: idle`. |
| — | **Retry** | Un JSON invalide (`DecisionParseError`) donne **un seul** nouvel essai, avec l'erreur ajoutée à l'observation. |
| ④ | **Annonce** | `speak` est lu, ou seulement affiché en mode silence. `run.spoken` garde ce qui a vraiment été prononcé pendant l'étape. |
| ⑤ | **Exécution** | Via le dispatcher, avec un `ActionContext` construit par le runner (`actionContext(run)`). |
| ⑥ | **Historique** | L'étape `{ index, at, tabId, url, decision, outcome, source: 'llm', spoken }` est ajoutée puis persistée. |
| ⑦ | **Fin ?** | `done` et `fail` terminent la tâche. |
| ⑧ | **Stabilisation** | Seulement pour les actions `changesPage: true`. |

### Un tour vu dans le temps

```mermaid
sequenceDiagram
    autonumber
    participant R as AgentRunner
    participant T as TabService
    participant DOM as DomGateway
    participant P as Panel
    participant L as LlmProvider (n8n)
    participant X as Dispatcher
    participant S as Speech

    R->>T: list(windowId) — ensureActiveTab
    R->>DOM: snapshot(activeTabId)
    DOM-->>R: PageSnapshot (url, titre, éléments [N])
    R->>R: limitSnapshot + renderObservation
    R->>P: emit llm: thinking
    R->>L: decide({ goal, observation, stepIndex… }, signal)
    L-->>R: { thought, speak, action }
    R->>P: emit llm: idle
    R-)S: speak(decision.speak)
    R->>X: execute(action, ctx)
    X-->>R: ActionOutcome
    R->>R: appendStep + persist
    R->>P: emit session
    opt action.changesPage
        R->>DOM: waitForSettle(tab)
    end
```

---

## 4. Entrée du LLM : l'observation

`renderObservation()` (`observation.ts`) produit **un seul bloc de texte**, envoyé tel quel au workflow n8n (`DecideRequest.observation`). Les sections vides sont omises.

```mermaid
flowchart TD
    O["Observation (texte)"]
    O --> A["# Tâches précédentes<br/><i>si conversation en cours</i>"]
    O --> B["# Objectif de l'utilisateur"]
    O --> C["# Consignes de l'utilisateur<br/><i>dictées pendant une pause</i>"]
    O --> D["# Mode silence<br/><i>si muted ou quietMode</i>"]
    O --> E["# Étape  N / maxSteps"]
    O --> F["# Actions disponibles<br/><i>générée depuis les llmDoc</i>"]
    O --> G["# Onglets ouverts<br/><i>(ACTIF pour toi)</i>"]
    O --> H["# Notes enregistrées"]
    O --> I["# Historique des actions<br/><i>compacté</i>"]
    O --> J["# ⚠️ Attention<br/><i>boucle détectée / JSON invalide</i>"]
    O --> K["# Page de l'onglet actif<br/><i>URL, titre, éléments [N]</i>"]
```

### Historique compacté (`compactHistory`)

- Les **6 dernières étapes** (`RECENT_STEPS`) sont détaillées : URL, action, pensée, résultat. Le résultat est coupé à 1 500 caractères, sauf pour `extract_content`.
- Les étapes plus anciennes tiennent sur une ligne : `#3 click(index=12) → OK`.
- Une action faite à la main est signalée : `(fait par l'utilisateur, voix)`.

```text
(étapes anciennes résumées)
#1 web_search(query="chaussures running") → OK
#2 click(index=4) → OK
#3 [https://shop.example/p/123] click(index=42)
   pensée: Le bouton « Ajouter au panier » est l'élément 42
   résultat: OK — Clic sur « Ajouter au panier »
```

### Avertissements injectés

| Condition | Message au LLM |
|---|---|
| Même action 3 fois de suite (`detectLoop(steps)`) | « Tu as répété la même action 3 fois sans effet. Change de stratégie… » |
| JSON invalide au tour précédent | « Ta réponse précédente était invalide : … Réponds uniquement avec le JSON demandé. » |

À 3 répétitions, le LLM est **prévenu**. À 5, la boucle **s'arrête**.

---

## 5. Sortie du LLM : la décision

```json
{
  "thought": "Le bouton « Ajouter au panier » est l'élément 42",
  "speak": "J'ajoute l'article au panier.",
  "action": { "type": "click", "index": 42 }
}
```

| Champ | Rôle |
|---|---|
| `thought` | Raisonnement court, enregistré dans l'historique, jamais lu à voix haute (défaut `""`) |
| `speak` | Phrase courte annoncée à l'utilisateur (optionnelle) |
| `action` | **Une seule** action, validée par `AgentActionSchema` |

`parseDecision()` (`action.schema.ts`) accepte un objet déjà parsé, du JSON brut, ou du JSON entouré de balises ```` ```json ```` ou de texte. Il garde ce qui se trouve entre le premier `{` et le dernier `}`.

```mermaid
flowchart LR
    RAW["Sortie brute du LLM"] --> Q{"string ?"}
    Q -- non --> Z
    Q -- oui --> EX["extractJson<br/>fence ```json ou { … }"]
    EX -- "aucun objet / JSON illisible" --> ERR["DecisionParseError"]
    EX --> Z["zod : AgentDecisionSchema<br/>(union discriminée sur action.type)"]
    Z -- invalide --> ERR
    Z -- valide --> OK["AgentDecision"]
    ERR --> RT["boucle : 1 retry avec le message"]
```

L'union discriminée est construite **uniquement** à partir de `LLM_ACTIONS`. Le LLM ne peut donc pas renvoyer une action de contrôle (`stop_task`, `toggle_pause`…), même s'il l'invente.

---

## 6. Les actions possibles

Le registre (`action-registry.ts`) est la **source unique** : le schéma de validation et la section « # Actions disponibles » viennent tous les deux des définitions (`llmDoc`).

```mermaid
mindmap
  root((LLM_ACTIONS))
    Page
      click index
      type index text submit
      select_option
      scroll
      press_key
      extract_content
    Navigation
      navigate url
      go_back
      go_forward
      reload
      web_search query
    Onglets
      open_tab url
      switch_tab tabId
      close_tab tabId?
      list_tabs
    Dialogue
      save_note
      ask_user
      confirm
      speak
    Fin
      done summary
      fail reason
```

| Catégorie | Action | `changesPage` | Effet notable |
|---|---|:-:|---|
| page | `click`, `type`, `select_option`, `scroll`, `press_key` | ✅ | Agit sur l'élément `[N]` du snapshot |
| page | `extract_content` | — | Lit le texte principal de la page ; résultat non tronqué dans l'historique |
| navigation | `navigate`, `go_back`, `go_forward`, `reload`, `web_search` | ✅ | |
| onglets | `open_tab`, `switch_tab`, `close_tab` | ✅ | Peut changer `session.activeTabId` |
| onglets | `list_tabs` | — | |
| dialogue | `save_note` | — | Ajoute à `session.notes`, une mémoire entre sites |
| dialogue | `ask_user`, `confirm` | — | **Bloquent la boucle** jusqu'à la réponse (§7) |
| dialogue | `speak` | — | Lu même en mode silence |
| fin | `done`, `fail` | — | Terminent la tâche (§9) |

> **Ajouter une action** : la définir avec `defineLlmAction` dans `definitions/*.actions.ts`, puis l'ajouter à `LLM_ACTIONS`. Sa doc apparaît alors automatiquement dans le prompt.

---

## 7. Questions à l'utilisateur (`ask_user` / `confirm`)

Ici, l'action **suspend la boucle** : `executor.execute()` attend une promesse qui ne se résout qu'à la réponse de l'utilisateur.

```mermaid
sequenceDiagram
    autonumber
    participant R as AgentRunner (loop)
    participant A as action ask_user
    participant S as Speech
    participant P as Panel / micro
    actor U as Utilisateur

    R->>A: execute({ question }, ctx)
    A->>R: ctx.user.ask('ask', question, signal)
    R->>R: status = awaiting_user<br/>pendingQuestion = {...}<br/>persist()
    R-)S: speakThenListen : lit la question
    S-->>R: lecture terminée
    R->>P: listen('question') — ouvre le micro
    Note over R,A: la boucle est bloquée sur la promesse pendingReply
    U->>R: reply("taille M")
    R->>R: status = running, pendingQuestion = undefined
    R-->>A: resolve("taille M")
    A-->>R: ok("Réponse de l'utilisateur : « taille M »")
    R->>R: appendStep → tour suivant
```

- Le micro ne s'ouvre **qu'après** la lecture, pour que l'agent ne s'entende pas lui-même. Il ne s'ouvre pas si la question n'est plus en attente entre-temps.
- `confirm` lit `summary + " Je confirme ?"`, puis teste la réponse avec une regex (`oui|ouais|ok|d'accord|vas-y|confirme|valide|yes|go…`) :
  - oui → `ok("L'utilisateur a CONFIRMÉ… Tu peux exécuter l'action.")`
  - sinon → `fail("L'utilisateur a REFUSÉ… N'exécute pas l'action…")`
- Le prompt rend `confirm` **obligatoire avant un paiement ou une commande**.
- Un `stop()` pendant l'attente rejette la promesse avec `StoppedError`.

---

## 8. Pause, reprise, consignes

```mermaid
sequenceDiagram
    autonumber
    actor U as Utilisateur
    participant R as AgentRunner
    participant L as loop()

    U->>R: pause()
    R-->>U: « Pause demandée : je m'arrête après l'étape en cours. »
    Note over L: l'étape en cours se termine normalement
    L->>L: pauseGate : status = paused, persist()
    L-)U: « Tâche en pause. Vous pouvez naviguer vous-même… »
    Note over U: navigue à la main → recordManualStep()
    U->>R: instruct("plutôt la version rouge")
    R->>R: session.instructions.push(...)
    R->>R: resume() → status = running, releasePause()
    R-->>U: « Bien noté, je reprends. »
    L->>L: tour suivant (consignes + étapes manuelles dans l'observation)
```

| Appel | Si… | Résultat |
|---|---|---|
| `pause()` | tâche active, pas en pause | `pauseRequested = true` |
| `resume()` | `paused` | Relâche la porte, `status = running` |
| `resume()` | pause demandée mais pas encore effective | Annule la demande (« D'accord, je continue. ») |
| `instruct(text)` | `paused` uniquement | Ajoute une consigne puis reprend |

Les consignes s'ajoutent à la section « # Consignes de l'utilisateur » de **toutes** les observations suivantes.

---

## 9. Les sorties de la boucle

Toutes les fins passent par `finish(status, summary, { announce })`.

| Cause | Statut | Résumé |
|---|---|---|
| Action `done` | `done` | `action.summary` |
| Action `fail` | `failed` | `action.reason` |
| `steps ≥ maxSteps` | `failed` | « J'ai atteint la limite de N étapes sans terminer. » |
| Même action 5× | `failed` | « Je tourne en rond sur cette page, je préfère m'arrêter. » |
| LLM en erreur, ou JSON invalide deux fois | `failed` | « Le service d'intelligence artificielle ne répond pas correctement : … » |
| Exception inattendue | `failed` | « Erreur inattendue : … » |
| `stop()` | `stopped` | « Tâche arrêtée à votre demande. » |
| Nouveau `start()` | `stopped` | « Remplacée par une nouvelle tâche. » (sans annonce) |

```mermaid
flowchart TD
    F(["finish(status, summary)"]) --> A{"session active ?"}
    A -- non --> X(["rien (déjà finie)"])
    A -- oui --> M["status, summary, endedAt<br/>pendingQuestion = undefined"]
    M --> AN{"announce ?"}
    AN -- non --> Q["speech.cancel()<br/>persist() · sessionStore.clear()"] --> E(["fin"])
    AN -- oui --> H{"autoListenAfterTask ?"}
    H -- oui --> T1["texte = résumé + « Que voulez-vous faire maintenant ? »"]
    H -- non --> T2["texte = résumé"]
    T1 --> P["ajoute le texte à spoken de l'étape done/fail<br/>persist() · sessionStore.clear()"]
    T2 --> P
    P --> S{"status = stopped ?"}
    S -- oui --> C["speech.cancel()<br/>(coupe la phrase en cours)"]
    S -- non --> L
    C --> L{"autoListenAfterTask ?"}
    L -- oui --> FU["speakThenListen('follow-up')<br/>micro ouvert, sauf « silence » entre-temps"]
    L -- non --> SP["speech.speak(texte)"]
```

Après une fin, la **fenêtre de follow-up** est ouverte : une nouvelle demande dans les 30 minutes reprend les notes et les tâches précédentes (§2).

---

## 10. Interruptions et robustesse

| Mécanisme | Fonctionnement |
|---|---|
| **Stop** | `interruptLoop()` : `AbortController.abort()` annule l'appel LLM ou l'action en cours, et `pendingReply.reject(StoppedError)` libère une question en attente. La boucle intercepte `StoppedError` et sort sans rien dire, car `stop()` a déjà appelé `finish`. |
| **Silence** | `muted = true` : les annonces d'étapes sont **affichées** mais plus lues, et le LLM reçoit « # Mode silence ». Les questions, `speak` et le résumé final restent lus. `silenceEpoch++` annule un follow-up déjà prévu. |
| **Reset** | Interrompt la boucle, met `session = null`, vide le checkpoint **et** l'historique. Les appels `persist` et `finish` de la boucle interrompue n'ont alors plus d'effet. |
| **Crash du service worker** | `persist()` écrit un checkpoint dans `chrome.storage.session` à chaque changement. `restoreCheckpoint()` relance la boucle. Une question en attente est abandonnée et la décision sera **re-demandée** au LLM. Une tâche en pause **reste en pause**. |
| **Onglet de travail fermé** | `ensureActiveTab()` bascule sur l'onglet actif de la fenêtre. |
| **Page illisible ou pas d'onglet** | Le snapshot renvoie un en-tête explicatif (« Aucun onglet actif. Utilise open_tab ou web_search. »). Le LLM peut réagir au lieu de planter. |
| **Exception dans une action** | Le dispatcher la transforme en `fail("Erreur pendant X: …")`, que le LLM voit dans l'historique. Elle n'est relancée qu'en cas d'abort. |
| **Throttling LLM** | Le callback `onWait(ms)` envoie `llm: throttled` avec `waitMs` au panneau. |

```mermaid
flowchart LR
    subgraph Persist["persist() — à chaque changement"]
        E1["panel.emit(session)"]
        E2["sessionStore.save<br/>(si active)"]
        E3["history.save"]
    end
    SW(["Service worker relancé"]) --> RC["restoreCheckpoint()"]
    RC --> L{"checkpoint actif ?"}
    L -- oui --> RUN["status = running<br/>pauseRequested = (était paused)<br/>loop()"]
    L -- non --> N(["rien"])
```

---

## 11. Runner et dispatcher

Toutes les actions passent par l'`ActionDispatcher`, qu'elles viennent du LLM ou d'un humain. Les deux chemins diffèrent :

```mermaid
flowchart TD
    LLM["LLM (via AgentRunner.loop)"] --> EX["dispatcher.execute(action, ctx)<br/>contexte construit par le runner"]
    HUM["Humain : voix · clavier · bouton"] --> DI["dispatcher.dispatch(request)"]

    DI --> C1{"human = 'never' ?"}
    C1 -- oui --> R1["refus : réservée à l'assistant"]
    C1 -- non --> C2{"args valides (zod) ?"}
    C2 -- non --> R2["refus : commande incomplète"]
    C2 -- oui --> C3{"'when-idle' et agent running ?"}
    C3 -- oui --> R3["« Dites pause d'abord »"]
    C3 -- non --> EX2["execute(action, ctx manuel)"]
    EX2 --> C4{"tâche en cours et changesPage ?"}
    C4 -- oui --> MS["agent.recordManualStep()<br/>→ étape « fait par l'utilisateur »"]
    C4 -- non --> FB
    MS --> FB["retour vocal (manualFeedback)"]

    EX --> DEF["definition.execute(action, ctx)"]
    EX2 --> DEF
```

Accès humain (`human`) :

| Valeur | Sens | Exemples |
|---|---|---|
| `always` | À tout moment | `speak`, `stop_task`, `silence` |
| `when-idle` | Seulement quand l'agent n'agit pas, sinon deux pilotes se gênent | `click`, `navigate`… |
| `never` | N'a de sens que dans la boucle | `done`, `ask_user`, `confirm`, `save_note` |

Les types interdisent `changesPage` avec `always` : une étape manuelle ne peut donc pas s'insérer **au milieu** d'une étape du LLM.

Le runner et le dispatcher dépendent l'un de l'autre. Ils sont reliés après construction avec `dispatcher.attachAgent(runner)`.

---

## 12. Réglages qui influencent la boucle

| Réglage (`Settings`) | Défaut | Effet |
|---|---|---|
| `maxSteps` | `30` | Nombre maximum d'étapes avant échec |
| `llmMaxPageChars` | `20 000` (`7 000` en dev) | Taille maximale du snapshot envoyé au LLM |
| `quietMode` | `false` | Mode silence permanent |
| `autoListenAfterTask` | `true` | Après une fin, ajoute « Que voulez-vous faire maintenant ? » et ouvre le micro |
| `language` | — | Transmis au LLM dans `DecideRequest` |

Constantes dans le code :

| Constante | Valeur | Fichier |
|---|---|---|
| `CONVERSATION_WINDOW_MS` | 30 min | `agent-runner.ts` |
| `MAX_PREVIOUS_TASKS` | 3 | `agent-runner.ts` |
| `RECENT_STEPS` | 6 | `observation.ts` |
| Résultat max dans l'historique | 1 500 caractères | `observation.ts` |
| Seuil d'avertissement de boucle | 3 répétitions | `observation.ts` (`detectLoop`) |
| Seuil d'arrêt sur boucle | 5 répétitions | `agent-runner.ts` |
| Retry sur JSON invalide | 1 | `agent-runner.ts` |
