# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Voice-driven agentic browser assistant for blind / visually impaired users (Chrome MV3 extension). The user speaks a goal; an LLM behind an n8n webhook picks **one action per step** (click, type, tabs…) until the task is done. Code comments, UI strings, spoken text and the LLM prompt are in **French** — keep it that way.

```
extension/   WXT + React 19 + TypeScript (the extension; its own git repo, run npm commands here)
n8n/         n8n workflow "decide-next-action" + system prompt + docker-compose.yml (local n8n on http://localhost:5678)
```

## Commands

```bash
cd n8n && docker compose up -d   # start n8n
cd extension
npm install                   # also runs `wxt prepare` (generates .wxt/ types + auto-imports)
npm run dev                   # dev build with HMR, launches Chrome with the extension loaded
npm run build                 # → .output/chrome-mv3 (load unpacked in chrome://extensions)
npm run compile               # typecheck (tsc --noEmit)
npm test                      # vitest run (jsdom)
npm run lint                  # eslint (typescript-eslint + react-hooks) ; lint:fix pour corriger
npm run format                # prettier --write (format:check en CI) ; les .md ne sont pas formatés
npx vitest run src/features/actions/action.schema.test.ts   # single test file
npx vitest run -t "name"      # single test by name
```

n8n setup: import `n8n/agent-decide.workflow.json`, attach an Anthropic credential to the "Anthropic Chat Model" node, activate. The extension's default webhook is `http://localhost:5678/webhook/agent-decide`. Optional auth: Header Auth `X-Agent-Key` on the Webhook node, same value in the extension's Settings.

## Architecture (extension/src)

Three runtime contexts, connected by typed messaging (`shared/messaging/protocol.ts`, `@webext-core/messaging`):

- **Background service worker** (`entrypoints/background.ts`) — the **composition root** (instantiate, wire, register — no logic) and home of the agent loop. Strategies are chosen here and in `*-factory.ts` files. `PanelGateway` (`features/ui/panel-gateway.ts`, implements `PanelPort`) owns the long-lived ports to side panels (`AGENT_PORT_NAME`; an open port alone does not keep the SW alive, no heartbeat — if the SW is killed the panel reconnects, which restarts it): pushes `AgentEvent`s, opens the mic, replays session + pending command when a panel connects. Triggers are registered from `features/triggers/*/…-trigger.ts` (`registerPanelTrigger`, `registerVoiceTrigger`, `registerGlobalShortcuts`), panel read-only queries from `features/ui/panel-queries.ts`; all go to the single `ActionDispatcher`. Listeners are registered synchronously (MV3).
- **Content script** (`entrypoints/content.ts`) — runs a `PageDriver` in each page (DOM snapshot with indexed interactive elements + DOM actions). `DomGateway` (background side) pings it and injects it on demand via `scripting.executeScript`; a "receiving end does not exist" error after a click is treated as success (navigation destroyed the script).
- **Side panel** (`entrypoints/sidepanel`, UI in `features/ui`) — accessible UI (aria-live, earcons, shortcuts). **Speech recognition lives here** (SW has no mic): `VoiceListener` keeps a continuous Web Speech session alive (auto-restart with backoff) in `always-on` mode and sends every transcript (`utterance` message) to the background, which does the routing. **TTS lives in the background** (`SpeechOutput` over `chrome.tts`; also remembers what was said for « répète » and the echo filter). Its `onSpeak` hook emits a `speak` event to the panel for every spoken phrase — never emit `speak` by hand, except `AgentRunner.say` in silence mode (displayed, not spoken).

