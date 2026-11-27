import { useEffect, useMemo, useRef } from 'react';
import { createRecognizer } from '@/features/speech/recognition/recognizer-factory';
import { VoiceListener } from '@/features/speech/recognition/voice-listener';
import type { Utterance } from '@/features/triggers/trigger';
import type { Settings } from '@/shared/config';
import { usePanelStore } from '../store';
import { earcon } from '../earcons';

/** Micro du panneau : écoute permanente des commandes + dictée sur demande (voir VoiceListener). */
export function useListener(settings: Settings, onUtterance: (u: Utterance) => void) {
  const onUtteranceRef = useRef(onUtterance);
  onUtteranceRef.current = onUtterance;
  const listenerRef = useRef<VoiceListener | null>(null);
  const { sttProvider, language, listeningMode } = settings;

  const supported = useMemo(() => createRecognizer(sttProvider).isSupported, [sttProvider]);

  useEffect(() => {
    const store = usePanelStore.getState();
    const listener = new VoiceListener(
      createRecognizer(sttProvider),
      {
        onUtterance: (u) => onUtteranceRef.current(u),
        onState: (s) => {
          store.setAlwaysOn(s.alwaysOn);
          store.setListening(s.dictating);
          store.setPartial(s.partial);
        },
        onError: (e) => store.setError(e),
        onCue: earcon,
      },
      { lang: language, mode: listeningMode },
    );
    listenerRef.current = listener;
    listener.start();
    return () => {
      listener.dispose();
      if (listenerRef.current === listener) listenerRef.current = null;
      store.setAlwaysOn(false);
      store.setListening(false);
    };
  }, [sttProvider, language, listeningMode]);

  return useMemo(
    () => ({
      supported,
      dictate: () => {
        usePanelStore.getState().setError(null);
        listenerRef.current?.dictate();
      },
      stopDictation: () => listenerRef.current?.stopDictation(),
      toggle: () => (usePanelStore.getState().listening ? listenerRef.current?.stopDictation() : listenerRef.current?.dictate()),
    }),
    [supported],
  );
}
