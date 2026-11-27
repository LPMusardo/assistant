import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { browser } from 'wxt/browser';
import { isActive } from '@/features/agent/agent-state';
import { COMMAND_IDS, getCommand } from '@/features/triggers/commands';
import { keyCombo } from '@/features/triggers/keyboard/key-combo';
import type { Utterance } from '@/features/triggers/trigger';
import { agentMessaging } from '@/shared/messaging/protocol';
import { act } from '@/features/ui/actions';
import { usePanelStore } from '@/features/ui/store';
import { useAgentConnection } from '@/features/ui/hooks/useAgentConnection';
import { useSettings } from '@/features/ui/hooks/useSettings';
import { useListener } from '@/features/ui/hooks/useListener';
import { StatusAnnouncer } from '@/features/ui/components/StatusAnnouncer';
import { MicButton } from '@/features/ui/components/MicButton';
import { ControlBar } from '@/features/ui/components/ControlBar';
import { TaskForm } from '@/features/ui/components/TaskForm';
import { PendingQuestion } from '@/features/ui/components/PendingQuestion';
import { StepList } from '@/features/ui/components/StepList';
import { HistoryList } from '@/features/ui/components/HistoryList';
import { VoiceCommandsHelp } from '@/features/ui/components/VoiceCommandsHelp';
import { DebugPanel } from '@/features/ui/components/DebugPanel';
import { ResetButton } from '@/features/ui/components/ResetButton';
import { Icon } from '@/features/ui/components/Icon';

/** Les transcriptions partent au background, qui décide (commande locale, réponse, tâche, ou rien). */
const sendUtterance = (u: Utterance) => agentMessaging.sendMessage('utterance', u).catch(() => undefined);
const startTask = (goal: string) => act('start_task', { goal });
const reply = (text: string) => act('reply', { text });

export default function App() {
  const settings = useSettings();
  const session = usePanelStore((s) => s.session);
  const error = usePanelStore((s) => s.error);
  const active = !!session && isActive(session.status);
  const { triggers } = settings;

  const listener = useListener(settings, sendUtterance);
  const dictate = useCallback(() => {
    void act('stop_speaking'); // l'utilisateur veut parler : on coupe la phrase en cours
    listener.dictate();
  }, [listener]);
  useAgentConnection(() => listener.dictate()); // seule commande : 'start-listening'

  // Ouverture du panneau = l'utilisateur veut parler (sauf si une tâche tourne : on ne coupe pas sa voix).
  const dictateRef = useRef(dictate);
  useLayoutEffect(() => {
    dictateRef.current = dictate;
  });
  useEffect(() => {
    void agentMessaging
      .sendMessage('getAgentView')
      .then((v) => v.session?.status !== 'running' && dictateRef.current())
      .catch(() => undefined);
  }, []);

  // Raccourcis du panneau (réglables) : chaque commande peut avoir le sien.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const combo = keyCombo(e);
      if (!combo) return;
      const id = COMMAND_IDS.find((c) => triggers[c]?.panelKey === combo);
      if (!id) return;
      e.preventDefault();
      const { request } = getCommand(id);
      if (request.type === 'start_dictation') return dictate();
      void act(request.type, request.args, 'keyboard');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [triggers, dictate]);

  return (
    <main>
      {/* Pas de titre visible (inutile à l'œil), mais un repère pour la navigation par titres des lecteurs d'écran. */}
      <h1 className="visually-hidden">Assistant vocal</h1>
      {/* Zone haute : l'assistant en ce moment (état, voix, contrôles, question). */}
      <div className="live-zone">
        <StatusAnnouncer />

        {error === 'mic-permission' ? (
          <p role="alert" className="alert">
            <Icon name="alert" />
            <span>
              Le micro n’est pas autorisé.{' '}
              <button type="button" onClick={() => browser.tabs.create({ url: browser.runtime.getURL('/onboarding.html') })}>
                Autoriser le micro
              </button>
            </span>
          </p>
        ) : (
          error && (
            <p role="alert" className="alert">
              <Icon name="alert" />
              <span>{error}</span>
            </p>
          )
        )}

        <MicButton
          onToggle={() => (usePanelStore.getState().listening ? listener.stopDictation() : dictate())}
          supported={listener.supported}
        />
        <ControlBar triggers={triggers} />

        {session?.pendingQuestion && <PendingQuestion question={session.pendingQuestion} onReply={reply} />}

        {!active && <TaskForm onSubmit={startTask} />}
      </div>

      {session && <StepList session={session} />}

      <div className="panel-sections">
        <HistoryList refreshKey={`${session?.id}-${session?.status}`} onRerun={startTask} />
        <VoiceCommandsHelp triggers={triggers} />
        <DebugPanel />
      </div>
      <p className="footer-links">
        <a href={browser.runtime.getURL('/options.html')} target="_blank" rel="noreferrer">
          <Icon name="settings" /> Réglages
        </a>
        <ResetButton triggers={triggers} />
      </p>
    </main>
  );
}
