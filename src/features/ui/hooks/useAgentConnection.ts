import { useEffect, useRef } from 'react';
import { browser } from 'wxt/browser';
import { AGENT_PORT_NAME, agentMessaging, type PortMessage } from '@/shared/messaging/protocol';
import { usePanelStore } from '../store';

/** Maintient un port vers le background (événements + keep-alive) et se reconnecte si le SW redémarre. */
export function useAgentConnection(onCommand: (cmd: Extract<PortMessage, { kind: 'command' }>['command']) => void) {
  const onCommandRef = useRef(onCommand);
  onCommandRef.current = onCommand;

  useEffect(() => {
    let disposed = false;
    let retry: ReturnType<typeof setTimeout>;
    const { setSession, setSpoken, setError, setConnected } = usePanelStore.getState();

    const connect = () => {
      const port = browser.runtime.connect({ name: AGENT_PORT_NAME });
      setConnected(true);
      port.onMessage.addListener((msg: PortMessage) => {
        if (msg.kind === 'command') return onCommandRef.current(msg.command);
        const { event } = msg;
        if (event.type === 'session') setSession(structuredClone(event.session));
        else if (event.type === 'speak' || event.type === 'notice') setSpoken(event.text);
        else if (event.type === 'error') setError(event.message);
        else if (event.type === 'listen') onCommandRef.current('start-listening');
        else if (event.type === 'llm') usePanelStore.getState().setLlm({ state: event.state, waitMs: event.waitMs });
      });
      port.onDisconnect.addListener(() => {
        setConnected(false);
        if (!disposed) retry = setTimeout(connect, 500);
      });
      return port;
    };

    const port = connect();
    void agentMessaging.sendMessage('getAgentView').then((v) => v.session && setSession(v.session)).catch(() => undefined);
    return () => {
      disposed = true;
      clearTimeout(retry);
      port.disconnect();
    };
  }, []);
}