Agent loop (`features/agent/agent-runner.ts`): snapshot → `limitSnapshot` (truncate to `llmMaxPageChars`) → `renderObservation` (pre-renders the full prompt text: goal, tabs, notes, compacted history, page) → `LlmProvider.decide` → zod validation (`parseDecision`) → `ActionDispatcher.execute` → checkpoint → wait for page settle (if the action's definition has `changesPage`). Details worth knowing:
- Session is checkpointed in `chrome.storage.session` (`session.store.ts`) and `runner.restoreCheckpoint()` restarts it after the SW is killed; history goes to IndexedDB via Dexie.
- Pause: `pause()` sets a flag; the loop stops at `pauseGate` before the next step (status `paused`) until `resume()`/`stop()`. While paused (or awaiting a reply) the user may run browser actions by hand; the dispatcher records those that change the page (`changesPage`; read-only ones like `list_tabs` are not recorded) as steps with `source` (`voice`/`keyboard`/`ui`), rendered « fait par l'utilisateur » for the LLM. A free phrase dictated while paused → `instruct_task` → `runner.instruct()` stores it in `session.instructions` (rendered « Consignes de l'utilisateur ») and resumes; in `command` mode it is ignored. « assistant » (`dictate`) works when `not-running`.
- One retry on `DecisionParseError` with the error fed back to the LLM; loop detection (`detectLoop`) warns at 3 repeats, aborts at 5; `maxSteps` cap.
- `ask_user` / `confirm` suspend the loop on a promise resolved by the `reply` action (voice follow-up, typed answer or Oui/Non buttons).
- Listen windows (mic + earcon, replayed on every opening): one path, `panel.listen(reason)` (`PanelPort` in `action-context.ts`, implemented by `PanelGateway`, shared by dispatcher and runner; actions get only `ctx.ui.listen`). Reasons: `user` (« assistant », Alt+Maj+V), `question` (after an `ask_user`/`confirm` is read, even in silence), `follow-up` (end of task). Panel closed: `user`/`question` are queued until it connects, `follow-up` is dropped. The runner's `speakThenListen()` opens the window only once TTS ends.
- Silence: step announcements muted until the end of the task, the observation gets « # Mode silence » (LLM keeps `speak` empty, uses the `speak` action only for important info); questions and result are still read. A silence said while the result is being read cancels the follow-up window (`silenceEpoch`).
- Conversation mode: after `done`/`fail` **and a user `stop`** (stop cancels TTS first), `finish()` appends "Que voulez-vous faire maintenant ?" and opens a `follow-up` window once TTS ends (setting `autoListenAfterTask`). `start()` carries the last tasks (≤3, ended < 30 min ago, falling back to history after an SW restart) into `previousTasks` + `notes`, rendered as "Tâches précédentes" in the observation. "non merci" / "c'est tout" → `dismiss` command (dictation mode, idle only).

### Actions vs triggers (keep them decoupled)

**What** (actions) and **who/when** (triggers) are separate; everything goes through `ActionDispatcher` (`features/actions/action-dispatcher.ts`): registry lookup → zod validation → `human` access check → execute → record manual step → spoken feedback.

- **Actions** = `defineLlmAction({ schema, category, label, llmDoc, human, changesPage?, manualFeedback?, execute })` or `defineControlAction({ …same, no llmDoc })` in `features/actions/definitions/*.actions.ts`, listed once in `action-registry.ts`. Two independent axes, both enforced by the types (`define-action.ts`, checked by `define-action.test.ts`):
  - LLM access = which helper/list: `LLM_ACTIONS` (`defineLlmAction`, `llmDoc` required; the list `satisfies` that type) build `AgentActionSchema` (what the LLM may return) **and** `renderActionsDoc()`, injected in every observation as « # Actions disponibles ». The n8n prompt no longer lists actions.
  - `CONTROL_ACTIONS` (`defineControlAction`, `llmDoc` forbidden: stop_task, toggle_pause, resume_task, silence, stop_speaking, repeat_last, help, where_am_i, read_page, speech_faster/slower, start_task, reply, instruct_task, start_dictation, dismiss, reset, cycle_tab) are never offered to the LLM.
  - Human access = `human`: `always` | `when-idle` (humans can't drive the browser while the agent is `running` → « dites pause d'abord ») | `never` (LLM actions only: done, fail, ask_user, confirm, save_note). Types also forbid `changesPage` with `always` and `manualFeedback` with `never`. `dispatch()` takes only human requests (`ActionRequest.source: HumanSource`); the LLM path is `execute()` after `AgentActionSchema` validation.
  - `ActionContext` gives `session` (the task, or an ephemeral one on the active tab), `dom`, `tabs`, `speech`, `agent` (`AgentControl`, implemented by `AgentRunner`), `settings`, `source`, `ui`.
