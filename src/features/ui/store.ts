import { create } from 'zustand';
import type { AgentSession } from '@/features/agent/agent-state';

interface PanelState {
  session: AgentSession | null;
  lastSpoken: string;
  /** Dictée en cours (la phrase suivante peut lancer une tâche). */
  listening: boolean;
  /** Écoute permanente des commandes locales active. */
  alwaysOn: boolean;
  partialTranscript: string;
  error: string | null;
  connected: boolean;
  /** `until` : instant (ms epoch) de fin de la pause de throttling, calculé à la réception. */
  llm: { state: 'idle' | 'thinking' | 'throttled'; waitMs?: number; until?: number };
  setSession(session: AgentSession | null): void;
  setSpoken(text: string): void;
  setListening(listening: boolean): void;
  setAlwaysOn(alwaysOn: boolean): void;
  setPartial(text: string): void;
  setError(error: string | null): void;
  setConnected(connected: boolean): void;
  setLlm(llm: Omit<PanelState['llm'], 'until'>): void;
}

export const usePanelStore = create<PanelState>((set) => ({
  session: null,
  lastSpoken: '',
  listening: false,
  alwaysOn: false,
  partialTranscript: '',
  error: null,
  connected: false,
  llm: { state: 'idle' },
  setSession: (session) => set({ session }),
  setSpoken: (lastSpoken) => set({ lastSpoken }),
  setListening: (listening) => set({ listening, ...(listening ? { partialTranscript: '' } : {}) }),
  setAlwaysOn: (alwaysOn) => set({ alwaysOn }),
  setPartial: (partialTranscript) => set({ partialTranscript }),
  setError: (error) => set({ error }),
  setConnected: (connected) => set({ connected }),
  setLlm: (llm) =>
    set({ llm: llm.state === 'throttled' ? { ...llm, until: Date.now() + (llm.waitMs ?? 0) } : llm }),
}));