- **Triggers** = `features/triggers/`:
  - `commands.ts`: the command catalog (`COMMANDS`): action + fixed args, voice matching rules (`exact`/`prefix`, `onPartial`, `modes`, `when` agent-state filter, `bargeIn` (recognized while TTS speaks), optional `argument` parsed from the rest of the phrase), default phrases + panel key, optional global `commands` entry. **Imported by `wxt.config.ts` to generate the manifest `commands`** (no `@/` runtime imports there; max 4 `suggestedKey`).
  - `voice/voice-trigger.ts` (`createUtteranceHandler`: partial/final dedup, « tâche en cours » on `busy`, dispatch), `panel/panel-trigger.ts`, `keyboard/global-shortcut-trigger.ts`: the listeners wired by the composition root.
  - `voice/voice-matcher.ts` + `voice/utterance-router.ts` (runs in the background, no LLM call): echo filter (exact substring or ≥70 % word overlap with recent TTS) → while the assistant is speaking (`SpeechOutput.speakingNow`, +1 s tail) only `bargeIn` commands (stop, silence, pause), also matched at the end of a mixed transcript, everything else ignored — so it works on speakers without headphones → command match → follow-up `reply` if a question is pending → in `dictation` mode `start_task` (or « tâche en cours ») → in `command` mode (always-on) ignore.
  - User overrides: `Settings.triggers` (phrases + panel key per command), edited in `entrypoints/options/TriggersTable.tsx`; global shortcuts only at chrome://extensions/shortcuts.
- **Add an action**: write a `defineLlmAction` / `defineControlAction` in `definitions/`, add it to `LLM_ACTIONS` / `CONTROL_ACTIONS` (DOM actions also need a `DomCommand` case in `page-driver.ts` / `content.ts`).
- **Add a way to trigger it**: add an entry to `COMMANDS` (voice phrases, panel key, global shortcut). Nothing else: the router, panel keys, options table, help and manifest read the catalog. `action-registry.test.ts` checks every command points to an existing action with valid args.

The system prompt exists twice: `n8n/system-prompt.md` and inline in `n8n/agent-decide.workflow.json` (node "Decide next action"). Keep both copies identical.

Pluggable strategies (interface → current impl; planned Spring Boot + Postgres backend would add new impls):
- `LlmProvider` → `N8nDirectProvider` (accepts the decision directly or wrapped in n8n's `output`/`text`/array shapes), wrapped by `ThrottledLlmProvider` when throttle settings are > 0
- `PageDriver` → `PageControllerDriver` (built on `@page-agent/page-controller`, derived from browser-use)
- `HistoryRepository` → `DexieHistoryRepository`
- `SpeechRecognizer` / `SpeechSynthesizer` → Web Speech / `chrome.tts`
- Listening mode (`Settings.listeningMode`): `always-on` (default; local commands without clicking, side panel must be open) or `push-to-talk`

Settings (`shared/config.ts`, stored in `local:settings`, edited on the options page): defaults differ between dev and prod (`import.meta.env.DEV` enables LLM throttling and smaller page/extract limits for free-tier API keys).

Conventions: `@/` alias maps to `src/`; WXT auto-imports `defineBackground`/`defineContentScript`; use `browser` from `wxt/browser`; action results are `ActionOutcome` (`ok()`/`fail()` from `shared/result.ts`) and their message is fed back to the LLM verbatim. TS is strict with `noUncheckedIndexedAccess`.
